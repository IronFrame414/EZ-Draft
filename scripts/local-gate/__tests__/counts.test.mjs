// Counts reader of the local gate (scripts/local-gate/counts.mjs). The sample lines are the summary formats the three
// runners document: node:test TAP and spec reporters, Vitest's default reporter, Playwright's list reporter.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countLines, countsByStep, totals } from '../counts.mjs';

const LOG = [
  '',
  '===== typecheck: pnpm run typecheck',
  'Tests are not run here',
  '===== test: pnpm -r --if-present run test',
  '# tests 10',
  '# suites 2',
  '# pass 8',
  '# fail 1',
  '# cancelled 0',
  '# skipped 1',
  '# todo 0',
  '# tests 5',
  '# pass 5',
  '# fail 0',
  'app test:  Test Files  3 passed | 1 skipped (4)',
  'app test:       Tests  40 passed | 2 skipped | 1 todo (43)',
  'packages/geometry test:  \x1b[2mTest Files \x1b[22m \x1b[1m\x1b[32m2 passed\x1b[39m\x1b[22m (2)',
  'packages/geometry test:       Tests  1 failed | 6 passed (7)',
  '===== scripts tests: node --test',
  'ℹ tests 20',
  'ℹ pass 20',
  'ℹ fail 0',
  'ℹ cancelled 0',
  'ℹ skipped 0',
  'ℹ todo 0',
  '===== e2e: pnpm -r run test:e2e',
  '  2 failed',
  '  1 flaky',
  '  3 skipped',
  '  4 did not run',
  'app test:e2e:   90 passed (12.3m)',
  'a line saying 7 passed in the middle of a sentence is not a summary',
].join('\n');

test('counts are added per step from each runner summary', () => {
  const by = countsByStep(LOG);
  assert.deepEqual(Object.keys(by), ['typecheck', 'test', 'scripts tests', 'e2e']);
  assert.deepEqual(by.test.node, { tests: 15, pass: 13, fail: 1, cancelled: 0, skipped: 1, todo: 0 });
  assert.deepEqual(by.test.vitest.files, { passed: 5, failed: 0, skipped: 1 });
  assert.deepEqual(by.test.vitest.tests, { passed: 46, failed: 1, skipped: 2, todo: 1 });
  assert.deepEqual(by['scripts tests'].node, { tests: 20, pass: 20, fail: 0, cancelled: 0, skipped: 0, todo: 0 });
  assert.deepEqual(by.e2e.playwright, { passed: 90, failed: 2, flaky: 1, skipped: 3, did_not_run: 4, interrupted: 0 });
});

test('the total adds every runner: 13+46+20+90 passed, 1+1+2 failed, 1+3+3+4 skipped, 1 flaky', () => {
  assert.deepEqual(totals(countsByStep(LOG)), { passed: 169, failed: 4, skipped: 11, flaky: 1 });
});

test('a repeated step header (e2e run once more) adds to the same step', () => {
  const by = countsByStep('===== e2e: a\n  5 passed (1.0m)\n===== e2e: a\n  7 passed (2.0m)\n');
  assert.equal(by.e2e.playwright.passed, 12);
});

test('lines name only steps that ran tests, and end with the total', () => {
  const lines = countLines(countsByStep(LOG));
  assert.equal(lines.length, 4);
  assert.match(lines[0], /^test: node:test 13 passed, 1 failed, 1 skipped of 15; vitest 46 passed, 1 failed, 3 skipped in 5 files$/);
  assert.equal(lines[3], 'total: 169 passed, 4 failed, 11 skipped, 1 flaky');
});

test('an empty log has no steps and a zero total', () => {
  assert.deepEqual(countsByStep(''), {});
  assert.deepEqual(totals({}), { passed: 0, failed: 0, skipped: 0, flaky: 0 });
});
