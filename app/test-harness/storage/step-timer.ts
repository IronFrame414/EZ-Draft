// EZD-2208 (AC-EZD-2208-1): the steps of a storage test, each with the milliseconds it took, so a test that runs out
// its limit says which step held it instead of a bare "Test timed out in 15000ms". It only measures: it adds no wait,
// no retry and no limit of its own, and a step's result or error passes through unchanged. The report names every
// finished step and, when the limit ended the test mid-step, each step still running (a step may hold inner steps,
// such as one request of an upload) and how long it had run.
export type StepRecord = { name: string; ms: number; outcome: 'done' | 'failed' };

export type StepTimer = {
  // Runs one step and records its time.
  step<T>(name: string, run: () => Promise<T>): Promise<T>;
  // Finished steps in order.
  readonly steps: readonly StepRecord[];
  // One line: "<name> <ms> ms, ...", then "; still running: <name> after <ms> ms, ..." for steps not ended.
  report(): string;
};

export function stepTimer(now: () => number = () => performance.now()): StepTimer {
  const steps: StepRecord[] = [];
  const running: Array<{ name: string; startedAt: number }> = [];
  const ms = (from: number) => Math.round(now() - from);
  return {
    steps,
    async step<T>(name: string, run: () => Promise<T>): Promise<T> {
      const open = { name, startedAt: now() };
      const { startedAt } = open;
      running.push(open);
      try {
        const value = await run();
        steps.push({ name, ms: ms(startedAt), outcome: 'done' });
        return value;
      } catch (e) {
        steps.push({ name, ms: ms(startedAt), outcome: 'failed' });
        throw e;
      } finally {
        running.splice(running.indexOf(open), 1);
      }
    },
    report(): string {
      const done = steps
        .map((s) => `${s.name} ${s.ms} ms${s.outcome === 'failed' ? ' (failed)' : ''}`)
        .join(', ');
      const open = running.length
        ? `still running: ${running.map((r) => `${r.name} after ${ms(r.startedAt)} ms`).join(', ')}`
        : '';
      return [done || 'no step finished', open].filter(Boolean).join('; ');
    },
  };
}
