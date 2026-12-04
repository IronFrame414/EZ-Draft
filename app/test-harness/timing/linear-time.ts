// EZD-2054 (AC-EZD-2054-2): linear-time checks that a busy Mac cannot break. The EZD-142 tests timed one call with
// performance.now() against 100 ms; with other lanes' gates running (load 20-60 on 12 cores) the test process waits
// for a core, and that wait counts as wall-clock time. Here:
//   - time is the process's CPU time (process.cpuUsage, user + system), so time spent waiting for a core is not
//     counted;
//   - small and large runs are interleaved, and the time held against the 100 ms limit is the median of REPS runs, so
//     one slow run (a GC pause) does not decide it;
//   - the proof of linear time is the growth from size n/FACTOR to size n, a ratio of two times taken on the same
//     machine at the same moment, so how fast the machine is cancels out.
// The bound on the ratio is reasoned, not measured: with FACTOR = 4 a linear function's time grows 4 times and a
// quadratic one's 16 times; the bound is their geometric middle, 4 * sqrt(4) = 8. A fixed cost per call only lowers
// the ratio, so a linear function stays under 8, and a quadratic one stays over 8 once its quadratic part is more
// than about half its time.
//
// EZD-2068: CPU time is not the same on every core. This Mac has three kinds (2 super, 4 performance, 6 efficiency);
// measured, the same scrubText call costs 0.8 ms of CPU on the fastest and 2.1 ms on an efficiency core. With every
// core busy the test thread is moved between them, short runs landing more often on a fast core than long ones, so
// the median small run and the median large run can come from different kinds of core: 4 times the work at up to
// 2.6 times the cost per step reads as a ratio over 8 for a linear function (8.20 on EZD-611b and EZD-617). So:
//   - the ratio compares the fastest small run with the fastest large run. Neighbours can only add to a run's time
//     (a slower core, a colder cache), never take from it, so the fastest of RATIO_REPS runs of each size is the cost
//     on the fastest core, the one figure they cannot inflate;
//   - time is the CPU time of the test's own thread where Node has process.threadCpuUsage, so the garbage collector's
//     and compiler's helper threads are not counted either.
// The bound stays 8. A quadratic function's fastest runs still differ 16 times.
export const FACTOR = 4;
export const RATIO_BOUND = FACTOR * Math.sqrt(FACTOR); // 8
export const REPS = 7;
// Pairs timed for the ratio. Under full load about 1 run in 3 is on a fast core from start to end (measured); the
// chance that none of 25 is, is (2/3)^25, about 1 in 25,000.
export const RATIO_REPS = 25;

export type Scaling = {
  smallSize: number;
  largeSize: number;
  // Median CPU milliseconds of one call, over the first REPS pairs.
  smallMs: number;
  largeMs: number;
  // Fastest CPU milliseconds of one call, over all RATIO_REPS pairs.
  smallMinMs: number;
  largeMinMs: number;
  // largeMinMs / smallMinMs.
  ratio: number;
};

// Returns the CPU milliseconds `fn` took; `fn`'s result is kept so the call cannot be optimised away.
export type Timer = (fn: () => unknown) => number;

// Results are kept here so no call can be optimised away.
let sink: unknown;

type CpuUsage = { user: number; system: number };
// Present in this repo's Node (22.23); a Node without it falls back to the whole process's CPU time.
const threadCpuUsage = (process as { threadCpuUsage?: (previous?: CpuUsage) => CpuUsage })
  .threadCpuUsage;
const cpuUsage = (previous?: CpuUsage): CpuUsage =>
  threadCpuUsage ? threadCpuUsage.call(process, previous) : process.cpuUsage(previous);

export function cpuMs(fn: () => unknown): number {
  const start = cpuUsage();
  sink = fn();
  const used = cpuUsage(start);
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

// Times `run` on make(size / FACTOR) and make(size): one untimed warm-up call of each, then RATIO_REPS interleaved
// pairs. `time` is cpuMs except in tests of this function.
export function measureScaling(
  run: (input: string) => unknown,
  make: (size: number) => string,
  size: number,
  time: Timer = cpuMs,
): Scaling {
  const small = make(Math.floor(size / FACTOR));
  const large = make(size);
  sink = run(small);
  sink = run(large);
  const smallTimes: number[] = [];
  const largeTimes: number[] = [];
  for (let i = 0; i < RATIO_REPS; i++) {
    smallTimes.push(time(() => run(small)));
    largeTimes.push(time(() => run(large)));
  }
  const smallMinMs = Math.min(...smallTimes);
  const largeMinMs = Math.min(...largeTimes);
  // A small run under the clock's resolution counts as 1 microsecond, so the ratio stays finite.
  return {
    smallSize: small.length,
    largeSize: large.length,
    smallMs: median(smallTimes.slice(0, REPS)),
    largeMs: median(largeTimes.slice(0, REPS)),
    smallMinMs,
    largeMinMs,
    ratio: largeMinMs / Math.max(smallMinMs, 0.001),
  };
}

// True when the growth from n/4 to n is under the bound: linear, not quadratic.
export function scalesLinearly(s: Scaling): boolean {
  return s.ratio < RATIO_BOUND;
}

export function keep(): unknown {
  return sink;
}
