// EZD-2088 (flaky-test audit 2026-12-11 A1).
// AC-EZD-2088-1: EZD-237 B1 is in a file the perf project matches (PERF_SPECS, one worker, after the device
// projects; the project itself is pinned by harness-config.test.ts) and in no other browser spec.
// AC-EZD-2088-2: its 150 s history-row wait and 180 s test limit are the ones it had (not raised).
// AC-EZD-2088-3: on a timeout it prints the benchmark progress text and whether benchmark-error shows.
// AC-EZD-2088-4 (the gate passes): the gate's test step runs this file, and its e2e step runs EZD-237 B1 in the perf
// project (e2e/perf-benchmark-run.spec.ts) and B2 in the iPad project (e2e/benchmark-run.spec.ts).
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  benchmarkTimeoutLine,
  benchmarkTimeoutReport,
  readBenchmarkCardState,
  type BenchmarkCardPage,
} from '../../e2e/helpers/benchmark-run-report';
import { PERF_SPECS } from './devices';

const e2e = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'e2e');
const B1 = 'EZD-237 B1 Run benchmark plays in the card and writes one benchmark_run row';
const PERF_FILE = 'perf-benchmark-run.spec.ts';

type Shown = { text?: string | null; attrs?: Record<string, string> };
function pageWith(shown: Record<string, Shown | undefined>): BenchmarkCardPage {
  return {
    getByTestId: (id) => ({
      count: async () => (shown[id] === undefined ? 0 : 1),
      textContent: async () => shown[id]?.text ?? null,
      getAttribute: async (name) => shown[id]?.attrs?.[name] ?? null,
    }),
  };
}

describe('EZD-2088 where EZD-237 B1 runs', () => {
  it('is in a file the perf project matches, and in no other browser spec', () => {
    expect(PERF_SPECS).toBe('**/perf-*.spec.ts');
    expect(PERF_FILE).toMatch(/^perf-[^/]*\.spec\.ts$/);
    const holders = readdirSync(e2e)
      .filter((f) => f.endsWith('.spec.ts'))
      .filter((f) => readFileSync(path.join(e2e, f), 'utf8').includes("'EZD-237 B1 "));
    expect(holders).toEqual([PERF_FILE]);
    const src = readFileSync(path.join(e2e, PERF_FILE), 'utf8');
    // Untagged, so the perf project's desktop routing takes it.
    expect(src).toContain(`test('${B1}', async`);
    expect(src.match(/\btest\(/g)).toHaveLength(1);
  });

  it('keeps the 150 s history-row wait and the 180 s test limit', () => {
    const src = readFileSync(path.join(e2e, PERF_FILE), 'utf8');
    expect(src).toContain(
      "await expect(tid(page, 'benchmark-row')).toHaveCount(1, { timeout: 150_000 });",
    );
    expect(src).toContain('test.setTimeout(180_000);');
    expect(src.match(/setTimeout\(/g)).toHaveLength(1);
    expect(src.match(/timeout:/g)).toHaveLength(1);
  });

  it('prints the report when the wait fails and fails with the same error', () => {
    const src = readFileSync(path.join(e2e, PERF_FILE), 'utf8');
    expect(src).toMatch(
      /try \{\s*await expect\(tid\(page, 'benchmark-row'\)\)\.toHaveCount\(1, \{ timeout: 150_000 \}\);\s*\} catch \(e\) \{\s*console\.log\(await benchmarkTimeoutReport\(page\)\);\s*throw e;\s*\}/,
    );
  });
});

describe('EZD-2088 the line printed on a timeout', () => {
  it('a slow run: the progress text, and no error', async () => {
    const page = pageWith({
      'benchmark-progress': { text: '  Pan\n Zoom  Drag  Frame 90 of 180 ' },
    });
    expect(await readBenchmarkCardState(page)).toEqual({
      progress: '  Pan\n Zoom  Drag  Frame 90 of 180 ',
      error: null,
    });
    expect(await benchmarkTimeoutReport(page)).toBe(
      'EZD-237 B1 timed out waiting for the history row: benchmark progress text "Pan Zoom Drag Frame 90 of 180"; benchmark-error does not show',
    );
  });

  it('a failed run: the error shows, with its code', async () => {
    const page = pageWith({
      'benchmark-error': { attrs: { 'data-benchmark-error': 'save_failed' } },
    });
    expect(await benchmarkTimeoutReport(page)).toBe(
      'EZD-237 B1 timed out waiting for the history row: benchmark progress does not show; benchmark-error shows (save_failed)',
    );
  });

  it('an error with no code still says it shows', () => {
    expect(benchmarkTimeoutLine({ progress: 'Pan', error: '' })).toBe(
      'EZD-237 B1 timed out waiting for the history row: benchmark progress text "Pan"; benchmark-error shows',
    );
  });

  it('a page that cannot be read is reported, not thrown', async () => {
    const page: BenchmarkCardPage = {
      getByTestId: () => ({
        count: async () => {
          throw new Error('Target page, context or browser has been closed');
        },
        textContent: async () => null,
        getAttribute: async () => null,
      }),
    };
    expect(await benchmarkTimeoutReport(page)).toBe(
      'EZD-237 B1 timed out waiting for the history row: the page could not be read (Target page, context or browser has been closed)',
    );
  });
});
