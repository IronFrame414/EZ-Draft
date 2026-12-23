// EZD-1701 (AC-EZD-1701-1; vault/build/assumptions/EZD-1701.md Settled). node:test, Node built-ins only. Expected values
// come from the rules: one draw call per layer and kind (11 rule 4; EZD-901b "One draw call per layer"; three
// reference kinds: lines, fills, text) plus the plan's nine overlay draws named in scene.ts; rows written are rows whose
// updated_seq changed (EZD-120d save test page); budgets from 11 Budgets.
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const run = () => import('../editor-run.mjs');
const registry = () => import('../registry.mjs');
const config = () => import('../perf.config.mjs');
const check = () => import('../check.mjs');
const budgets = () => import('../budgets.mjs');

const BENCH = '0b5f7a52-2a5d-4c8e-9a0e-6a4f3f1d2c10';

describe('EZD-1701 editor collector', () => {
  test('allowedDrawCalls: batches + 3 per reference layer + 9 overlays', async () => {
    const { allowedDrawCalls, REFERENCE_KINDS, OVERLAY_DRAWS } = await run();
    assert.equal(REFERENCE_KINDS, 3);
    assert.equal(OVERLAY_DRAWS, 9);
    assert.equal(allowedDrawCalls({ batches: 0, referenceLayers: 0 }), 9);
    assert.equal(allowedDrawCalls({ batches: 12, referenceLayers: 8 }), 12 + 24 + 9);
  });

  test('countWritten counts rows whose updated_seq changed, and new rows', async () => {
    const { countWritten } = await run();
    assert.equal(countWritten({ a: 1, b: 2 }, { a: 1, b: 2 }), 0);
    assert.equal(countWritten({ a: 1, b: 2 }, { a: 3, b: 2 }), 1);
    assert.equal(countWritten({ a: 1 }, { a: 1, c: 5 }), 1);
  });

  test('the moved wall is benchmark object 562 (benchmarkObjectId format)', async () => {
    const { BENCHMARK_WALL } = await run();
    assert.equal(BENCHMARK_WALL, 'b0000000-0000-4000-8000-000000000232');
  });

  test('projectOf reads the editor URL', async () => {
    const { projectOf } = await run();
    assert.equal(projectOf(`/projects/${BENCH}`), BENCH);
    assert.equal(projectOf(`/projects/${BENCH}/field`), BENCH);
    assert.equal(projectOf('/projects/{benchmark}'), null);
    assert.equal(projectOf('/'), null);
  });

  test('editorInput maps one run to every row, and a failed step to an error', async () => {
    const { editorInput } = await run();
    const outcome = {
      errors: {},
      openCold: 2100.04,
      openCached: 800.26,
      draw: { drawCalls: 30, batches: 10, referenceLayers: 4, sampled: 12 },
      toolPick: 20,
      tabFirst3d: 700,
      edit: { built: 1, changed: 1, wall: 'w1' },
      autosave: 120.55,
      saveStatus: 200,
      rows: 1,
      tabSwitch: { plan: 40, threeD: 60 },
      firstCards: 500,
    };
    const v = (id) => editorInput(id, outcome, 'desktop');
    assert.deepEqual(v('draw-calls-per-frame'), {
      value: 30,
      details: { profile: 'desktop', allowed: 10 + 12 + 9, batches: 10, referenceLayers: 4, sampled: 12 },
    });
    assert.equal(v('buffers-rebuilt-per-edit:ipad').value, 1);
    assert.equal(v('buffers-rebuilt-per-edit').details.changed, 1);
    assert.equal(v('rows-written-per-save').value, 1);
    assert.equal(v('rows-written-per-save').details.changed, 1);
    assert.equal(v('autosave-ms').value, 120.6);
    assert.equal(v('project-open-ms').value, 800.3);
    assert.equal(v('project-open-cold-ms').value, 2100);
    assert.equal(v('tool-pick-ms').value, 20);
    assert.equal(v('tab-first-3d-ms').value, 700);
    assert.equal(v('tab-switch-ms').value, 60);
    assert.equal(v('projects-first-cards-ms').value, 500);

    const failed = { errors: { edit: 'Timeout 30000ms exceeded' }, openCached: 1, openCold: 1 };
    assert.deepEqual(editorInput('rows-written-per-save', failed, 'ipad-1x'), {
      error: 'step_failed',
      details: { profile: 'ipad-1x', step: 'edit', message: 'Timeout 30000ms exceeded' },
    });
    assert.equal(editorInput('draw-calls-per-frame', { unexpected: true }, 'desktop').error, 'unexpected_error');
    assert.equal(editorInput('draw-calls-per-frame', { error: 'no_benchmark_project' }, 'desktop').error, 'no_benchmark_project');
    assert.throws(() => editorInput('nope', outcome, 'desktop'));
  });

  test('a measured run passes every editor gate row, and an extra rebuild or draw fails it', async () => {
    const { editorInput } = await run();
    const { evaluate } = await check();
    const { BUDGETS } = await budgets();
    const good = {
      errors: {},
      draw: { drawCalls: 31, batches: 10, referenceLayers: 4, sampled: 3 },
      edit: { built: 1, changed: 1, wall: 'w1' },
      rows: 1,
    };
    const rows = (o) =>
      [
        ['draw-calls-per-frame', 'draw-calls.frame'],
        ['buffers-rebuilt-per-edit', 'buffers-per-edit'],
        ['rows-written-per-save', 'rows-per-save'],
      ].map(([id, budgetId]) => ({ id, budgetId, owner: 'EZD-1701', ...editorInput(id, o, 'desktop') }));
    const ok = evaluate(rows(good), BUDGETS);
    assert.deepEqual(ok.rows.map((r) => r.status), ['pass', 'pass', 'pass']);
    const bad = evaluate(
      rows({ ...good, draw: { ...good.draw, drawCalls: 32 }, edit: { ...good.edit, built: 2 }, rows: 2 }),
      BUDGETS,
    );
    assert.deepEqual(bad.rows.map((r) => r.status), ['fail', 'fail', 'fail']);
  });
});

