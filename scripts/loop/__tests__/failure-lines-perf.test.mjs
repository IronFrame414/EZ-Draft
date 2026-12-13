// EZD-2153: a red perf-check test is logged in loop.log with the failing row, its value and its budget. The four red
// checks of 2026-12-09 to 12-11 said only "1 failing test: e2e/perf-check.spec.ts:99 …", and were read as a slow
// machine; each was a download-size row past its budget (vault/build/assumptions/EZD-2153.md). Node built-ins only.
import test from 'node:test';
import assert from 'node:assert/strict';
import { MAX_LINE, failureSummary, perfFailLines } from '../failure-lines.mjs';

const TITLE = 'EZD-017 done when: the check passes on the empty shell (T1)';
const OVER = 'PERF OVER BUDGET: inline-messages:projects-settings 15514 > 15420 bytes (94 over)';
// What Playwright prints for the spec's first expectation (an array that should be empty), as check.mjs keeps it.
const failures = (rows) =>
  [
    'step: e2e',
    'command: pnpm -r --if-present run e2e',
    'full log: /w/check.log',
    '',
    '== failure lines ==',
    '    Error: expect(received).toEqual(expected) // deep equality',
    '    - Expected  - 1',
    `    + Received  + ${rows.length + 2}`,
    ...rows.map((r) => `    +   "${r}",`),
    '',
    '== last lines ==',
    `  1) [perf] › e2e/perf-check.spec.ts:99:7 › EZD-017 performance check › ${TITLE} ──────`,
    '    Error: expect(received).toEqual(expected) // deep equality',
    '    - Array []',
    '    + Array [',
    ...rows.map((r) => `    +   "${r}",`),
    '    + ]',
    '    Retry #1 ─────────────────────────────────────',
    ...rows.map((r) => `    +   "${r}",`),
    '  1 failed',
    `    [perf] › e2e/perf-check.spec.ts:99:7 › EZD-017 performance check › ${TITLE}`,
    '  650 passed (9.0m)',
  ].join('\n');

test('the failing performance row follows the failing test, once, with its value and budget', () => {
  const f = failures([OVER]);
  assert.deepEqual(perfFailLines(f), [OVER]);
  assert.equal(failureSummary({ failures: f }), `stage e2e; 1 failing test: e2e/perf-check.spec.ts:99 ${TITLE} [perf]; ${OVER}`);
});

test('several rows and a row that could not be measured are listed in order', () => {
  const rows = [
    'PERF OVER BUDGET: js-size:settings-catalog-items 341099 > 300000 bytes (41099 over)',
    'PERF ROW ERROR: js-size:sign-in navigation_failed',
  ];
  assert.equal(
    failureSummary({ failures: failures(rows) }),
    `stage e2e; 1 failing test: e2e/perf-check.spec.ts:99 ${TITLE} [perf]; ${rows[0]}; ${rows[1]}`,
  );
});

test('rows are added whole and only while the line fits', () => {
  const rows = Array.from({ length: 12 }, (_, i) => `PERF OVER BUDGET: js-size:page-${i} 30000${i} > 300000 bytes (${i} over)`);
  const line = failureSummary({ failures: failures(rows) });
  assert.ok(line.length <= MAX_LINE);
  const named = line.split('; ').slice(2);
  assert.ok(named.length >= 1 && named.length < rows.length);
  assert.deepEqual(named, rows.slice(0, named.length));
});

test('a check with no performance row reads as before', () => {
  const f = ['step: e2e', '  1 failed', '    [desktop] › e2e/a.spec.ts:3:7 › S › one'].join('\n');
  assert.deepEqual(perfFailLines(f), []);
  assert.equal(failureSummary({ failures: f }), 'stage e2e; 1 failing test: e2e/a.spec.ts:3 one [desktop]');
});
