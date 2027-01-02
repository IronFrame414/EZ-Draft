// EZD-017 T1, T2 (vault/plans/EZD-017.md section 4; T-a). Runs the perf CLI against the harness server on
// 127.0.0.1:3000. Playwright project `perf`. No import.meta or __dirname (lesson L-017); no page or browser
// fixture is requested. Budgets: table B (editor 500,000; sign-in pages 200,000; commits 0; long tasks 0);
// 180 pointer moves = 2 x 90 (P2); pending rows from table R.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { cleanup, closeHarness, expect, test } from '../test-harness/e2e/test';
import { fieldPerfSession } from './perf-field-session';
import { seedHouseProject } from './perf-house-project';

type Row = {
  id: string;
  status: string;
  value: number | null;
  budget: number | string | null;
  owner: string;
  withinBudget?: boolean | null;
  details: Record<string, unknown>;
};
type Results = {
  schema: number;
  pass: boolean;
  profile: string;
  viewport: { width: number; height: number };
  machine: unknown;
  browser: unknown;
  measurements: Row[];
};

// Copied from app/test-harness/mail-catcher.ts lines 18-28 (T-a).
function findRepoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) throw new Error('no pnpm-workspace.yaml above ' + process.cwd());
    dir = up;
  }
}

function runPerf(args: string[]): { status: number | null; stdout: string; out: string } {
  const root = findRepoRoot();
  const out = mkdtempSync(os.tmpdir() + '/ezd-perf-');
  const r = spawnSync(
    process.execPath,
    [
      path.join(root, 'scripts', 'perf', 'run.mjs'),
      '--base-url',
      String(test.info().project.use.baseURL),
      ...args,
      '--out',
      out,
    ],
    // EZD-2000: the whole check now measures every real page too (about 30 more page loads), so it may take longer.
    // EZD-1701: and the editor rows open the benchmark project at two profiles.
    { cwd: root, encoding: 'utf8', timeout: 720000 },
  );
  return { status: r.status, stdout: (r.stdout ?? '') + (r.stderr ?? ''), out };
}

const latestOf = (out: string): Results =>
  JSON.parse(readFileSync(path.join(out, 'latest.json'), 'utf8')) as Results;

function rowOf(res: Results, id: string): Row {
  const row = res.measurements.find((m) => m.id === id);
  expect(row, id).toBeDefined();
  return row as Row;
}

// EZD-1701 (AC-EZD-1701-1): the editor rows on the benchmark project. The counts are gate rows at the desktop and
// iPad profiles; the times are trend rows, recorded with their budgets (scripts/perf/budgets.mjs, from 11 Budgets).
const EDITOR_GATES = [
  'draw-calls-per-frame',
  'draw-calls-per-frame:ipad',
  'buffers-rebuilt-per-edit',
  'buffers-rebuilt-per-edit:ipad',
  'rows-written-per-save',
  'rows-written-per-save:ipad',
];
const EDITOR_TRENDS: Array<[string, number]> = [
  ['project-open-ms', 1000],
  ['project-open-cold-ms', 2500],
  ['tab-switch-ms', 150],
  ['tab-first-3d-ms', 1000],
  ['autosave-ms', 300],
  ['tool-pick-ms', 50],
  ['projects-first-cards-ms', 1000],
];
// EZD-3157 (AC-EZD-3157-1, -2): the 2.5D build spec's timed targets on the one-floor house (40 walls, 300 items):
// "Full sheet set regenerated: Under 2 s", "PDF export of the full set: Under 10 s", "Takeoff and code check update:
// Under 100 ms" (takeoff only, decision "Code checks (reversal 7)").
const HOUSE_TRENDS: Array<[string, number]> = [
  ['sheets-regenerate-ms', 2000],
  ['pdf-export-full-set-ms', 10000],
  ['takeoff-update-ms', 100],
];
// EZD-3156 (AC-EZD-3156-1, -2): the same table's "Plan or elevation redraw after an edit: Under 50 ms" and "3D rebuild
// after an edit: Under 200 ms", on the same house after one hosted item moves.
const REDRAW_TRENDS: Array<[string, number]> = [
  ['plan-redraw-ms', 50],
  ['elevation-redraw-ms', 50],
  ['3d-rebuild-ms', 200],
];