describe('EZD-1701 editor rows wiring', () => {
  test('no registry row is pending; the gate counts run at desktop and ipad-1x, the times at desktop', async () => {
    const { MEASUREMENTS } = await registry();
    assert.deepEqual(MEASUREMENTS.filter((m) => m.status === 'pending').map((m) => m.id), []);
    const editor = MEASUREMENTS.filter((m) => m.collector === 'editor');
    assert.deepEqual(
      editor.map((m) => [m.id, m.budget, m.profile]),
      [
        ['draw-calls-per-frame', 'draw-calls.frame', 'desktop'],
        ['draw-calls-per-frame:ipad', 'draw-calls.frame', 'ipad-1x'],
        ['buffers-rebuilt-per-edit', 'buffers-per-edit', 'desktop'],
        ['buffers-rebuilt-per-edit:ipad', 'buffers-per-edit', 'ipad-1x'],
        ['rows-written-per-save', 'rows-per-save', 'desktop'],
        ['rows-written-per-save:ipad', 'rows-per-save', 'ipad-1x'],
        ['project-open-ms', 'open.cached', 'desktop'],
        ['project-open-cold-ms', 'open.cold', 'desktop'],
        ['tab-switch-ms', 'tab-switch', 'desktop'],
        ['tab-first-3d-ms', 'tab-first-3d', 'desktop'],
        ['autosave-ms', 'autosave', 'desktop'],
        ['tool-pick-ms', 'tool-pick', 'desktop'],
        ['projects-first-cards-ms', 'projects.first-cards', 'desktop'],
      ],
    );
    // Every trend budget in budgets.mjs has a row measuring it (AC-EZD-1701-1 "every trend budget is recorded").
    const { BUDGETS } = await budgets();
    const measured = new Set(MEASUREMENTS.map((m) => m.budget));
    // frame.max is judged inside each frame row (check.mjs evaluate), not on a row of its own.
    for (const b of Object.values(BUDGETS)) {
      if (b.kind === 'trend' && b.id !== 'frame.max') assert.ok(measured.has(b.id), b.id);
    }
  });

  test('the config opens every editor row on the benchmark project with the office session', async () => {
    const { MEASUREMENTS } = await registry();
    const { default: cfg } = await config();
    for (const m of MEASUREMENTS.filter((x) => x.collector === 'editor')) {
      const entry = cfg.measurements.find((e) => e.id === m.id);
      assert.deepEqual(entry, { id: m.id, url: '/projects/{benchmark}', session: 'office' }, m.id);
    }
  });

  test('fillBenchmark fills {benchmark}, or gives null with no benchmark project', async () => {
    const { fillBenchmark } = await check();
    assert.equal(fillBenchmark('/projects/{benchmark}', BENCH), `/projects/${BENCH}`);
    assert.equal(fillBenchmark('/projects/{benchmark}', undefined), null);
    assert.equal(fillBenchmark('/projects/{project}', undefined), '/projects/{project}');
    assert.equal(fillBenchmark(undefined, BENCH), undefined);
  });

  // EZD-2218: runCheck runs fillUrl(fillBenchmark(url)); a {benchmark} row with no benchmark project reaches fillUrl
  // as null and must stay null (an error row), not throw.
  test('fillUrl leaves a null url (a {benchmark} row with no benchmark project) null', async () => {
    const { fillBenchmark, fillUrl } = await check();
    assert.equal(fillUrl(null, undefined), null);
    assert.equal(fillUrl(fillBenchmark('/projects/{benchmark}', undefined), undefined), null);
    assert.equal(fillUrl(undefined, BENCH), undefined);
    assert.equal(fillUrl('/projects/{project}', BENCH), `/projects/${BENCH}`);
  });
});
