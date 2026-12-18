// EZD-2194: the linear-time check judges growth over three sizes (size / 32, size / 8, size / 2, steps of 4) from
// samples of the same length, and fails when either step is 8 or more (test-harness/timing/linear-time.ts,
// measureGrowth). Times in G1-G6 come from stand-in timers, not a clock: a sample costs (steps it does) x (cost per
// step). Expected values: for size 262,144 the growth sizes are 8,192, 32,768 and 131,072; batches of 16, 4 and 1
// make every sample 131,072 characters; 4 times the input is 4 times the steps for a linear function and 16 times
// for a quadratic one; the bound is 4 * sqrt(4) = 8 (unchanged); 0.8 and 2.1 ms per 65,536 steps are the fast and
// slow core costs of the EZD-2068 commit message.
import { describe, expect, it } from 'vitest';
import {
  GROWTH_BATCHES,
  GROWTH_SIZES,
  RATIO_BOUND,
  RATIO_REPS,
  REPS,
  fill,
  growsLinearly,
  measureGrowth,
  measureScaling,
  type Timer,
} from './linear-time';

const SIZE = 262_144;
const PER_STEP = 1 / 65_536; // ms per step

// Each timed function returns the results of its calls; here a call's result is its step count.
const stepsOf = (out: unknown): number => (out as number[]).reduce((a, b) => a + b, 0);
const callsOf = (out: unknown): number => (out as unknown[]).length;
const stepTimer =
  (costPerStep: (sample: number) => number = () => PER_STEP): Timer =>
  (fn) => {
    let sample = 0;
    return stepsOf(fn()) * costPerStep(sample++);
  };

const linearSteps = (s: string) => s.length;
const quadraticSteps = (s: string) => s.length * s.length;

// A deliberately quadratic stub, as in linear-time.test.ts: every start reads to the end.
function quadratic(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    for (let j = i; j < s.length; j++) h = (h + s.charCodeAt(j)) | 0;
  }
  return h;
}

// A linear stub with enough work per character to be timed, as in linear-time.test.ts.
function linear(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    for (let k = 0; k < 64; k++) h = (h * 31 + c + k) | 0;
  }
  return h;
}

// The email pattern scrub.ts used before EZD-142: a real quadratic scrub (linear-time.test.ts L3).
const LEGACY_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const legacyEmailScrub = (s: string) => s.replace(LEGACY_EMAIL, '<email>');