test.describe('EZD-017 performance check', () => {
  test.afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  // EZD-1998 (AC-EZD-1998-1): the whole check now includes the real field pages of a seeded project, so T1 seeds one
  // and signs in (the browser fixture is used for that only; the CLI opens its own browser).
  test('EZD-017 done when: the check passes on the empty shell (T1)', async ({ browser }) => {
    // EZD-1701: the benchmark project (3,000 objects, the 150,000-entity reference) is seeded and opened twice more.
    test.setTimeout(900000);
    const field = await fieldPerfSession(browser, String(test.info().project.use.baseURL), {
      benchmark: true,
    });
    // EZD-3157: and the one-floor house of EZD-3002 for the sheet set, PDF export and takeoff rows.
    const office = field.args[field.args.indexOf('--office-storage-state') + 1]!;
    const house = await seedHouseProject(browser, String(test.info().project.use.baseURL), field.projectId, office);
    const r = runPerf([...field.args, ...house.args]);
    // EZD-2153: a failing row is named first, with its value and budget. Every red T1 on a lane gate from 2026-12-05
    // to 12-12 was a download-size or page-contents row past its budget (vault/build/assumptions/EZD-2153.md), never
    // a time: the times are trend rows and cannot fail the check.
    // AC-EZD-2153-2 (T1 passes 5 runs in a row while another lane's gate runs, same budgets): this test is the one
    // run, with `--repeat-each 5 --retries 0`; the budgets asserted below are unchanged.
    // AC-EZD-2153-4 (the gate passes): the gate's e2e stage runs this test.
    expect(r.stdout.split('\n').filter((l) => /^PERF (OVER BUDGET|ROW ERROR): /.test(l))).toEqual([]);
    // (a)
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain('PERF PASS');

    // (b)
    const res = latestOf(r.out);
    expect(res.schema).toBe(1);
    expect(res.pass).toBe(true);
    expect(res.profile).toBe('desktop');
    expect(res.viewport).toEqual({ width: 1600, height: 1000 });
    expect(typeof res.machine).toBe('object');
    expect(res.machine).not.toBeNull();
    expect(typeof res.browser).toBe('object');
    expect(res.browser).not.toBeNull();

    // (c)
    const commits = rowOf(res, 'react-commits-during-pan');
    expect(commits.status).toBe('pass');
    expect(commits.value).toBe(0);
    expect(commits.budget).toBe(0);
    expect(commits.details.reactDetected).toBe(true);
    expect(commits.details.renderers as number).toBeGreaterThanOrEqual(1);
    expect(commits.details.pointerMoves).toBe(180);

    // (d)
    const editor = rowOf(res, 'js-size:editor');
    // EZD-207c: the editor entry measures the benchmark plan page (no database).
    expect(editor.details.url).toBe('/dev/benchmark-plan');
    expect(editor.status).toBe('pass');
    expect(editor.value as number).toBeGreaterThan(0);
    expect(editor.value as number).toBeLessThanOrEqual(500000);
    const files = editor.details.files as { url: string }[];
    expect(files.length).toBeGreaterThan(0);
    for (const f of files) expect(f.url.startsWith('/_next/static/'), f.url).toBe(true);

    // (e)
    for (const [id, url] of [
      ['js-size:sign-in', '/sign-in'],
      ['js-size:auth-confirm', '/auth/confirm'],
    ]) {
      const row = rowOf(res, id);
      expect(row.details.url, id).toBe(url);
      expect(row.status, id).toBe('pass');
      expect(row.value as number).toBeGreaterThan(0);
      expect(row.value as number).toBeLessThanOrEqual(200000);
    }

    // EZD-1998 (AC-EZD-1998-1, AC-EZD-1998-2): the field pack and field measure rows measure the seeded project's
    // real pages, signed in, each within the 200 KB download.field-pack budget (11 Budgets Download size; KB = 1,000).
    for (const [id, page] of [
      ['js-size:field-pack', 'field'],
      ['js-size:field-measure', 'field-measure'],
      ['entry-contents:field-pack', 'field'],
      ['entry-contents:field-measure', 'field-measure'],
    ]) {
      const row = rowOf(res, id);
      expect(row.details.url, id).toBe(`/projects/${field.projectId}/${page}`);
      expect(row.status, id).toBe('pass');
    }
    for (const id of ['js-size:field-pack', 'js-size:field-measure']) {
      const row = rowOf(res, id);
      expect(row.budget, id).toBe(200000);
      expect(row.value as number, id).toBeGreaterThan(0);
      expect(row.value as number, id).toBeLessThanOrEqual(200000);
    }
    // AC-EZD-1998-2: field measure checks the saved copy by hand; zod is not in its first load.
    const measureModules = Object.keys(
      (rowOf(res, 'entry-contents:field-measure').details.modules ?? {}) as Record<string, number>,
    );
    expect(measureModules).toContain('app:field-measure/FieldMeasureScreen.tsx');
    expect(measureModules.filter((k) => k === 'pkg:zod' || k.startsWith('pkg:zod/'))).toEqual([]);

    // (f)
    const ltPan = rowOf(res, 'long-tasks-during-pan');
    expect(ltPan.status).toBe('pass');
    expect(ltPan.value).toBe(0);
    expect(ltPan.budget).toBe(0);
    const ltLoad = rowOf(res, 'long-tasks-during-load');
    expect(ltLoad.status).toBe('trend');
    expect(typeof ltLoad.value).toBe('number');
    expect(ltLoad.value as number).toBeGreaterThanOrEqual(0);

    // (g)
    const frames = rowOf(res, 'frame-times-during-pan');
    expect(frames.status).toBe('trend');
    const stats = frames.details.stats as { count: number };
    expect(stats.count).toBeGreaterThanOrEqual(1);
    expect(typeof frames.withinBudget).toBe('boolean');

    // (h) EZD-1701 (AC-EZD-1701-1): no row is left pending; every gate row passes on the benchmark project at both
    // profiles, against the allowance its rule names; every trend row is recorded with its budget.
    expect(res.measurements.filter((m) => m.status === 'pending').map((m) => m.id)).toEqual([]);
    for (const id of EDITOR_GATES) {
      const row = rowOf(res, id);
      expect(row.status, `${id} ${JSON.stringify(row.details)}`).toBe('pass');
      expect(row.details.url, id).toBe(`/projects/${field.benchmarkId}`);
      expect(row.details.profile, id).toBe(id.endsWith(':ipad') ? 'ipad-1x' : 'desktop');
    }
    // 11 rule 6 and AC-EZD-1001a-1: one wall moved rebuilds that wall's 3D meshes only. The move also places its
    // floor's auto dimensions (EZD-216), so the edit changes more than one object; its saves write no more rows.
    const buffers = rowOf(res, 'buffers-rebuilt-per-edit');
    expect(buffers.budget).toBe('value <= changed');
    expect(buffers.value).toBe(1);
    expect(buffers.details.changed as number).toBeGreaterThanOrEqual(1);
    const rows = rowOf(res, 'rows-written-per-save');
    expect(rows.budget).toBe('value <= changed');
    expect(rows.value as number).toBeGreaterThanOrEqual(1);
    expect(rows.details.saveStatus).toBe(200);
    const draw = rowOf(res, 'draw-calls-per-frame');
    expect(draw.budget).toBe('value <= allowed');
    expect(draw.value as number).toBeGreaterThan(0);
    // The 150,000-entity reference is drawn: its layers are in the allowance.
    expect(draw.details.referenceLayers as number).toBeGreaterThan(0);
    for (const [id, budget] of EDITOR_TRENDS) {
      const row = rowOf(res, id);
      expect(row.status, `${id} ${JSON.stringify(row.details)}`).toBe('trend');
      expect(row.budget, id).toBe(budget);
      expect(typeof row.value, id).toBe('number');
      expect(typeof row.withinBudget, id).toBe('boolean');
      // The trend rows over budget are listed for the ticket report (AC-EZD-1701-1).
      const line = `PERF TREND OVER BUDGET: ${id} `;
      expect(r.stdout.includes(line), id).toBe(row.withinBudget === false);
    }

    // EZD-3157 (AC-EZD-3157-2): each house row is a trend row with its measured time and budget, on the house, and the
    // CLI's output (the gate's perf step) lists it.
    for (const [id, budget] of HOUSE_TRENDS) {
      const row = rowOf(res, id);
      expect(row.status, `${id} ${JSON.stringify(row.details)}`).toBe('trend');
      expect(row.budget, id).toBe(budget);
      expect(typeof row.value, id).toBe('number');
      expect(row.value as number, id).toBeGreaterThan(0);
      expect(row.details.url, id).toBe(`/projects/${house.houseId}`);
      expect(row.details.profile, id).toBe('desktop');
      expect(r.stdout.split('\n').some((l) => l.startsWith(`${id}  trend  ${row.value}  ${budget}`)), id).toBe(true);
    }
    // EZD-3156 (AC-EZD-3156-2): each redraw row is a trend row with its measured time and budget, on the house, from
    // the move of one hosted item, and the CLI's output (the gate's perf step) lists it.
    for (const [id, budget] of REDRAW_TRENDS) {
      const row = rowOf(res, id);
      expect(row.status, `${id} ${JSON.stringify(row.details)}`).toBe('trend');
      expect(row.budget, id).toBe(budget);
      expect(typeof row.value, id).toBe('number');
      expect(row.value as number, id).toBeGreaterThan(0);
      expect(row.details.url, id).toBe(`/projects/${house.houseId}`);
      expect(row.details.profile, id).toBe('desktop');
      expect(typeof row.details.object, id).toBe('string');
      expect(r.stdout.split('\n').some((l) => l.startsWith(`${id}  trend  ${row.value}  ${budget}`)), id).toBe(true);
    }
    // AC-EZD-3156-3: the edit of one object rebuilds through the per-object path on the 40-wall model: its 3D meshes
    // built are no more than the objects it changed (a gate row, passing).
    const houseBuffers = rowOf(res, 'buffers-rebuilt-per-edit:house');
    expect(houseBuffers.status, JSON.stringify(houseBuffers.details)).toBe('pass');
    expect(houseBuffers.details.url).toBe(`/projects/${house.houseId}`);
    expect(houseBuffers.value as number).toBeGreaterThan(0);
    // AC-EZD-3156-3: and a pan of the house's plan makes no React commit (11 rule 4).
    const houseCommits = rowOf(res, 'react-commits-pan:house');
    expect(houseCommits.status, JSON.stringify(houseCommits.details)).toBe('pass');
    expect(houseCommits.value).toBe(0);
    expect(houseCommits.details.pointerMoves).toBe(180);
    // Every sheet of the set was opened and drawn.
    const sheets = rowOf(res, 'sheets-regenerate-ms');
    const sheetList = sheets.details.sheets as string[];
    expect(sheetList.length).toBeGreaterThan(1);
    expect(Object.keys(sheets.details.drawn as Record<string, string>)).toEqual(sheetList);
    // AC-EZD-3157-3: the real export job (kind export) wrote the full set as one file with one page per sheet, every
    // page drawing vector text with an embedded font. The job ran on the local stack (no live service).
    const pdf = rowOf(res, 'pdf-export-full-set-ms');
    expect(pdf.details.kind).toBe('export');
    expect(pdf.details.files).toBe(1);
    expect(pdf.details.sheets).toEqual(sheetList);
    expect(pdf.details.pages).toBe(sheetList.length);
    expect(pdf.details.textPages).toBe(sheetList.length);
    expect(pdf.details.fonts as number).toBeGreaterThan(0);
    // The takeoff time ends when the edit's numbers are on screen: some lines changed.
    const takeoff = rowOf(res, 'takeoff-update-ms');
    expect(takeoff.details.changed as number).toBeGreaterThan(0);

    // (i)
    const history = readFileSync(path.join(r.out, 'history.jsonl'), 'utf8')
      .split('\n')
      .filter((l) => l.trim() !== '');
    expect(history).toHaveLength(1);
  });

  test('EZD-017 done when: an extra React commit during a pan fails the check (T2)', async () => {
    test.setTimeout(180000);
    // (a)
    const a = runPerf([
      '--pan-url',
      '/dev/perf-probe?inject=pan-commit',
      '--only',
      'react-commits-during-pan',
    ]);
    expect(a.status, a.stdout).toBe(1);
    expect(a.stdout).toContain('PERF FAIL');
    expect(a.stdout).toContain('react-commits-during-pan');
    const resA = latestOf(a.out);
    expect(resA.pass).toBe(false);
    const rowA = rowOf(resA, 'react-commits-during-pan');
    expect(rowA.status).toBe('fail');
    expect(rowA.value as number).toBeGreaterThanOrEqual(1);
    expect(rowA.value as number).toBeLessThanOrEqual(180);
    expect(rowA.budget).toBe(0);

    // (b)
    const b = runPerf(['--pan-url', '/dev/perf-probe', '--only', 'react-commits-during-pan']);
    expect(b.status, b.stdout).toBe(0);
    expect(rowOf(latestOf(b.out), 'react-commits-during-pan').value).toBe(0);
  });
});
