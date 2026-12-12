// EZD-2088 (AC-EZD-2088-3; flaky-test audit 2026-12-11 A1): what the Benchmark card shows at the moment the EZD-237
// B1 wait for the history row times out, as one printed line, so a stuck run can be told from a slow one:
// - progress still showing and no error: the run is still playing (slow); the text holds the step, frame and time;
// - benchmark-error showing: the run failed, with its code;
// - neither: the run ended and the history did not list it.
// The page is asked with short limits, and a page that cannot answer (closed, crashed) is reported as such, so the
// report never hides the timeout it describes.

/** The part of a Playwright Page this report reads. */
export type BenchmarkCardPage = {
  getByTestId(id: string): {
    count(): Promise<number>;
    textContent(options?: { timeout?: number }): Promise<string | null>;
    getAttribute(name: string, options?: { timeout?: number }): Promise<string | null>;
  };
};

export type BenchmarkCardState = {
  /** The text of benchmark-progress, or null when it does not show. */
  readonly progress: string | null;
  /** The code on benchmark-error ('' when it carries none), or null when it does not show. */
  readonly error: string | null;
};

const READ_LIMIT_MS = 2000;

export function benchmarkTimeoutLine(state: BenchmarkCardState): string {
  const progress =
    state.progress === null
      ? 'benchmark progress does not show'
      : `benchmark progress text "${state.progress.replace(/\s+/g, ' ').trim()}"`;
  const error =
    state.error === null
      ? 'benchmark-error does not show'
      : state.error === ''
        ? 'benchmark-error shows'
        : `benchmark-error shows (${state.error})`;
  return `EZD-237 B1 timed out waiting for the history row: ${progress}; ${error}`;
}

export async function readBenchmarkCardState(page: BenchmarkCardPage): Promise<BenchmarkCardState> {
  const progress = page.getByTestId('benchmark-progress');
  const error = page.getByTestId('benchmark-error');
  return {
    progress:
      (await progress.count()) > 0
        ? ((await progress.textContent({ timeout: READ_LIMIT_MS })) ?? '')
        : null,
    error:
      (await error.count()) > 0
        ? ((await error.getAttribute('data-benchmark-error', { timeout: READ_LIMIT_MS })) ?? '')
        : null,
  };
}

/** The line to print on a timeout; never throws. */
export async function benchmarkTimeoutReport(page: BenchmarkCardPage): Promise<string> {
  try {
    return benchmarkTimeoutLine(await readBenchmarkCardState(page));
  } catch (e) {
    const why = e instanceof Error ? e.message : String(e);
    return `EZD-237 B1 timed out waiting for the history row: the page could not be read (${why})`;
  }
}