describe('EZD-2194 the growth check over three sizes', () => {
  // AC-EZD-2194-3: the bound is still 8 (4 * sqrt(4)), the fastest of 25 samples and the median of 7 calls are kept;
  // G4 shows that one step at 8 or more fails, so neither step can pass for the other.
  it('G1 AC-EZD-2194-3 the sizes, the batches and the bound', () => {
    expect(GROWTH_SIZES).toEqual([1 / 32, 1 / 8, 1 / 2]);
    expect(GROWTH_BATCHES).toEqual([16, 4, 1]);
    expect(RATIO_BOUND).toBe(8);
    expect(RATIO_REPS).toBe(25);
    expect(REPS).toBe(7);
  });

  it('G2 every growth sample works through the same number of characters, size / 2', () => {
    const chars: number[] = [];
    const calls: number[] = [];
    const g = measureGrowth(
      (s) => s.length,
      (n) => fill('a', n),
      SIZE,
      (fn) => {
        const out = fn();
        chars.push(stepsOf(out));
        calls.push(callsOf(out));
        return 1;
      },
    );
    expect(g.size).toBe(262_144);
    expect(g.sizes).toEqual([8_192, 32_768, 131_072]);
    // RATIO_REPS rounds of three samples, then REPS single calls at the full size.
    expect(chars.length).toBe(25 * 3 + 7);
    expect(chars.slice(0, 75).every((c) => c === 131_072)).toBe(true);
    expect(calls.slice(0, 3)).toEqual([16, 4, 1]);
    expect(chars.slice(75)).toEqual(Array(7).fill(262_144));
    expect(calls.slice(75)).toEqual(Array(7).fill(1));
  });

  it('G3 a linear function reads 4 at both steps and passes; a quadratic one reads 16 at both and fails', () => {
    const lin = measureGrowth(linearSteps, (n) => fill('a', n), SIZE, stepTimer());
    // One call at 8,192 is 8,192 steps: 0.125 ms; at 32,768, 0.5 ms; at 131,072, 2 ms; at 262,144, 4 ms.
    expect(lin.minMs).toEqual([0.125, 0.5, 2]);
    expect(lin.ms).toBe(4);
    expect(lin.steps).toEqual([4, 4]);
    expect(lin.ratio).toBe(4);
    expect(growsLinearly(lin)).toBe(true);

    const quad = measureGrowth(quadraticSteps, (n) => fill('a', n), SIZE, stepTimer());
    expect(quad.steps).toEqual([16, 16]);
    expect(quad.ratio).toBe(16);
    expect(quad.ratio).toBeGreaterThan(RATIO_BOUND);
    expect(growsLinearly(quad)).toBe(false);
  });

  // AC-EZD-2194-3: no check is loosened. Either step at 8 or more fails the check.
  it('G4 AC-EZD-2194-3 a function that is quadratic over only one of the two steps fails on that step', () => {
    // Linear up to 32,768 characters, then quadratic: steps 4 and 16.
    const late = (s: string) => (s.length <= 32_768 ? s.length : (s.length * s.length) / 32_768);
    const g1 = measureGrowth(late, (n) => fill('a', n), SIZE, stepTimer());
    expect(g1.steps).toEqual([4, 16]);
    expect(g1.ratio).toBe(16);
    expect(growsLinearly(g1)).toBe(false);
    // Quadratic up to 32,768 characters, then linear: steps 16 and 4.
    const early = (s: string) =>
      s.length <= 32_768 ? (s.length * s.length) / 8_192 : s.length * 4;
    const g2 = measureGrowth(early, (n) => fill('a', n), SIZE, stepTimer());
    expect(g2.steps).toEqual([16, 4]);
    expect(g2.ratio).toBe(16);
    expect(growsLinearly(g2)).toBe(false);
    // A step exactly at the bound fails: "8 or more".
    const atBound = (s: string) => (s.length <= 32_768 ? s.length : s.length * 2);
    const g3 = measureGrowth(atBound, (n) => fill('a', n), SIZE, stepTimer());
    expect(g3.steps).toEqual([4, 8]);
    expect(growsLinearly(g3)).toBe(false);
  });

  it('G5 slow samples at any size do not move the steps: the fastest sample of each size is compared', () => {
    // Samples cost 2.1 / 0.8 times as much per step on a slow core. Every sample but one in seven lands on a slow
    // core, and which size the fast ones land on rotates, so every size has fast samples among its 25.
    let n = 0;
    const timer: Timer = (fn) => {
      const steps = stepsOf(fn());
      const fast = n++ % 7 === 0;
      return steps * (fast ? 0.8 : 2.1) * PER_STEP;
    };
    const g = measureGrowth(linearSteps, (k) => fill('a', k), SIZE, timer);
    expect(g.minMs).toEqual([0.1, 0.4, 1.6]);
    expect(g.steps).toEqual([4, 4]);
    expect(growsLinearly(g)).toBe(true);
  });

  it('G6 the 100 ms figure is the median of the REPS single calls at the full size', () => {
    // Growth samples cost 1 ms; the single calls at 262,144 cost 7, 1, 6, 2, 5, 3, 4 ms: the median is 4.
    const full = [7, 1, 6, 2, 5, 3, 4];
    let n = 0;
    const g = measureGrowth(linearSteps, (k) => fill('a', k), SIZE, (fn) => {
      fn();
      return n++ < 75 ? 1 : full[n - 76];
    });
    expect(g.ms).toBe(4);
  });

  it('G7 the real quadratic stub and the pre-EZD-142 email regex fail; the real linear stub passes', () => {
    // Small sizes keep the quadratic runs short: 4,096 characters, growth sizes 128, 512 and 2,048.
    const quad = measureGrowth(quadratic, (n) => fill('a', n), 4096);
    expect(quad.sizes).toEqual([128, 512, 2048]);
    expect(growsLinearly(quad)).toBe(false);
    expect(quad.ratio).toBeGreaterThan(RATIO_BOUND);
    const legacy = measureGrowth(legacyEmailScrub, (n) => fill('a', n), 4096);
    expect(growsLinearly(legacy)).toBe(false);
    expect(legacy.ratio).toBeGreaterThan(RATIO_BOUND);
    const lin = measureGrowth(linear, (n) => fill('a', n), 65_536);
    expect(lin.sizes).toEqual([2048, 8192, 32_768]);
    expect(growsLinearly(lin)).toBe(true);
  });

  // AC-EZD-2194-1: the cause, as a test (as ezd-2068 C1 and ezd-2072 K2 do). CI read 8.334 for a linear function
  // (run 49390426320). Suppose a run longer than some length always picks up a cost E on top of its work (one
  // interrupt, cache refill or host pause that the fastest of 25 runs does not escape). The old check times a short run
  // of 65,536 characters against one of 262,144, so E can land in the long run only. With 1 ms per 65,536 steps,
  // (4 + E) / 1 = 8.334 for E = 4.334. Here every growth sample has the same length (131,072 characters), so E lands
  // in all of them or in none, and both steps read 4. This shows the cause is enough to give the CI figure; it was
  // inferred from the CI figures, not watched on the runner (vault/build/assumptions/EZD-2194.md).
  it('G8 AC-EZD-2194-1 cause: a cost on long runs only gives the old check 8.334; the new check reads 4 and 4', () => {
    const E = 4.334;
    const timerWithCostAbove =
      (length: number): Timer =>
      (fn) => {
        const out = fn();
        const steps = Array.isArray(out) ? stepsOf(out) : (out as number);
        return steps * PER_STEP + (steps > length ? E : 0);
      };
    for (const length of [100_000, 200_000]) {
      const old = measureScaling(linearSteps, (n) => fill('a', n), SIZE, timerWithCostAbove(length));
      expect(old.smallMinMs).toBe(1);
      expect(old.largeMinMs).toBeCloseTo(8.334, 10);
      expect(old.ratio).toBeCloseTo(8.334, 10);
      expect(old.ratio).toBeGreaterThan(RATIO_BOUND);
      const g = measureGrowth(linearSteps, (n) => fill('a', n), SIZE, timerWithCostAbove(length));
      expect(g.steps).toEqual([4, 4]);
      expect(growsLinearly(g)).toBe(true);
    }
  });
});
