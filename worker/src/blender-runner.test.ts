// EZD-3140 (AC-EZD-3140-1, -2, -3): the Blender runner against a fake program committed with the tests
// (fixtures/fake-blender.mjs); no test starts Blender. The scene script is checked as text.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  BLENDER_JOB_FOLDER,
  BLENDER_LOG_TAIL_CHARS,
  BLENDER_OUTPUT,
  BLENDER_PATH_HIDDEN,
  BLENDER_SCRIPT,
  BlenderRunError,
  createBlenderRunner,
  outputTail,
} from './blender-runner.ts';
import { JOB_FILES } from './runner.ts';
import { STUB_IMAGE_URL } from './stub-runner.ts';

const FAKE = fileURLToPath(new URL('./fixtures/fake-blender.mjs', import.meta.url));
const REPO = fileURLToPath(new URL('../../', import.meta.url));

let folder: string;
beforeEach(async () => {
  folder = await mkdtemp(join(tmpdir(), 'ezdraft-job-'));
});
afterEach(async () => {
  await rm(folder, { recursive: true, force: true });
});

const inputs = () => ({ tier: 'photoreal' as const, folder, instruction: null, style: null });
const mode = (m: string) => writeFile(join(folder, 'fake-mode.txt'), m);
const calls = async (): Promise<string[][]> =>
  (await readFile(join(folder, 'fake-calls.jsonl'), 'utf8'))
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as string[]);

const failure = async (p: Promise<unknown>): Promise<BlenderRunError> => {
  try {
    await p;
  } catch (e) {
    expect(e).toBeInstanceOf(BlenderRunError);
    return e as BlenderRunError;
  }
  throw new Error('expected the run to fail');
};

describe('EZD-3140 AC-EZD-3140-1: the runner starts the program once and returns its PNG', () => {
  it('passes the no-window flag, the script path and the job folder, and returns the PNG written', async () => {
    await mode('ok');
    const runner = createBlenderRunner({ program: FAKE });
    expect(runner.name).toBe('blender');
    const result = await runner.run(inputs());
    const got = await calls();
    expect(got).toHaveLength(1);
    const args = got[0]!;
    expect(args).toContain('--background');
    expect(args[args.indexOf('--python') + 1]).toBe(BLENDER_SCRIPT);
    expect(args.slice(args.indexOf('--') + 1)).toEqual([folder, '--device', 'METAL']);
    // A script error must end Blender with a non-zero exit, before the script runs.
    expect(args.indexOf('--python-exit-code')).toBeLessThan(args.indexOf('--python'));
    expect(args[args.indexOf('--python-exit-code') + 1]).toBe('1');
    expect(result.contentType).toBe('image/png');
    expect(Buffer.from(result.bytes).equals(await readFile(STUB_IMAGE_URL))).toBe(true);
  });

  it('runs the committed scene script by default', async () => {
    expect(BLENDER_SCRIPT).toBe(fileURLToPath(new URL('../blender/build_scene.py', import.meta.url)));
    await expect(readFile(BLENDER_SCRIPT, 'utf8')).resolves.toContain('import bpy');
  });
});

describe('EZD-3140 AC-EZD-3140-2: each failure has its own code and keeps only the end of the output', () => {
  it('a non-zero exit fails with blender_exit_nonzero', async () => {
    await mode('exit');
    const e = await failure(createBlenderRunner({ program: FAKE }).run(inputs()));
    expect(e.code).toBe('blender_exit_nonzero');
    expect(e.message).toBe('blender_exit_nonzero');
  });

  it('a missing output file fails with blender_output_missing', async () => {
    await mode('missing');
    const e = await failure(createBlenderRunner({ program: FAKE }).run(inputs()));
    expect(e.code).toBe('blender_output_missing');
  });

  it('an output that is not a PNG fails with blender_output_not_png', async () => {
    await mode('notpng');
    const e = await failure(createBlenderRunner({ program: FAKE }).run(inputs()));
    expect(e.code).toBe('blender_output_not_png');
  });

  it('a program that cannot start fails with blender_start_failed', async () => {
    const e = await failure(createBlenderRunner({ program: join(folder, 'no-such-blender') }).run(inputs()));
    expect(e.code).toBe('blender_start_failed');
  });

  it('the four codes are distinct', async () => {
    const codes = new Set<string>();
    for (const m of ['exit', 'missing', 'notpng']) {
      await mode(m);
      codes.add((await failure(createBlenderRunner({ program: FAKE }).run(inputs()))).code);
    }
    codes.add((await failure(createBlenderRunner({ program: join(folder, 'none') }).run(inputs()))).code);
    expect(codes.size).toBe(4);
  });

  it('the kept output is the end, cut at the length constant, with no path outside the job folder', async () => {
    await mode('exit');
    const e = await failure(createBlenderRunner({ program: FAKE }).run(inputs()));
    // The fake prints far more than the constant (400 progress lines of about 50 characters).
    expect(e.output.length).toBe(BLENDER_LOG_TAIL_CHARS);
    expect(e.output.endsWith('build_scene: last line\n')).toBe(true);
    for (const outside of ['/Users/someone', 'Application Support', '/opt/secret', BLENDER_SCRIPT, FAKE, REPO]) {
      expect(e.output).not.toContain(outside);
    }
    expect(e.output).not.toContain(folder);
    expect(e.output).toContain(`${BLENDER_JOB_FOLDER}/scene.json`);
    expect(e.output).toContain(BLENDER_PATH_HIDDEN);
  });

  it('outputTail hides paths before the cut and keeps short output whole', () => {
    expect(outputTail('Sample 5/128 done\n', ['/tmp/job'])).toBe('Sample 5/128 done\n');
    expect(outputTail('Saved: "/tmp/job/render.png"\nat /usr/lib/x.py', ['/tmp/job'])).toBe(
      `Saved: "${BLENDER_JOB_FOLDER}/render.png"\nat ${BLENDER_PATH_HIDDEN}`,
    );
    // A long path that straddles the cut leaves no part of itself behind.
    const long = `/Users/someone/${'a'.repeat(BLENDER_LOG_TAIL_CHARS)}`;
    const tail = outputTail(`${long} end`, []);
    expect(tail).toBe(`${BLENDER_PATH_HIDDEN} end`);
    const cut = outputTail(`${'x'.repeat(BLENDER_LOG_TAIL_CHARS * 2)}\n${long}`, []);
    expect(cut.length).toBe(BLENDER_LOG_TAIL_CHARS);
    expect(cut).not.toContain('someone');
    expect(cut).not.toContain('aaaa');
  });
});

