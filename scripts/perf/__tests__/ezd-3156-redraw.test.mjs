// EZD-3156 (AC-EZD-3156-1 to -3; 2.5D build spec "Performance targets for one floor of a house (about 40 walls and 300
// items)": "Plan or elevation redraw after an edit | Under 50 ms", "3D rebuild after an edit | Under 200 ms"). node:test,
// Node built-ins only. The earlier rows' values are copied from scripts/perf/budgets.mjs as it stood before this ticket
// (their sources: 11 Budgets, Q-0586, the measured + 10% rows of EZD-1995, EZD-1996 and EZD-2000, and EZD-3157's
// rows from the same spec table).
import { describe, test } from 'node:test';
import assert from 'node:assert/strict';

const budgets = () => import('../budgets.mjs');
const registry = () => import('../registry.mjs');
const config = () => import('../perf.config.mjs');
const editor = () => import('../editor-run.mjs');
const check = () => import('../check.mjs');

// Every row before EZD-3156 with its value (null: a relative or recorded-only row).
const EARLIER = {
  'download.projects-settings': 300000,
  'download.editor': 500000,
  'download.client-link': 200000,
  'download.field-pack': 200000,
  'download.sign-in': 200000,
  'download.sign-in-css': Math.ceil(4163 * 1.1),
  'download.terms': Math.ceil(171401 * 1.1),
  'download.import-review': Math.ceil(307401 * 1.1),
  'download.supplier': Math.ceil(192455 * 1.1),
  'download.editor-document': Math.ceil(69274 * 1.1),
  'inline-messages.projects-page': Math.ceil(24161 * 1.1),
  'inline-messages.editor-page': Math.ceil(34585 * 1.1),
  'inline-messages.projects-settings': Math.ceil(14018 * 1.1),
  'inline-messages.editor': Math.ceil(24612 * 1.1),
  'react-commits.pan': 0,
  'long-tasks.pan': 0,
  'long-tasks.load': null,
  'long-tasks.worker-job': 0,
  'frame.desktop': 1000 / 60,
  'frame.ipad': 1000 / 30,
  'frame.max': 100,
  'tool-pick': 50,
  'tab-switch': 150,
  'tab-first-3d': 1000,
  'open.cached': 1000,
  'open.cold': 2500,
  'projects.first-cards': 1000,
  autosave: 300,
  'sheets.regenerate': 2000,
  'pdf-export.full-set': 10000,
  'takeoff.update': 100,
  'rows-per-save': null,
  'buffers-per-edit': null,
  'draw-calls.frame': null,
  'contents.office': 0,
  'contents.editor': 0,
  'contents.field-pack': 0,
  'contents.client-link': 0,
  'contents.sign-in': 0,
};

const NEW = [
  ['redraw.plan', 50, 'Plan or elevation redraw after an edit'],
  ['redraw.elevation', 50, 'Plan or elevation redraw after an edit'],
  ['rebuild.3d', 200, '3D rebuild after an edit'],
];

const ROWS = [
  ['plan-redraw-ms', 'redraw.plan'],
  ['elevation-redraw-ms', 'redraw.elevation'],
  ['3d-rebuild-ms', 'rebuild.3d'],
  ['buffers-rebuilt-per-edit:house', 'buffers-per-edit'],
  ['react-commits-pan:house', 'react-commits.pan'],
];

const RUN = {
  errors: {},
  item: { id: 'b1000000-0000-4000-8000-0000000000aa', wallId: 'w', side: 'left', kind: 'receptacle' },
  elevation: { ms: 21.26, changed: 1, uploads: 0, built: 0, rebuilt: [] },
  plan: { ms: 18.04, changed: 1, uploads: 2, built: 0, rebuilt: [] },
  pan: { commits: 0, renderers: 1, pointerMoves: 180, wheelSteps: 8 },
  threeD: { ms: 96.55, changed: 1, uploads: 1, built: 1, rebuilt: ['b1000000-0000-4000-8000-0000000000aa'] },
};

