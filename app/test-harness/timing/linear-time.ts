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
//
// EZD-2072: the thread's CPU time is not kept the same way on every system. macOS counts it as the thread runs.
// Linux (the GitHub runner) brings a thread's own figure up to date only on a scheduler tick or when the thread
// leaves the core, so a run with no tick in it reads 0; the whole process's figure is brought up to date on every
// read. A 65,536-character scrub is shorter than a tick, so the fastest of 25 small runs read 0 there, was counted
// as 1 microsecond, and the ratio came out as the large run's microseconds (1994, 2604 and 2901 against 8, CI run
// 47432278541). So the thread clock is used only where it can time a short run (timesShortRuns, checked once when
// this file loads); elsewhere the process clock is, as before EZD-2068. The bound, the fastest-run ratio and the
// median for the 100 ms limit are unchanged.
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
type ReadCpu = (previous?: CpuUsage) => CpuUsage;
// Present in this repo's Node (22.23); a Node without it uses the whole process's CPU time.
const threadCpuUsage = (process as { threadCpuUsage?: ReadCpu }).threadCpuUsage;

const timerOf =
  (read: ReadCpu): Timer =>
  (fn) => {
    const start = read();
    sink = fn();
    const used = read(start);
    return (used.user + used.system) / 1000;
  };
export const processCpuMs: Timer = timerOf((previous) => process.cpuUsage(previous));
export const threadCpuMs: Timer | undefined = threadCpuUsage
  ? timerOf((previous) => threadCpuUsage.call(process, previous))
  : undefined;

// EZD-2072: a clock is only of use here if it can time one short run. PROBE_RUNS runs of a fixed piece of work, each
// far longer than a microsecond (the unit both clocks report in) and far shorter than a scheduler tick (1 to 10 ms):
// work costs CPU time, so a clock that follows the work reads over 0 for every one of them; a clock that only moves
// on a tick reads 0 for most.
export const PROBE_RUNS = 16;
function probeWork(): number {
  let h = 0;
  for (let i = 0; i < 20_000; i++) h = (h * 31 + i) | 0;
  return h;
}
export function timesShortRuns(time: Timer): boolean {
  for (let i = 0; i < PROBE_RUNS; i++) {
    if (!(time(probeWork) > 0)) return false;
  }
  return true;
}

// The clock every check here uses: the thread's where it can time a short run, else the process's.
export const cpuClock: 'thread' | 'process' =
  threadCpuMs && timesShortRuns(threadCpuMs) ? 'thread' : 'process';
const clockMs: Timer = cpuClock === 'thread' && threadCpuMs ? threadCpuMs : processCpuMs;

export function cpuMs(fn: () => unknown): number {
  return clockMs(fn);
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

// EZD-2194: the ratio above (fastest run of n over fastest run of n/4) failed twice more on the GitHub runner for a
// linear function, 8.24 and 8.33 (CI runs 47994684313 and 49390426320), both on the cheapest T7 inputs, whose
// n/4 run takes about 0.2 ms. The ratio compares the fastest of 25 runs of each size. A cost that comes in lumps (an
// interrupt, a switch of core, a cache refill, time a virtual machine's host takes away) is more likely to miss a
// short run than a run four times as long, so the fastest short run can be clean while even the fastest long run
// still carries a lump, and the ratio reads high (inferred from the CI figures; ezd-2194-growth.test.ts G8 shows such
// a cost gives 8.334). So the growth check here:
//   - times SAMPLES of the same length at every size: GROWTH_BATCHES[i] calls on an input of GROWTH_SIZES[i] x size,
//     so every sample works through size / 2 characters, and whatever lands per millisecond has the same chance in
//     each. The shortest sample is twice the old n/4 run;
//   - judges growth over three sizes, size / 32, size / 8 and size / 2, steps of FACTOR (4), and fails when EITHER
//     step is RATIO_BOUND (8) or more. A linear function's steps are both 4 and a quadratic one's both 16;
//   - compares the fastest sample of each size, over RATIO_REPS rounds, as EZD-2068 does;
//   - holds the 100 ms limit (AC-EZD-142-1) on the median of REPS single calls at `size` itself, as before.
// The sizes stop at size / 2 so that a check costs about 1.4 times the old one: the load test that runs it 20 times
// with every core busy (ezd-2054-load.test.ts) took 26.7 s of its 60 s on the runner.
export const GROWTH_SIZES = [1 / 32, 1 / 8, 1 / 2] as const;
export const GROWTH_BATCHES = [16, 4, 1] as const;

export type Growth = {
  // The size the 100 ms limit is held at, and the median CPU milliseconds of one call there over REPS calls.
  size: number;
  ms: number;
  // Input lengths of the three growth sizes.
  sizes: [number, number, number];
  // Fastest CPU milliseconds of one call at each growth size (a sample's time / its batch), over RATIO_REPS rounds.
  minMs: [number, number, number];
  // minMs[1] / minMs[0] and minMs[2] / minMs[1].
  steps: [number, number];
  // The larger step: under RATIO_BOUND only when both steps are.
  ratio: number;
};

// Times `run` on make(size) and on the three growth sizes. One untimed warm-up call of each input; then RATIO_REPS
// rounds of one sample per growth size, smallest first; then REPS single calls on make(size). Each timed function
// returns its calls' results (so none can be optimised away and a stand-in timer can read them). `time` is cpuMs
// except in tests of this function.
export function measureGrowth(
  run: (input: string) => unknown,
  make: (size: number) => string,
  size: number,
  time: Timer = cpuMs,
): Growth {
  const full = make(size);
  const inputs = GROWTH_SIZES.map((f) => make(Math.floor(size * f)));
  sink = run(full);
  for (const input of inputs) sink = run(input);
  const mins = [Infinity, Infinity, Infinity];
  for (let r = 0; r < RATIO_REPS; r++) {
    for (let i = 0; i < 3; i++) {
      const input = inputs[i];
      const batch = GROWTH_BATCHES[i];
      const ms =
        time(() => {
          const out: unknown[] = [];
          for (let k = 0; k < batch; k++) out.push(run(input));
          return out;
        }) / batch;
      if (ms < mins[i]) mins[i] = ms;
    }
  }
  const fullTimes: number[] = [];
  for (let r = 0; r < REPS; r++) fullTimes.push(time(() => [run(full)]));
  // A sample under the clock's resolution counts as 1 microsecond, so a step stays finite (as in measureScaling).
  const steps: [number, number] = [
    mins[1] / Math.max(mins[0], 0.001),
    mins[2] / Math.max(mins[1], 0.001),
  ];
  return {
    size: full.length,
    ms: median(fullTimes),
    sizes: [inputs[0].length, inputs[1].length, inputs[2].length],
    minMs: [mins[0], mins[1], mins[2]],
    steps,
    ratio: Math.max(steps[0], steps[1]),
  };
}

// True when both steps are under the bound: linear, not quadratic, over the whole range.
export function growsLinearly(g: Growth): boolean {
  return g.steps[0] < RATIO_BOUND && g.steps[1] < RATIO_BOUND;
}
