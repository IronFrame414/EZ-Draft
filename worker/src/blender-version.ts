// EZD-3142 (2.5D build spec "Rendering pipeline > Render worker": "One pinned Blender version. Upgrades are tested on a
// fixed set of scenes first."; "Runs on the Mac to start; Cycles uses the Mac's GPU through Metal"): the one pinned
// Blender version, the start check against the configured program, and the Mac's GPU label.
// - BLENDER_VERSION is the only place the version is written in the worker (a test holds it to the docs/architecture.md
//   Dependencies row). It is the current long-term-support release (vault/build/assumptions/EZD-3142.md).
// - At start the worker runs `<program> --version` and reads the first "Blender x.y.z" line; a different version, or
//   no program at the path, stops the worker before its first claim with a plain message naming both versions.
import { execFile } from 'node:child_process';
import { cpus } from 'node:os';

/** The one Blender version the worker runs. */
export const BLENDER_VERSION = '5.2.6';
/** The device choice the runner passes to the scene script: Cycles on the Mac's GPU through Metal. */
export const BLENDER_DEVICE = 'METAL';

/** How long `--version` may take before the program counts as missing. */
const VERSION_TIMEOUT_MS = 30_000;
const VERSION_LINE = /^Blender (\d+\.\d+\.\d+)\b/m;

/** The version `<program> --version` reports, or null when it cannot be run or reports none. */
export function readBlenderVersion(program: string): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      execFile(
        program,
        ['--version'],
        { timeout: VERSION_TIMEOUT_MS, shell: false, maxBuffer: 1024 * 1024 },
        (error, stdout) => {
          if (error) return resolve(null);
          resolve(VERSION_LINE.exec(String(stdout))?.[1] ?? null);
        },
      );
    } catch {
      resolve(null);
    }
  });
}

export type BlenderCheck = { ok: true; version: string } | { ok: false; found: string | null; message: string };

export const BLENDER_MESSAGES = {
  missing: (pinned: string) =>
    `No Blender program was found at the Blender path in the worker's settings. This worker needs Blender ${pinned}. The worker did not start.`,
  otherVersion: (found: string, pinned: string) =>
    `Blender ${found} was found, but this worker needs Blender ${pinned}. Install Blender ${pinned} and start the worker again. The worker did not start.`,
} as const;

/** Whether the program at `program` is the pinned Blender, with the message to log when it is not. */
export async function checkBlender(program: string, pinned: string = BLENDER_VERSION): Promise<BlenderCheck> {
  const found = await readBlenderVersion(program);
  if (found === null) return { ok: false, found: null, message: BLENDER_MESSAGES.missing(pinned) };
  if (found !== pinned) return { ok: false, found, message: BLENDER_MESSAGES.otherVersion(found, pinned) };
  return { ok: true, version: found };
}

/**
 * The GPU label every heartbeat carries: the Mac's chip, whose GPU Cycles uses through Metal (Apple silicon shares
 * one chip and one memory), for example "Apple M2 Pro (Metal)".
 */
export function metalGpuLabel(chip: string | undefined = cpus()[0]?.model): string {
  const name = (chip ?? '').trim();
  return name === '' ? 'Mac GPU (Metal)' : `${name} (Metal)`;
}