describe('EZD-3156 budgets: plan and elevation redraw, 3D rebuild', () => {
  test('AC-1: redraw.plan 50, redraw.elevation 50 and rebuild.3d 200, ms, trend rows like tool-pick and tab-first-3d', async () => {
    const { BUDGETS } = await budgets();
    for (const [id, value, target] of NEW) {
      const b = BUDGETS[id];
      assert.ok(b, id);
      assert.equal(b.value, value, id);
      assert.equal(b.unit, 'ms', id);
      assert.equal(b.kind, BUDGETS['tool-pick'].kind, id);
      assert.equal(b.kind, BUDGETS['tab-first-3d'].kind, id);
      assert.ok(b.source.includes('Performance targets for one floor of a house (about 40 walls and 300 items)'), id);
      assert.ok(b.source.includes(target), id);
    }
  });

  test('AC-1: every earlier row keeps its value, and there are no other new rows', async () => {
    const { BUDGETS } = await budgets();
    for (const [id, value] of Object.entries(EARLIER)) {
      assert.ok(BUDGETS[id], id);
      assert.equal(BUDGETS[id].value, value, id);
    }
    assert.deepEqual(Object.keys(BUDGETS).sort(), [...Object.keys(EARLIER), ...NEW.map(([id]) => id)].sort());
  });

  test('AC-2, -3: the registry measures each on the redraw collector at the desktop profile', async () => {
    const { MEASUREMENTS } = await registry();
    const rows = MEASUREMENTS.filter((m) => m.collector === 'redraw');
    assert.deepEqual(
      rows.map((m) => [m.id, m.budget, m.status, m.profile]),
      ROWS.map(([id, budget]) => [id, budget, 'active', 'desktop']),
    );
  });

  test('AC-2: the config opens each redraw row on the seeded 40-wall house with the office session', async () => {
    const { default: cfg } = await config();
    for (const [id] of ROWS) {
      assert.deepEqual(
        cfg.measurements.find((e) => e.id === id),
        { id, url: '/projects/{house}', session: 'office' },
        id,
      );
    }
  });

  test('AC-3: a pan of the 40-wall plan passes react-commits.pan only with no React commit in it', async () => {
    const { redrawInput } = await editor();
    const { evaluate } = await check();
    const { BUDGETS } = await budgets();
    const row = (run) => ({
      id: 'react-commits-pan:house',
      budgetId: 'react-commits.pan',
      owner: 'EZD-3156',
      ...redrawInput('react-commits-pan:house', run, 'desktop'),
    });
    const none = row(RUN);
    assert.equal(none.value, 0);
    assert.equal(none.details.pointerMoves, 180);
    const one = row({ ...RUN, pan: { ...RUN.pan, commits: 1 } });
    assert.deepEqual(
      evaluate([none, one], BUDGETS).rows.map((r) => r.status),
      ['pass', 'fail'],
    );
    assert.equal(row({ ...RUN, pan: { ...RUN.pan, renderers: 0 } }).error, 'react_not_detected');
  });

  test('AC-3: the 40-wall model keeps the benchmark rows: buffers-per-edit and react-commits.pan still measured', async () => {
    const { MEASUREMENTS } = await registry();
    const ids = MEASUREMENTS.map((m) => m.id);
    for (const id of ['buffers-rebuilt-per-edit', 'buffers-rebuilt-per-edit:ipad', 'react-commits-during-pan']) {
      assert.ok(ids.includes(id), id);
    }
    const { BUDGETS } = await budgets();
    assert.equal(BUDGETS['buffers-per-edit'].kind, 'gate');
    assert.equal(BUDGETS['buffers-per-edit'].rule, 'value <= changed');
  });

  test('AC-2: redrawInput gives each row its time and details, rounded to 0.1 ms', async () => {
    const { redrawInput, REDRAW_STEP_IN } = await editor();
    const p = redrawInput('plan-redraw-ms', RUN, 'desktop');
    assert.equal(p.value, 18);
    assert.equal(p.details.object, RUN.item.id);
    assert.equal(p.details.moveIn, REDRAW_STEP_IN);
    assert.equal(p.details.uploads, 2);
    const e = redrawInput('elevation-redraw-ms', RUN, 'desktop');
    assert.equal(e.value, 21.3);
    assert.equal(e.details.wall, 'w');
    const t = redrawInput('3d-rebuild-ms', RUN, 'desktop');
    assert.equal(t.value, 96.6);
    assert.equal(t.details.built, 1);
  });

  test('AC-3: the 3D edit of one object passes buffers-per-edit only when it builds no more meshes than it changed', async () => {
    const { redrawInput } = await editor();
    const { evaluate } = await check();
    const { BUDGETS } = await budgets();
    const row = (run) => ({
      id: 'buffers-rebuilt-per-edit:house',
      budgetId: 'buffers-per-edit',
      owner: 'EZD-3156',
      ...redrawInput('buffers-rebuilt-per-edit:house', run, 'desktop'),
    });
    const good = row(RUN);
    assert.equal(good.value, 1);
    assert.equal(good.details.changed, 1);
    const more = row({ ...RUN, threeD: { ...RUN.threeD, built: 40 } });
    const out = evaluate([good, more], BUDGETS);
    assert.deepEqual(
      out.rows.map((r) => r.status),
      ['pass', 'fail'],
    );
  });

  test('redrawInput names the step that failed, and a run that never started', async () => {
    const { redrawInput } = await editor();
    const failed = redrawInput('3d-rebuild-ms', { errors: { '3d': 'not_redrawn' }, item: RUN.item }, 'desktop');
    assert.equal(failed.error, 'step_failed');
    assert.equal(failed.details.step, '3d');
    assert.equal(failed.details.message, 'not_redrawn');
    assert.equal(redrawInput('plan-redraw-ms', { unexpected: true }, 'desktop').error, 'unexpected_error');
    assert.equal(redrawInput('plan-redraw-ms', { error: 'no_house_project' }, 'desktop').error, 'no_house_project');
    assert.throws(() => redrawInput('tool-pick-ms', RUN, 'desktop'), /no redraw value/);
  });
});
