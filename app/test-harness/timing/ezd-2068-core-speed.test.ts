// EZD-2068 (AC-EZD-2068-2): the linear-time ratio is taken from the fastest small run and the fastest large run, so
// which kind of core each run landed on cannot change it; the bound stays 8 and a quadratic function still fails.
// Times here come from a stand-in timer, not a clock: a run costs (steps it does) x (cost per step of the core it
// landed on). Expected values: FAST and SLOW are the measured CPU cost of one scrubText call on 65,536 characters on
// the fastest core (0.8 ms) and on an efficiency core (2.1 ms), EZD-2068 commit message; 4 times the input is 4
// times the steps for a linear function and 16 times for a quadratic one; 4 x 2.1 / 0.8 = 10.5.
import { describe, expect, it } from 'vitest';
import {
  fill,
  measureScaling,
  RATIO_BOUND,
  RATIO_REPS,
  REPS,
  scalesLinearly,
  type Timer,
} from './linear-time';

const SIZE = 262_144;
const FAST = 0.8 / 65_536; // ms per step
const SLOW = 2.1 / 65_536;

const linearSteps = (s: string) => s.length;
const quadraticSteps = (s: string) => s.length * s.length;

// measureScaling times small, large, small, large, ...; `core(pair, isLarge)` says where each run landed.
function timerOn(core: (pair: number, isLarge: boolean) => number): Timer {
  let calls = 0;
  return (fn) => {
    const pair = calls >> 1;
    const isLarge = calls % 2 === 1;
    calls++;
    return (fn() as number) * core(pair, isLarge);
  };
}

// The load pattern that failed: short runs mostly on a fast core, long runs mostly on a slow one. One large run in
// seven is fast.
const smallFastLargeSlow = (pair: number, isLarge: boolean) =>
  isLarge ? (pair % 7 === 5 ? FAST : SLOW) : pair % 7 === 2 ? SLOW : FAST;
// The opposite, the pattern kindest to a slow function: short runs mostly slow, long runs mostly fast.
const smallSlowLargeFast = (pair: number, isLarge: boolean) =>
  isLarge ? (pair % 7 === 2 ? SLOW : FAST) : pair % 7 === 5 ? FAST : SLOW;

describe('EZD-2068 the ratio does not depend on which core a run landed on', () => {
  // AC-EZD-2068-1: where the extra time comes from. Not from waiting (wall time, already left out) but from CPU time
  // itself: a run on an efficiency core costs 2.1 / 0.8 times the CPU of the same run on the fastest core. The
  // measured rounds, alone and with one busy process per core, are in the EZD-2068 commit message; this test shows
  // those two figures are enough to put the old ratio over the bound.
  it('C1 a linear function reads 4 when its long runs land on slow cores, where the medians read 10.5', () => {
    const s = measureScaling(linearSteps, (n) => fill('a', n), SIZE, timerOn(smallFastLargeSlow));
    expect(RATIO_REPS).toBeGreaterThanOrEqual(REPS);
    // The cause: the EZD-2054 figure, median large over median small, is over the bound for a linear function.
    expect(s.smallMs).toBe(0.8);
    expect(s.largeMs).toBe(8.4);
    expect(s.largeMs / s.smallMs).toBeCloseTo(10.5, 10);
    expect(s.largeMs / s.smallMs).toBeGreaterThan(RATIO_BOUND);
    // The fix: fastest over fastest.
    expect(s.smallMinMs).toBe(0.8);
    expect(s.largeMinMs).toBe(3.2);
    expect(s.ratio).toBe(4);
    expect(scalesLinearly(s)).toBe(true);
  });

  it('C2 a linear function reads 4 on fast cores only, on slow cores only, and with short runs on slow cores', () => {
    for (const core of [() => FAST, () => SLOW, smallSlowLargeFast]) {
      const s = measureScaling(linearSteps, (n) => fill('a', n), SIZE, timerOn(core));
      expect(s.ratio).toBe(4);
    }
  });

  it('C3 a quadratic function reads 16 and fails under every one of those patterns', () => {
    for (const core of [() => FAST, () => SLOW, smallFastLargeSlow, smallSlowLargeFast]) {
      const s = measureScaling(quadraticSteps, (n) => fill('a', n), SIZE, timerOn(core));
      expect(s.ratio).toBe(16);
      expect(s.ratio).toBeGreaterThan(RATIO_BOUND);
      expect(scalesLinearly(s)).toBe(false);
    }
  });

  it('C4 the bound is still 8 and the 100 ms figure is still the median of the first 7 runs', () => {
    expect(RATIO_BOUND).toBe(8);
    expect(REPS).toBe(7);
    // Large runs cost 1, 2, ... 25 ms in order: the median of the first 7 is 4, the fastest is 1.
    let calls = 0;
    const s = measureScaling(linearSteps, (n) => fill('a', n), SIZE, (fn) => {
      fn();
      const pair = calls >> 1;
      return calls++ % 2 === 1 ? pair + 1 : 0.25;
    });
    expect(s.largeMs).toBe(4);
    expect(s.largeMinMs).toBe(1);
    expect(s.smallMs).toBe(0.25);
    expect(s.ratio).toBe(4);
  });
});
