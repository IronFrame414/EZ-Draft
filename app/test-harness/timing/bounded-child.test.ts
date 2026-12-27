// EZD-2224 (AC-EZD-2224-3, proving AC-EZD-2224-1 and AC-EZD-2224-2): the load tests' CPU-load helpers and the
// scripts tests' idle helpers end by themselves when the process that started them is killed, and after their
// lifetime cap. Expected values from the acceptance criteria: gone within 10 s of a SIGKILL, a cap of at most
// 120 s, at most 2 helpers per proof (2 CPU-load helpers in all; the idle ones use no CPU).
// AC-EZD-2224-5: the search of app/, packages/, scripts/ and worker/ for other never-ending programs, and the
// reason for each one left as it is, is in the EZD-2224 commit message; the setInterval sleepers and stubs of the
// scripts tests it found run on idleGuard / startSleeper from the same module.
import { spawn, type ChildProcess } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CAP_MS, idleGuard, startCpuHogs, startSleeper } from './bounded-child.mjs';

const GONE_WITHIN_MS = 10_000;
const HELPER_URL = pathToFileURL(path.join(__dirname, 'bounded-child.mjs')).href;

const alive = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return (e as NodeJS.ErrnoException).code === 'EPERM';
  }
};
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const killQuietly = (pid: number) => {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // already gone
  }
};

// A child that starts the helpers, prints their pids, then idles (itself guarded, so the proof cannot leak it).
function startParent(start: string): { parent: ChildProcess; pids: Promise<number[]> } {
  const code =
    `import * as h from ${JSON.stringify(HELPER_URL)};` +
    `const pids = (${start}).map((c) => c.pid); console.log(JSON.stringify(pids));` +
    idleGuard(60_000);
  const parent = spawn(process.execPath, ['--input-type=module', '-e', code], { stdio: ['ignore', 'pipe', 'inherit'] });
  const pids = new Promise<number[]>((resolve, reject) => {
    let out = '';
    parent.stdout!.on('data', (d) => {
      out += String(d);
      if (out.includes('\n')) resolve(JSON.parse(out.split('\n')[0]) as number[]);
    });
    parent.on('exit', () => reject(new Error(`parent exited before printing pids: ${out}`)));
  });
  return { parent, pids };
}

async function goneAfterKill(start: string, expected: number) {
  const { parent, pids: pidsP } = startParent(start);
  let pids: number[] = [];
  try {
    pids = await pidsP;
    expect(pids).toHaveLength(expected);
    await sleep(300);
    // They run before the kill, so "gone" below is their own doing.
    for (const pid of pids) expect(alive(pid), `helper ${pid} before the kill`).toBe(true);
    const exited = new Promise((resolve) => parent.on('exit', resolve));
    parent.kill('SIGKILL');
    await exited;
    const t0 = Date.now();
    while (pids.some(alive) && Date.now() - t0 < GONE_WITHIN_MS) await sleep(100);
    expect(pids.filter(alive), `helpers left ${Date.now() - t0} ms after the SIGKILL`).toEqual([]);
  } finally {
    killQuietly(parent.pid!);
    for (const pid of pids) killQuietly(pid);
  }
}

async function exitsAtCap(child: ChildProcess, capMs: number) {
  const t0 = Date.now();
  const exited = new Promise<number | null>((resolve) => child.on('exit', (code) => resolve(code)));
  try {
    await sleep(300);
    expect(child.exitCode, 'running before the cap').toBeNull();
    expect(child.signalCode).toBeNull();
    const code = await Promise.race([exited, sleep(capMs + 5_000).then(() => 'still running' as const)]);
    expect(code).toBe(0);
    // The cap counts from the helper's own start, which is after the spawn (50 ms for clock rounding).
    expect(Date.now() - t0).toBeGreaterThanOrEqual(capMs - 50);
  } finally {
    killQuietly(child.pid!);
  }
}

describe('EZD-2224 helpers that cannot outlive their test', () => {
  it('AC-EZD-2224-1 / AC-EZD-2224-3 a CPU-load helper is gone within 10 s of a SIGKILL of the process that started it', async () => {
    await goneAfterKill('h.startCpuHogs(1)', 1);
  }, 30_000);

  it('AC-EZD-2224-1 an idle helper (lock holder) is gone within 10 s of a SIGKILL of the process that started it', async () => {
    await goneAfterKill('[h.startSleeper()]', 1);
  }, 30_000);

  it('AC-EZD-2224-2 / AC-EZD-2224-3 a CPU-load helper exits at its cap while its parent lives', async () => {
    const [hog] = startCpuHogs(1, { capMs: 1_500 });
    await exitsAtCap(hog, 1_500);
  }, 30_000);

  it('AC-EZD-2224-2 an idle helper exits at its cap while its parent lives', async () => {
    await exitsAtCap(startSleeper({ capMs: 1_500 }), 1_500);
  }, 30_000);

  it('AC-EZD-2224-2 the cap is 120 s by default and can never be longer', () => {
    expect(DEFAULT_CAP_MS).toBe(120_000);
    expect(() => startCpuHogs(1, { capMs: 120_001 })).toThrow(/capMs/);
    expect(() => startSleeper({ capMs: 0 })).toThrow(/capMs/);
    expect(() => idleGuard(Number.NaN)).toThrow(/capMs/);
  });
});
