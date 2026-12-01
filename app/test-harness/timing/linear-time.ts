// EZD-2054 (AC-EZD-2054-2): linear-time checks that a busy Mac cannot break. The EZD-142 tests timed one call with
// performance.now() against 100 ms; with other lanes' gates running (load 20-60 on 12 cores) the test process waits
// for a core, and that wait counts as wall-clock time. Here:
//   - time is the process's CPU time (process.cpuUsage, user + system), so time spent waiting for a core is not
//     counted;
//   - each figure is the median of REPS runs, small and large interleaved, so one slow run (a GC pause, a move to a
//     slower core) does not decide it;
//   - the proof of linear time is the growth from size n/FACTOR to size n, a ratio of two times taken on the same
//     machine at the same moment, so how fast the machine is cancels out.
// The bound on the ratio is reasoned, not measured: with FACTOR = 4 a linear function's time grows 4 times and a
// quadratic one's 16 times; the bound is their geometric middle, 4 * sqrt(4) = 8. A fixed cost per call only lowers
// the ratio, so a linear function stays under 8, and a quadratic one stays over 8 once its quadratic part is more
// than about half its time.
export const FACTOR = 4;
export const RATIO_BOUND = FACTOR * Math.sqrt(FACTOR); // 8
export const REPS = 7;

export type Scaling = {
  smallSize: number;
  largeSize: number;
  // Median CPU milliseconds of one call.
  smallMs: number;
  largeMs: number;
  ratio: number;
};

// Results are kept here so no call can be optimised away.
let sink: unknown;

export function cpuMs(fn: () => unknown): number {
  const start = process.cpuUsage();
  sink = fn();
  const used = process.cpuUsage(start);
  return (used.user + used.system) / 1000;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

// `unit` repeated to fill `size` characters less the tail, then the tail: the shape of every EZD-142 input.
export function fill(unit: string, size: number, tail = ''): string {
  return unit.repeat(Math.floor((size - tail.length) / unit.length)) + tail;
}

// Times `run` on make(size / FACTOR) and make(size): one untimed warm-up call of each, then REPS interleaved pairs.
export function measureScaling(
  run: (input: string) => unknown,
  make: (size: number) => string,
  size: number,
): Scaling {
  const small = make(Math.floor(size / FACTOR));
  const large = make(size);
  sink = run(small);
  sink = run(large);
  const smallTimes: number[] = [];
  const largeTimes: number[] = [];
  for (let i = 0; i < REPS; i++) {
    smallTimes.push(cpuMs(() => run(small)));
    largeTimes.push(cpuMs(() => run(large)));
  }
  const smallMs = median(smallTimes);
  const largeMs = median(largeTimes);
  // A small run under the clock's resolution counts as 1 microsecond, so the ratio stays finite.
  return {
    smallSize: small.length,
    largeSize: large.length,
    smallMs,
    largeMs,
    ratio: largeMs / Math.max(smallMs, 0.001),
  };
}

// True when the growth from n/4 to n is under the bound: linear, not quadratic.
export function scalesLinearly(s: Scaling): boolean {
  return s.ratio < RATIO_BOUND;
}

export function keep(): unknown {
  return sink;
}
