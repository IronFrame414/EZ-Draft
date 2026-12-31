// EZD-3140 (2.5D build spec "Rendering pipeline > Flow of one render" step 4; "Libraries": Blender is GPL, "stays a
// separate program and is never bundled into the app"): the Blender runner. It starts the Blender program, once per
// job, with no window and the scene script (worker/blender/build_scene.py) on the job folder, waits for it to end, and
// returns the PNG the script wrote into the folder (BLENDER_OUTPUT). The program is never shipped with the worker; its
// path is given (EZD-3142 reads it from the worker's config and pins the version).
// - A program that cannot start, a non-zero exit (or an end by a signal), a missing output file and an output that is
//   not a PNG each fail with their own code (BlenderRunError.code, also its message, which the loop logs).
// - The error keeps only the end of Blender's output (stdout and stderr together), at most BLENDER_LOG_TAIL_CHARS
//   characters, with every file path outside the job folder replaced by BLENDER_PATH_HIDDEN, so the error kept for
//   the render names nothing of the computer it ran on.
// EZD-3141: before Blender starts, the runner writes the job folder's material plan (material-plan.ts) from its
// model.glb and materials.json; each image the materials file names but the folder lacks is a warning in the worker's
// log (the surface is drawn neutral). A materials file or glTF that cannot be read fails with blender_materials_invalid.
// EZD-3142: the command line carries the device choice after the folder (`-- <folder> --device METAL`), which the
// script turns into Cycles on the GPU through Metal; the runner reports the Mac's GPU label (blender-version.ts).
import { spawn } from 'node:child_process';
import { readFile, realpath } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { BLENDER_DEVICE, metalGpuLabel } from './blender-version.ts';
import { imageFileIn } from './loop.ts';
import { consoleLogger, type Logger } from './logger.ts';
import { writeMaterialPlan } from './material-plan.ts';
import { RENDER_TIERS, type Runner, type RunInputs, type RunResult } from './runner.ts';

/** The scene script, run by Blender's own Python. */
export const BLENDER_SCRIPT = fileURLToPath(new URL('../blender/build_scene.py', import.meta.url));
/** The one image the script writes into the job folder (build_scene.py OUTPUT_FILE). */
export const BLENDER_OUTPUT = 'render.png';
/** The most characters of Blender's output an error keeps, from its end. */
export const BLENDER_LOG_TAIL_CHARS = 2000;
/** What a file path outside the job folder becomes in a kept error. */
export const BLENDER_PATH_HIDDEN = '<path>';
/** What the job folder's own path becomes in a kept error. */
export const BLENDER_JOB_FOLDER = '<job>';

// The most output held while Blender runs; only the end is kept, so this bounds memory, not the error.
const BUFFER_CHARS = 64 * 1024;
const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

export type BlenderFailure =
  | 'blender_materials_invalid'
  | 'blender_start_failed'
  | 'blender_exit_nonzero'
  | 'blender_output_missing'
  | 'blender_output_not_png';

export class BlenderRunError extends Error {
  readonly code: BlenderFailure;
  /** The end of Blender's output, paths outside the job folder hidden (at most BLENDER_LOG_TAIL_CHARS). */
  readonly output: string;
  constructor(code: BlenderFailure, output: string) {
    super(code);
    this.code = code;
    this.output = output;
  }
}

/**
 * The command line after the program: no window, factory settings, a script error exits non-zero, then the folder and
 * the device choice for the script.
 */