describe('EZD-3140 AC-EZD-3140-3: the scene script, and no Blender file shipped', () => {
  const scriptText = () => readFile(BLENDER_SCRIPT, 'utf8');
  const code = (s: string) =>
    s
      .split('\n')
      .filter((l) => !l.trim().startsWith('#'))
      .join('\n');

  it('sets the render engine to Cycles with the denoiser and no other image change', async () => {
    const s = code(await scriptText());
    expect(s).toMatch(/render\.engine = 'CYCLES'/);
    expect(s).toMatch(/use_denoising = True/);
    expect(s).toMatch(/use_compositing = False/);
    expect(s).toMatch(/use_sequencer = False/);
    expect(s).toMatch(/view\.look = 'None'/);
    expect(s).toMatch(/file_format = 'PNG'/);
  });

  it('imports only Blender, its bundled bmesh and numpy, and local standard modules, nothing from the network', async () => {
    const s = code(await scriptText());
    const modules = [...s.matchAll(/^\s*(?:import\s+([\w.]+)|from\s+([\w.]+)\s+import)/gm)].map((m) => m[1] ?? m[2]);
    expect(modules.length).toBeGreaterThan(0);
    for (const m of modules) expect(['bpy', 'bmesh', 'mathutils', 'numpy', 'json', 'math', 'os', 'sys']).toContain(m);
  });

  it('reads only files inside the job folder, under the names the runner and the loop use', async () => {
    const s = code(await scriptText());
    // Every file it opens, imports or writes is named through job_file(), which refuses anything outside the folder.
    const opens = [...s.matchAll(/\bopen\(([^,)]*)/g)].map((m) => m[1]!.trim());
    expect(opens.length).toBeGreaterThan(0);
    for (const o of opens) expect(o).toMatch(/^job_file\(/);
    const paths = [...s.matchAll(/(?:filepath|filepath_raw)\s*=\s*([^,)\n]*)/g)].map((m) => m[1]!.trim());
    expect(paths.length).toBe(2);
    for (const p of paths) expect(p).toMatch(/^job_file\(/);
    expect(s).toMatch(/os\.path\.commonpath\(\[FOLDER, path\]\) != FOLDER/);
    expect(s).not.toMatch(/\b(urllib|socket|http|requests|subprocess)\b/);
    expect(s).toContain(`MODEL_FILE = '${JOB_FILES.gltf}'`);
    expect(s).toContain(`SCENE_FILE = '${JOB_FILES.scene}'`);
    expect(s).toContain(`OUTPUT_FILE = '${BLENDER_OUTPUT}'`);
  });

  it('neither the app nor the worker package holds a Blender file', () => {
    const files = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', 'app', 'worker', 'packages'], { cwd: REPO, encoding: 'utf8' })
      .split('\n')
      .filter(Boolean);
    expect(files).toContain('worker/blender/build_scene.py');
    const blenderFile = /(\.blend\d*$|(^|\/)blender(\.exe)?$|(^|\/)Blender\.app(\/|$)|\.(dmg|msi)$)/i;
    expect(files.filter((f) => blenderFile.test(f))).toEqual([]);
    for (const pkg of ['app/package.json', 'worker/package.json']) {
      const json = JSON.parse(readFileSync(join(REPO, pkg), 'utf8')) as Record<
        string,
        Record<string, string> | undefined
      >;
      const deps = { ...json.dependencies, ...json.devDependencies, ...json.optionalDependencies };
      expect(Object.keys(deps).filter((d) => /blender|^bpy$/i.test(d))).toEqual([]);
    }
  });
});
