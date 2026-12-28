// EZD-2054: the cause of the linear-time failures (AC-EZD-2054-1) and the new checks holding while the Mac is busy
// (AC-EZD-2054-4). Expected values: the EZD-142 limits (100 ms, ratio bound 8, test-harness/timing/linear-time.ts)
// and a 200 ms wait, which costs no CPU.
import type { ChildProcess } from 'node:child_process';
import { cpus } from 'node:os';
import { describe, expect, it } from 'vitest';
import { startCpuHogs } from './bounded-child.mjs';
import { scrubText } from '../../src/lib/errors/scrub';
import { normalizeMessage } from '../../src/server/errors/fingerprint';
import { cpuMs, fill, measureGrowth, RATIO_BOUND } from './linear-time';

const sleepBlocking = (ms: number) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

describe('EZD-2054 linear-time checks under load', () => {
  it('AC-EZD-2054-1 cause: wall-clock time counts time spent not running, CPU time does not', () => {
    // A process waiting for a core is, to the clock, the same as this blocked wait: time passes, no work is done.
    const t0 = performance.now();
    const cpu = cpuMs(() => sleepBlocking(200));
    const wall = performance.now() - t0;
    expect(wall).toBeGreaterThanOrEqual(200);
    // The old tests' 100 ms limit would fail on the wall figure; the CPU figure stays far under it.
    expect(wall).toBeGreaterThan(100);
    expect(cpu).toBeLessThan(100);
  });

  it('AC-EZD-2054-4 the scrubText and normalizeMessage checks pass 10 times in a row with every core busy', async () => {
    // Busy processes, one per core, stand in for other lanes' gates; they are separate processes, so their CPU time
    // is not counted in this process's. Each is stopped by its own pid.
    // AC-EZD-2068-3: the same 10 rounds with one busy process per core, now on the fastest-run ratio (linear-time.ts);
    // this test runs inside every lane's gate, so other lanes' gates are running beside it there.
    // AC-EZD-2068-4: this is the test that turned the gate red on EZD-611b and EZD-617 (ratio 8.20); the gate passes
    // when it does.
    // AC-EZD-2072-2: the same 10 rounds with one busy process per core still pass on the clock chosen in
    // linear-time.ts (the thread's on the Mac, the process's where the thread's cannot time a short run).
    // EZD-2224: the shared helper (bounded-child.mjs); each one also ends by itself once this process is gone.
    // AC-EZD-2224-4: the same cpus().length helpers and the same assertions as before.
    const hogs: ChildProcess[] = startCpuHogs(cpus().length);
    // AC-EZD-2194-2: the same 10 rounds on the three-size growth check the scrub tests now use (both steps under 8).
    try {
      await new Promise((resolve) => setTimeout(resolve, 200));
      for (let round = 0; round < 10; round++) {
        for (const run of [scrubText, normalizeMessage]) {
          const g = measureGrowth(run, (n) => fill('a@b.', n), 262_144);
          expect(g.ms, `${run.name} round ${round + 1}`).toBeLessThan(100);
          expect(g.steps[0], `${run.name} round ${round + 1}`).toBeLessThan(RATIO_BOUND);
          expect(g.steps[1], `${run.name} round ${round + 1}`).toBeLessThan(RATIO_BOUND);
        }
      }
    } finally {
      for (const hog of hogs) hog.kill();
    }
  }, 60000);
});