export function blenderArgs(script: string, folder: string, device: string = BLENDER_DEVICE): string[] {
  return [
    '--background',
    '--factory-startup',
    '--python-exit-code',
    '1',
    '--python',
    script,
    '--',
    folder,
    '--device',
    device,
  ];
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A quoted absolute path, spaces and all, up to its closing quote.
const QUOTED_PATH = /(["'])(~?\/|[A-Za-z]:\\)[^"'\n]*\1/g;
// An absolute path (or ~/...) starting a word, up to the next space or quote.
const ABSOLUTE_PATH = /(^|[\s'"(=:,[])(~?\/[^\s'"(),\]]+|[A-Za-z]:\\[^\s'"(),\]]+)/g;

/**
 * The end of `output` as an error keeps it: the job folder (under any of `folders`, its names before and after
 * resolving links) becomes BLENDER_JOB_FOLDER, every other absolute path becomes BLENDER_PATH_HIDDEN, and then only
 * the last BLENDER_LOG_TAIL_CHARS characters remain. Paths are hidden before the cut so no cut path survives in part.
 */
export function outputTail(output: string, folders: readonly string[]): string {
  let text = output;
  for (const f of [...new Set(folders)].sort((a, b) => b.length - a.length)) {
    text = text.replace(new RegExp(`${escape(f)}(?=$|[/\\s'"),\\]])`, 'g'), BLENDER_JOB_FOLDER);
  }
  text = text.replace(QUOTED_PATH, (_m, quote: string) => `${quote}${BLENDER_PATH_HIDDEN}${quote}`);
  text = text.replace(ABSOLUTE_PATH, (_m, lead: string) => `${lead}${BLENDER_PATH_HIDDEN}`);
  return text.length > BLENDER_LOG_TAIL_CHARS ? text.slice(text.length - BLENDER_LOG_TAIL_CHARS) : text;
}

const isPng = (b: Uint8Array) => b.length >= PNG_SIGNATURE.length && PNG_SIGNATURE.every((v, i) => b[i] === v);

export type BlenderRunnerOptions = {
  /** The Blender program's path. */
  program: string;
  /** The scene script (default BLENDER_SCRIPT). */
  script?: string;
  /** Where the material plan's warnings go (default the console). */
  log?: Logger;
  /** The GPU label the heartbeat carries (default the Mac's chip, metalGpuLabel()). */
  gpuLabel?: string;
};

type Ended = { started: true; code: number | null; signal: NodeJS.Signals | null } | { started: false };

export function createBlenderRunner(options: BlenderRunnerOptions): Runner {
  const script = options.script ?? BLENDER_SCRIPT;
  const log = options.log ?? consoleLogger;

  const start = (folder: string, keep: (chunk: string) => void) =>
    new Promise<Ended>((resolve) => {
      let child;
      try {
        child = spawn(options.program, blenderArgs(script, folder), {
          cwd: folder,
          stdio: ['ignore', 'pipe', 'pipe'],
          shell: false,
        });
      } catch {
        resolve({ started: false });
        return;
      }
      let settled = false;
      const done = (e: Ended) => {
        if (settled) return;
        settled = true;
        resolve(e);
      };
      child.stdout.setEncoding('utf8').on('data', keep);
      child.stderr.setEncoding('utf8').on('data', keep);
      child.once('error', () => done({ started: false }));
      // 'close' waits for both streams, so the last lines are in.
      child.once('close', (code, signal) => done({ started: true, code, signal }));
    });

  return {
    name: 'blender',
    tiers: RENDER_TIERS,
    gpu: { label: options.gpuLabel ?? metalGpuLabel(), memoryGb: null },
    async run(inputs: RunInputs): Promise<RunResult> {
      const folder = inputs.folder;
      let output = '';
      const keep = (chunk: string) => {
        output += chunk;
        if (output.length > BUFFER_CHARS) output = output.slice(output.length - BUFFER_CHARS);
      };
      const folders = [folder, await realpath(folder).catch(() => folder)];
      const fail = (code: BlenderFailure) => new BlenderRunError(code, outputTail(output, folders));
      let warnings: string[] | null;
      try {
        warnings = await writeMaterialPlan(folder, imageFileIn);
      } catch {
        throw fail('blender_materials_invalid');
      }
      for (const w of warnings ?? []) log.warn(w);
      const ended = await start(folder, keep);
      if (!ended.started) throw fail('blender_start_failed');
      if (ended.code !== 0) throw fail('blender_exit_nonzero');
      let bytes: Uint8Array;
      try {
        bytes = new Uint8Array(await readFile(join(folder, BLENDER_OUTPUT)));
      } catch {
        throw fail('blender_output_missing');
      }
      if (!isPng(bytes)) throw fail('blender_output_not_png');
      return { bytes, contentType: 'image/png' };
    },
  };
}
