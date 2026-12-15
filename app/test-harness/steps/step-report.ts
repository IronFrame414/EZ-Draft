// EZD-2160 (AC-EZD-2160-1; vault/build/assumptions/EZD-2160.md): a test that makes live database calls keeps one
// entry per step (a database setup or read, a route call) with what it answered and how long it took, and writes
// them when it fails. A test stopped by its time limit runs no assertion, so without this its log names no status
// and no call; with it the log names the step that had not answered. Nothing here changes what a test accepts.
export const NO_ANSWER = 'no answer yet';

export type Step = { step: string; answer: number | string; ms: number };

export type StepLog = {
  readonly steps: readonly Step[];
  /** Forgets the steps of the test before. */
  reset(): void;
  /** Runs one step and keeps its answer (`answer(value)`, or the thrown error's name) and its time. */
  timed<T>(
    step: string,
    run: () => PromiseLike<T>,
    answer: (value: T) => number | string,
  ): Promise<T>;
};

export function createStepLog(now: () => number = () => performance.now()): StepLog {
  const steps: Step[] = [];
  return {
    steps,
    reset() {
      steps.length = 0;
    },
    async timed(step, run, answer) {
      const entry: Step = { step, answer: NO_ANSWER, ms: 0 };
      steps.push(entry);
      const start = now();
      try {
        const value = await run();
        entry.answer = answer(value);
        return value;
      } catch (e) {
        entry.answer = `threw ${e instanceof Error ? e.name : typeof e}`;
        throw e;
      } finally {
        entry.ms = Math.round(now() - start);
      }
    },
  };
}

/** One line for the log of a failed test: every step so far, its answer and its time, and the step still waiting. */
export function stepReport(test: string, steps: readonly Step[]): string {
  const waiting = steps.findIndex((s) => s.answer === NO_ANSWER);
  const where =
    waiting === -1
      ? 'every step answered'
      : `step ${waiting + 1} (${steps[waiting].step}) had not answered`;
  const lines = steps.map((s, i) =>
    s.answer === NO_ANSWER
      ? `${i + 1}. ${s.step}: ${NO_ANSWER}`
      : `${i + 1}. ${s.step}: ${s.answer} (${s.ms} ms)`,
  );
  return `Error in ${test}: ${where}; steps: ${lines.join('; ')}`;
}
