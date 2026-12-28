// EZD-2073 (AC-EZD-2073-3, the Mac half): the L3 case of test-harness/local-browser.test.ts (a browser whose close
// never finishes is stopped after the grace time) holds 10 times in a row with one busy process per core, as
// timing/ezd-2067-load.test.ts does. Expected values: the 200 ms grace time L3 uses and Vitest's 10 s hook limit.
// The other half of AC-EZD-2073-3 (the CI gate on this ticket's commit) is a run on the GitHub runner, which no
// test here can show; the runner's failure is replayed by G1 in local-browser.test.ts.
// AC-EZD-2073-4 (the gate passes): the gate's test stage (scripts/check.mjs) runs this file and
// test-harness/local-browser.test.ts, so a grace time that ends early or a browser left running turns the gate red.
import type { ChildProcess } from 'node:child_process';
import { cpus } from 'node:os';
import { describe, expect, it } from 'vitest';
import { startCpuHogs } from './bounded-child.mjs';
import { openLocalBrowser } from '../local-browser';

const HOOK_LIMIT_MS = 10_000;
const GRACE_MS = 200;

const gone = (pid: number): boolean => {
  try {
    process.kill(pid, 0);
    return false;
  } catch {
    return true;
  }
};

describe('EZD-2073 the never-finishing close under load', () => {
  it('AC-EZD-2073-3 the L3 case passes 10 times in a row with every core busy', async () => {
    // Busy processes, one per core, stand in for other lanes' gates. Each is stopped by its own pid.
    // EZD-2224: the shared helper (bounded-child.mjs); each one also ends by itself once this process is gone.
    // AC-EZD-2224-4: the same cpus().length helpers and the same assertions as before.
    const hogs: ChildProcess[] = startCpuHogs(cpus().length);
    try {
      await new Promise((resolve) => setTimeout(resolve, 200));
      for (let round = 1; round <= 10; round++) {
        const local = await openLocalBrowser({
          graceMs: GRACE_MS,
          politeClose: () => new Promise(() => {}),
        });
        expect(gone(local.pid), `round ${round}`).toBe(false);
        const t0 = performance.now();
        expect(await local.close(), `round ${round}`).toBe('stopped');
        const ms = performance.now() - t0;
        expect(ms, `round ${round}`).toBeGreaterThanOrEqual(GRACE_MS);
        expect(ms, `round ${round}`).toBeLessThan(HOOK_LIMIT_MS);
        // The end is the process's real state: its exit, then its pid gone.
        await local.exited;
        expect(gone(local.pid), `round ${round}`).toBe(true);
      }
    } finally {
      for (const hog of hogs) hog.kill();
    }
  }, 120000);
});
