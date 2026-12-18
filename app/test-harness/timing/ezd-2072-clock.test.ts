// EZD-2072: the linear-time checks time each run with a clock that can time one short run. On the GitHub runner the
// thread CPU clock (EZD-2068) moves only on a scheduler tick, so the fastest of 25 short runs read 0, counted as
// 1 microsecond, and the ratio came out as the large run's microseconds: 1994, 2604 and 2901 against the bound 8
// (CI run 47432278541). Times in K1 and K2 come from stand-in timers, not a clock.
// Expected values: a tick clock reads 0 for a run with no tick in it; 1.994 ms is the large run CI read in T1, and
// 1.994 / 0.001 = 1994; work costs CPU time, so a clock that follows the work reads over 0 for every run.
import { describe, expect, it } from 'vitest';
import { scrubText } from '../../src/lib/errors/scrub';
import { normalizeMessage } from '../../src/server/errors/fingerprint';
import {
  cpuClock,
  cpuMs,
  fill,
  measureGrowth,
  measureScaling,
  PROBE_RUNS,
  RATIO_BOUND,
  RATIO_REPS,
  scalesLinearly,
  threadCpuMs,
  timesShortRuns,
  type Timer,
} from './linear-time';

const SIZE = 262_144;

// A clock that moves only on a tick: a short run reads 0 unless a tick falls in it, then it reads the whole tick.
function tickTimer(tickEvery: number, tickMs: number): Timer {
  let calls = 0;
  return (fn) => {
    fn();
    return ++calls % tickEvery === 0 ? tickMs : 0;
  };
}

describe('EZD-2072 the linear-time clock can time a short run', () => {
  it('K1 a clock that moves only on a tick is told from one that follows the work', () => {
    expect(PROBE_RUNS).toBe(16);
    // A tick in 1 run of 5, in every other run, and in none.
    expect(timesShortRuns(tickTimer(5, 4))).toBe(false);
    expect(timesShortRuns(tickTimer(2, 4))).toBe(false);
    expect(timesShortRuns(() => 0)).toBe(false);
    // Every run reads over 0, however little.
    expect(timesShortRuns(() => 0.001)).toBe(true);
    // The first PROBE_RUNS - 1 runs read over 0 and the last reads 0.
    let calls = 0;
    expect(timesShortRuns(() => (++calls === PROBE_RUNS ? 0 : 0.05))).toBe(false);
    expect(calls).toBe(PROBE_RUNS);
  });

  // AC-EZD-2072-1: the cause, as a test. The runs on the runner image (Ubuntu 26.04, Node 22.23.5, in a container)
  // with the linear-time.ts of before EZD-2068, of EZD-2068 and of this ticket are in the EZD-2072 commit message;
  // this test shows that a clock which reads 0 for a short run is enough to give the figure CI read.
  it('K2 AC-EZD-2072-1 cause: on a tick clock a linear function reads the ratio CI read, 1994', () => {
    // Small runs read 0 (no tick in them); large runs read 1.994 ms, the figure of T1 on the runner.
    let calls = 0;
    const s = measureScaling(
      (input) => input.length,
      (n) => fill('a', n),
      SIZE,
      (fn) => {
        fn();
        return calls++ % 2 === 1 ? 1.994 : 0;
      },
    );
    expect(s.smallMinMs).toBe(0);
    expect(s.largeMinMs).toBe(1.994);
    expect(s.ratio).toBeCloseTo(1994, 6);
    expect(s.ratio).toBeGreaterThan(RATIO_BOUND);
    expect(scalesLinearly(s)).toBe(false);
  });

  // AC-EZD-2072-2: this runs wherever the suite runs, the GitHub runner and the Mac; on a clock that cannot time a
  // short run (the runner's thread clock) it fails. The same checks with every core busy are in
  // ezd-2054-load.test.ts.
  it('K3 AC-EZD-2072-2 the clock in use reads over 0 for every short run of the scrub checks', () => {
    expect(['thread', 'process']).toContain(cpuClock);
    // The thread clock is used only where it passes the same check.
    if (cpuClock === 'thread') expect(threadCpuMs).toBeDefined();
    expect(timesShortRuns(cpuMs)).toBe(true);
    // The runs that read 0 on the runner: 65,536 characters, the small size of T1, T2 (d) and T7.
    const cases: Array<[(s: string) => unknown, string]> = [
      [scrubText, fill('a', SIZE / 4)],
      [scrubText, fill('1', SIZE / 4)],
      [normalizeMessage, fill('a', SIZE / 4)],
    ];
    for (const [run, input] of cases) {
      run(input);
      for (let i = 0; i < RATIO_REPS; i++) expect(cpuMs(() => run(input))).toBeGreaterThan(0);
    }
  });

  // AC-EZD-2072-2: the 100 ms limit (AC-EZD-142-1) and the ratio bound 8 are the figures held here, unchanged.
  // AC-EZD-2072-3, AC-EZD-2072-4: these are the three checks that turned the CI gate red (T1, T2 (d), T7); they and
  // this test run in the gate's unit tests, on the Mac and in the checks part on the runner, and the gate passes
  // when they do. The CI run itself is on the commit after the merge.
  it('K4 AC-EZD-2072-2 the three checks that failed on the runner read a ratio from two real times', () => {
    expect(RATIO_BOUND).toBe(8);
    const cases: Array<[(s: string) => unknown, string]> = [
      [scrubText, 'a'],
      [scrubText, '1'],
      [normalizeMessage, 'a'],
    ];
    // EZD-2194: these checks now read growth over three sizes (measureGrowth); its smallest sample is the one that
    // must read a real time.
    for (const [run, unit] of cases) {
      const g = measureGrowth(run, (n) => fill(unit, n), SIZE);
      expect(g.minMs[0]).toBeGreaterThan(0);
      expect(g.ms).toBeLessThan(100);
      expect(g.steps[0]).toBeLessThan(RATIO_BOUND);
      expect(g.steps[1]).toBeLessThan(RATIO_BOUND);
    }
  });
});
