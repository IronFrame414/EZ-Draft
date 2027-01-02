// EZD-2153 (AC-EZD-2153-1, AC-EZD-2153-3). node:test, Node built-ins only. The real cause of the red perf-check T1 on
// lane gates (vault/build/assumptions/EZD-2153.md): a download-size row past its budget, never a time. Expected
// values: the budgets of section 3 table B as evaluate.test.mjs pins them (15,420; 300,000; 200,000 bytes; the times
// from 11 Budgets), "trend rows are recorded and never fail" (budgets.mjs, G1; 11 opening paragraph), and the values
// the lane gates recorded (15,514; 15,427; 15,453; 341,099 bytes).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { startFixtureServer } from './fixture-server.mjs';
import { PAN_HTML, htmlPage, padJs, runCli, tmpDir, writeConfig } from './helpers.mjs';

const budgets = () => import('../budgets.mjs');
const check = () => import('../check.mjs');
const row = (id, budgetId, value, details) => ({ id, budgetId, owner: 'EZD-2153', value, ...(details ? { details } : {}) });

describe('EZD-2153 a busy machine cannot fail the performance check; a failing row is named', () => {
  test('every time budget is a trend row, so no time can fail the check', async () => {
    const { BUDGETS } = await budgets();
    const times = Object.values(BUDGETS).filter((b) => b.unit === 'ms');
    // 11 Budgets: frame (desktop, iPad, longest), tool pick, tab switch, first 3D, open (cached, cold), first cards,
    // autosave; EZD-3157: the 2.5D build spec's sheet set, PDF export and takeoff; EZD-3156: its plan and elevation
    // redraw and 3D rebuild.
    assert.equal(times.length, 16);
    assert.deepEqual(
      times.filter((b) => b.kind !== 'trend').map((b) => b.id),
      [],
    );
  });

  test('times ten times over budget (a starved machine) leave the check passing with no failing line', async () => {
    const { evaluate, failLines } = await check();
    const { BUDGETS } = await budgets();
    const out = evaluate(
      [
        row('tool-pick-ms', 'tool-pick', 500),
        row('tab-switch-ms', 'tab-switch', 1500),
        row('tab-first-3d-ms', 'tab-first-3d', 10000),
        row('project-open-ms', 'open.cached', 10000),
        row('project-open-cold-ms', 'open.cold', 25000),
        row('projects-first-cards-ms', 'projects.first-cards', 10000),
        row('autosave-ms', 'autosave', 3000),
        row('frame-times-during-pan', 'frame.desktop', 170, { stats: { max: 400 } }),
        row('long-tasks-during-load', 'long-tasks.load', 40),
      ],
      BUDGETS,
    );
    assert.equal(out.pass, true);
    assert.deepEqual(
      out.rows.map((r) => r.status),
      Array(9).fill('trend'),
    );
    assert.deepEqual(failLines(out.rows), []);
  });

  test('the recorded lane-gate failures: each is a size row past its budget, named with both numbers', async () => {
    const { evaluate, failLines } = await check();
    const { BUDGETS } = await budgets();
    const out = evaluate(
      [
        row('inline-messages:projects-settings', 'inline-messages.projects-settings', 15514), // EZD-1211
        row('inline-messages:projects-settings', 'inline-messages.projects-settings', 15427), // EZD-1410
        row('inline-messages:projects-settings', 'inline-messages.projects-settings', 15453), // EZD-1413
        row('js-size:settings-catalog-items', 'download.projects-settings', 341099), // EZD-1609
        row('inline-messages:projects-settings', 'inline-messages.projects-settings', 15420), // at the budget
        row('tool-pick-ms', 'tool-pick', 199.2), // the slow time of the same run: not a failure
      ],
      BUDGETS,
    );
    assert.equal(out.pass, false);
    assert.deepEqual(
      out.rows.map((r) => r.status),
      ['fail', 'fail', 'fail', 'fail', 'pass', 'trend'],
    );
    assert.deepEqual(failLines(out.rows), [
      'PERF OVER BUDGET: inline-messages:projects-settings 15514 > 15420 bytes (94 over)',
      'PERF OVER BUDGET: inline-messages:projects-settings 15427 > 15420 bytes (7 over)',
      'PERF OVER BUDGET: inline-messages:projects-settings 15453 > 15420 bytes (33 over)',
      'PERF OVER BUDGET: js-size:settings-catalog-items 341099 > 300000 bytes (41099 over)',
    ]);
  });

  test('a row that could not be measured and a row with a rule are named too', async () => {
    const { evaluate, failLines } = await check();
    const { BUDGETS } = await budgets();
    const out = evaluate(
      [
        { id: 'js-size:sign-in', budgetId: 'download.sign-in', owner: 'EZD-2153', error: 'navigation_failed' },
        row('draw-calls-per-frame', 'draw-calls.frame', 9, { allowed: 8 }),
        row('react-commits-during-pan', 'react-commits.pan', 1),
      ],
      BUDGETS,
    );
    assert.deepEqual(failLines(out.rows), [
      'PERF ROW ERROR: js-size:sign-in navigation_failed',
      'PERF OVER BUDGET: draw-calls-per-frame 9 breaks value <= allowed',
      'PERF OVER BUDGET: react-commits-during-pan 1 > 0 count (1 over)',
    ]);
  });

  test('the CLI prints the failing row line on a red run and none on a green run', { timeout: 300000 }, async () => {
    // A 400,000-byte script that does not compress against the 200,000-byte client-link budget (cli.test.mjs T10).
    const server = await startFixtureServer({
      '/pan.html': { body: PAN_HTML },
      '/big.html': { body: htmlPage(['/big.js']) },
      '/big.js': { body: padJs(400000) },
      '/small.html': { body: htmlPage(['/small.js']) },
      '/small.js': { body: padJs(10000) },
    });
    try {
      const dir = tmpDir();
      const cfg = writeConfig(dir, [
        { id: 'js-size:fixture-big', budget: 'download.client-link', url: '/big.html' },
        { id: 'js-size:fixture-small', budget: 'download.client-link', url: '/small.html' },
      ]);
      const base = ['--config', cfg, '--out', path.join(dir, 'out'), '--base-url', server.baseUrl];
      const red = await runCli([...base, '--only', 'js-size:fixture-big']);
      assert.equal(red.status, 1, red.stdout + red.stderr);
      const lines = red.stdout.split('\n').filter((l) => /^PERF (OVER BUDGET|ROW ERROR): /.test(l));
      assert.equal(lines.length, 1, red.stdout);
      const m = /^PERF OVER BUDGET: js-size:fixture-big (\d+) > 200000 bytes \((\d+) over\)$/.exec(lines[0]);
      assert.ok(m, lines[0]);
      assert.ok(Number(m[1]) > 200000);
      assert.equal(Number(m[2]), Number(m[1]) - 200000);
      // The line follows PERF FAIL, after the long bundle report.
      assert.ok(red.stdout.indexOf('PERF FAIL: js-size:fixture-big') < red.stdout.indexOf(lines[0]));

      const green = await runCli([...base, '--only', 'js-size:fixture-small']);
      assert.equal(green.status, 0, green.stdout + green.stderr);
      assert.doesNotMatch(green.stdout, /PERF (OVER BUDGET|ROW ERROR)/);
    } finally {
      await server.close();
    }
  });
});
