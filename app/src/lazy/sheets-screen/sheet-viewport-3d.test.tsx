// EZD-3095 (spec additions 2026-12-19-model-2-5d-build-spec.md "Export": "A 3D line drawing can be placed on a sheet as
// true vector lines with hidden lines removed"; spec "Storage": sheets are never stored; AC-EZD-3095-2, -3, -4): the
// Sheets screen places a saved 3D view's line drawing on a sheet as one viewport, draws its segments as SVG lines inside
// that viewport's column, works them out again when the model changes, and stores only the viewport and its view id.
//
// Expected values: the viewport's column is the sheet renderer's (lib/sheets/viewport.ts viewportAreas: a sheet's
// viewports share its drawing area in equal columns, left to right); the cabinet is a 24" x 24" x 34 1/2" base box,
// seen from the front as its 24" x 34 1/2" rectangle (hidden-line.test.ts, AC-EZD-3094-1).
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  parseStoredObject,
  type CabinetBoxData,
  type CabinetRunData,
} from '@ezdraft/geometry';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ReactElement } from 'react';
import { describe, expect, it } from 'vitest';
import { createModelStore } from '../../editor/model/model-store';
import type { ObjectValue } from '../../lib/outbox/model-api';
import { MessagesProvider } from '../../lib/messages';
import { defaultSheetSet, sheetDrawingArea, type SheetSetSummary } from '../../lib/sheets/sheet-set';
import { changeViewports, viewportAreas } from '../../lib/sheets/viewport';
import { catalogFor } from '../../server/messages/catalog';
import type { SheetRenderer } from '../sheets';
import type { SheetSegment } from '../edge-projection';
import { HIDDEN_LINE_JOB, runHiddenLine, type HiddenLineJobInput } from '../../workers/hidden-line-job';
import { SheetsCanvas } from './SheetsCanvas';
import { ViewportTool } from './ViewportTool';
import { createSheetsScreen } from './sheets-screen-store';
import { fitSegments, HIDDEN_LINE_JOB_KIND, readSavedViews } from './sheet-viewport-3d';
import { schedulePlan, scheduleRowsOf } from '../../lib/sheets/cabinet-schedule-table';

const PROJECT = '00000000-0000-4000-8000-000000000001';
const FLOOR = '30950000-0000-4000-8000-000000000001';
const VIEW = '30950000-0000-4000-8000-0000000000a1';
const OTHER_VIEW = '30950000-0000-4000-8000-0000000000a2';
const TOL = 1e-6;

const summary = (): SheetSetSummary => ({
  id: null,
  kind: 'permit',
  size: '24x36',
  keyPlacement: 'every_sheet',
  lastIssuedVersionId: null,
  sheets: defaultSheetSet([]),
});
const value = (type: string, data: unknown): ObjectValue => ({
  type,
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: data as Record<string, unknown>,
});
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
};
// The 3D drawing lands after the renderer module's first load and the job, which can take many ticks in a busy run:
// wait for what the test needs (up to 10 s), then let the assertions say what is wrong.
const until = async (ok: () => boolean) => {
  const end = Date.now() + 10_000;
  while (!ok() && Date.now() < end) await new Promise((r) => setTimeout(r, 10));
};
const drawn3d = (screen: { get(): { views3d: { items: unknown[] } | null } }) => () =>
  (screen.get().views3d?.items.length ?? 0) > 0;
// The front camera of hidden-line.test.ts: from the south looking north, up up.
const FRONT = { position: [12, -500, 17], target: [12, 0, 17], up: [0, 0, 1] };
const savedView = (id: string, name: string) => ({
  id,
  name,
  mode: 'orbit',
  ...FRONT,
  fov: 50,
  halfHeight: null,
  eyeHeight: null,
  thumbUrl: null,
});

let n = 0;
const newId = () => `aaaaaaaa-aaaa-4aaa-8aaa-${String(++n).padStart(12, '0')}`;

function setup(o: { run: (input: HiddenLineJobInput) => Promise<SheetSegment[]>; objects?: [string, ObjectValue][] }) {
  const store = createModelStore({
    objects: new Map([[FLOOR, value('floor', { name: 'Floor 1', order: 1 })], ...(o.objects ?? [])]),
  });
  const renderer: SheetRenderer = { render: async () => ({ markup: '', shown: [] }), dispose: () => {} };
  const views = { list: [savedView(VIEW, 'Kitchen from the south'), savedView(OTHER_VIEW, 'Island')] };
  const asked: string[] = [];
  const fetchFn = async (url: string) => {
    asked.push(url);
    if (url.endsWith('/camera-views')) return new Response(JSON.stringify({ views: views.list }), { status: 200 });
    return new Response(JSON.stringify({ sets: [summary()] }), { status: 200 });
  };
  const screen = createSheetsScreen(PROJECT, fetchFn, {
    loadRenderer: async () => renderer,
    newId,
    runHiddenLine: o.run,
  });
  return { store, screen, views, asked };
}

const office = (node: ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

// The <line> elements of each 3D drawing group in the canvas markup, by viewport index.
function drawnLines(html: string): Map<number, { x1: number; y1: number; x2: number; y2: number }[]> {
  const out = new Map<number, { x1: number; y1: number; x2: number; y2: number }[]>();
  for (const g of html.matchAll(/<g data-testid="sheet-3d-drawing"[^>]*data-viewport-index="(\d+)"[^>]*>(.*?)<\/g>/g)) {
    const lines = [...g[2]!.matchAll(/<line x1="([^"]+)" y1="([^"]+)" x2="([^"]+)" y2="([^"]+)"><\/line>/g)].map((m) => ({
      x1: Number(m[1]),
      y1: Number(m[2]),
      x2: Number(m[3]),
      y2: Number(m[4]),
    }));
    out.set(Number(g[1]), lines);
  }
  return out;
}

// A 100" x 50" rectangle in drawing inches (y up).
const RECT: SheetSegment[] = [
  { a: { x: 0, y: 0 }, b: { x: 100, y: 0 } },
  { a: { x: 100, y: 0 }, b: { x: 100, y: 50 } },
  { a: { x: 0, y: 50 }, b: { x: 100, y: 50 } },
  { a: { x: 0, y: 0 }, b: { x: 0, y: 50 } },
];

describe('EZD-3095 a 3D line drawing on a sheet', () => {
  it('AC-EZD-3095-2 placing a saved view on A2.0 adds one viewport as one undo step', async () => {
    const { store, screen } = setup({ run: async () => RECT });
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    screen.open('A2.0');
    await flush();
    expect(screen.get().viewports.map((v) => v.kind)).toEqual(['plan']);
    screen.startPlace3d();
    await flush();
    expect(screen.get().savedViews.status).toBe('ready');
    expect(screen.place3d(VIEW)).toBe(true);
    await flush();
    expect(screen.get().place3d).toBe(false);
    expect(screen.get().viewports.map((v) => [v.kind, v.savedView])).toEqual([
      ['plan', undefined],
      ['3d', VIEW],
    ]);
    // One sheet_set object holds it, and one undo takes it off again.
    const sets = [...store.getState().objects].filter(([, v]) => v.type === 'sheet_set');
    expect(sets).toHaveLength(1);
    store.undo();
    await flush();
    expect(screen.get().viewports.map((v) => v.kind)).toEqual(['plan']);
    expect([...store.getState().objects].filter(([, v]) => v.type === 'sheet_set')).toHaveLength(0);
  });

  it('AC-EZD-3095-2 the preview draws the segments as SVG lines inside the viewport’s column, none outside it', async () => {
    const { store, screen } = setup({ run: async () => RECT });
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    screen.open('A2.0');
    screen.startPlace3d();
    await flush();
    screen.place3d(VIEW);
    await until(drawn3d(screen));
    const html = office(<SheetsCanvas screen={screen} />);
    const groups = drawnLines(html);
    // Only the 3D viewport (second of two) draws lines, one per segment.
    expect([...groups.keys()]).toEqual([1]);
    const lines = groups.get(1)!;
    expect(lines).toHaveLength(RECT.length);
    // Its column: the right half of the 24x36 sheet's drawing area.
    const area = viewportAreas(sheetDrawingArea('24x36'), 2)[1]!;
    expect(screen.get().views3d!.items[0]!.lines).toEqual(fitSegments(RECT, area));
    const left = viewportAreas(sheetDrawingArea('24x36'), 2)[0]!;
    for (const l of lines)
      for (const [x, y] of [
        [l.x1, l.y1],
        [l.x2, l.y2],
      ] as const) {
        expect(x).toBeGreaterThanOrEqual(area.x - TOL);
        expect(x).toBeLessThanOrEqual(area.x + area.width + TOL);
        expect(y).toBeGreaterThanOrEqual(area.y - TOL);
        expect(y).toBeLessThanOrEqual(area.y + area.height + TOL);
        expect(x).toBeGreaterThan(left.x + left.width - TOL);
      }
    // Fitted alike in x and y: the 100" x 50" rectangle keeps its 2 : 1 shape, centred in the column.
    const xs = lines.flatMap((l) => [l.x1, l.x2]);
    const ys = lines.flatMap((l) => [l.y1, l.y2]);
    const w = Math.max(...xs) - Math.min(...xs);
    const h = Math.max(...ys) - Math.min(...ys);
    expect(w / h).toBeCloseTo(2, 6);
    expect((Math.max(...xs) + Math.min(...xs)) / 2).toBeCloseTo(area.x + area.width / 2, 6);
    expect((Math.max(...ys) + Math.min(...ys)) / 2).toBeCloseTo(area.y + area.height / 2, 6);
    // In the dark pen.
    expect(html).toMatch(/<g data-testid="sheet-3d-drawing"[^>]*stroke="#000000"/);
  });

  it('AC-EZD-3095-3 after a cabinet is added in Plan the drawing is worked out again with its edges; the set stores no linework', async () => {
    const wall = createWallData({
      start: { x: -24, y: 48 },
      end: { x: 48, y: 48 },
      level: FLOOR,
      thicknessSide: 'left',
      status: 'existing',
      height: 96,
    });
    if (!wall.ok) throw new Error(wall.reason);
    const calls: { input: HiddenLineJobInput; segments: SheetSegment[] }[] = [];
    const { store, screen } = setup({
      objects: [['30950000-0000-4000-8000-000000000004', value('wall', wall.data)]],
      run: async (input) => {
        const segments = await runHiddenLine(input);
        calls.push({ input, segments });
        return segments;
      },
    });
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    screen.open('A2.0');
    screen.startPlace3d();
    await flush();
    screen.place3d(VIEW);
    await until(() => calls.length > 0 && drawn3d(screen)());
    expect(calls).toHaveLength(1);
    expect(calls[0]!.input.camera).toEqual({ position: FRONT.position, target: FRONT.target, up: FRONT.up });
    // Before: only the wall's 72" x 96" face; nothing at the cabinet's top (34 1/2").
    expect(calls[0]!.segments.some((s) => Math.abs(s.a.y - 34.5) < 1e-3 && Math.abs(s.b.y - 34.5) < 1e-3)).toBe(false);
    const before = screen.get().views3d?.items[0]?.lines.length ?? 0;

    const box: CabinetBoxData = {
      status: 'new',
      level: FLOOR,
      attributes: {
        code: 'B24',
        boxType: 'base',
        width: 24,
        depth: 24,
        height: 34.5,
        faceLayout: 'drawer_door_1',
        hingeSide: 'left',
        finishedEnds: 'none',
        catalogItemId: null,
        finish: null,
      },
    };
    const BOX = '30950000-0000-4000-8000-000000000002';
    const run: CabinetRunData = {
      geometry: { hostWallId: null, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
      level: FLOOR,
      attributes: { name: 'Island', base: [BOX], upper: [] },
    };
    // Added on the Plan tab: Sheets is hidden meanwhile and draws nothing until shown again.
    screen.setShown(false);
    store.applyEdit([
      { id: BOX, value: value('cabinet_box', box) },
      { id: '30950000-0000-4000-8000-000000000003', value: value('cabinet_run', run) },
    ]);
    await flush();
    expect(calls).toHaveLength(1);
    screen.setShown(true);
    await until(() => calls.length >= 2 && screen.get().views3d?.items[0]?.lines.length !== before);
    expect(calls).toHaveLength(2);
    const segs = calls[1]!.segments;
    const covered = (side: 'x' | 'y', at: number, lo: number, hi: number) => {
      const other = side === 'x' ? 'y' : 'x';
      const spans = segs
        .filter((s) => Math.abs(s.a[side] - at) <= 1e-3 && Math.abs(s.b[side] - at) <= 1e-3)
        .map((s) => [Math.max(lo, Math.min(s.a[other], s.b[other])), Math.min(hi, Math.max(s.a[other], s.b[other]))])
        .filter(([a, b]) => b! > a!)
        .sort((p, q) => p[0]! - q[0]!);
      let total = 0;
      let end = lo;
      for (const [a, b] of spans) {
        if (b! > Math.max(a!, end)) total += b! - Math.max(a!, end);
        end = Math.max(end, b!);
      }
      return total;
    };
    // The cabinet's 24" x 34 1/2" front: both sides and its top drawn whole.
    expect(covered('x', 0, 0, 34.5)).toBeCloseTo(34.5, 3);
    expect(covered('x', 24, 0, 34.5)).toBeCloseTo(34.5, 3);
    expect(covered('y', 34.5, 0, 24)).toBeCloseTo(24, 3);
    // The screen shows the new segments, fitted to the column.
    const items = screen.get().views3d!.items;
    expect(items[0]!.lines).toEqual(fitSegments(segs, viewportAreas(sheetDrawingArea('24x36'), 2)[1]!));
    expect(items[0]!.lines.length).toBeGreaterThan(before);

    // The saved sheet set holds the viewport and its view id only.
    const [id, stored] = [...store.getState().objects].find(([, v]) => v.type === 'sheet_set')!;
    const parsed = parseStoredObject({ id, type: stored.type, schema_version: stored.schemaVersion, data: stored.data });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok || parsed.object.type !== 'sheet_set') return;
    const vp3d = parsed.object.data.viewports!.find((v) => v.kind === '3d')!;
    expect(Object.keys(vp3d).sort()).toEqual(['id', 'kind', 'level', 'savedView', 'scale', 'sheet', 'view']);
    expect(vp3d).toMatchObject({ sheet: 'A2.0', kind: '3d', savedView: VIEW, scale: 'nts' });
    const json = JSON.stringify(stored.data);
    for (const word of ['segment', 'lines', 'x1', '"a":', '"b":']) expect(json).not.toContain(word);
  }, 60000);

  it('on A4.0 the 3D drawing stands in its column above the cabinet schedule, as the plan viewports do', async () => {
    const BOX = '30950000-0000-4000-8000-000000000012';
    const box: CabinetBoxData = {
      status: 'new',
      level: FLOOR,
      attributes: {
        code: 'B24',
        boxType: 'base',
        width: 24,
        depth: 24,
        height: 34.5,
        faceLayout: 'drawer_door_1',
        hingeSide: 'left',
        finishedEnds: 'none',
        catalogItemId: null,
        finish: null,
      },
    };
    const run: CabinetRunData = {
      geometry: { hostWallId: null, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
      level: FLOOR,
      attributes: { name: 'Island', base: [BOX], upper: [] },
    };
    const { store, screen } = setup({
      run: async () => RECT,
      objects: [
        [BOX, value('cabinet_box', box)],
        ['30950000-0000-4000-8000-000000000013', value('cabinet_run', run)],
      ],
    });
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    screen.open('A4.0');
    screen.startPlace3d();
    await flush();
    expect(screen.place3d(VIEW)).toBe(true);
    await until(drawn3d(screen));
    // A4.0's elevation viewport, then the 3D drawing: the right half of the area above the one-row schedule.
    expect(screen.get().viewports.map((v) => v.kind)).toEqual(['elevation', '3d']);
    const stored = [...store.getState().objects].map(([id, v]) => ({ id, type: v.type, schema_version: v.schemaVersion, data: v.data }));
    const rows = scheduleRowsOf(stored).length;
    expect(rows).toBe(1);
    const above = schedulePlan('24x36', rows).elevations;
    expect(above.height).toBeLessThan(sheetDrawingArea('24x36').height);
    const column = viewportAreas(above, 2)[1]!;
    const lines = screen.get().views3d!.items[0]!.lines;
    expect(lines).toEqual(fitSegments(RECT, column));
    for (const l of lines) for (const y of [l.y1, l.y2]) expect(y).toBeLessThanOrEqual(above.y + above.height + TOL);
  });

  it('AC-EZD-3095-4 Add 3D line drawing is a labeled button; its form is a labeled picker with Place and Cancel', async () => {
    const { store, screen } = setup({ run: async () => RECT });
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    screen.open('A2.0');
    await flush();
    const closed = office(<ViewportTool screen={screen} canEdit />);
    // A native button with its name as its text: reached with Tab, pressed with Enter or Space.
    expect(closed).toMatch(/<button type="button"[^>]*data-testid="sheet-viewport-add-3d"[^>]*>Add 3D line drawing<\/button>/);
    // Read only: no button.
    expect(office(<ViewportTool screen={screen} canEdit={false} />)).not.toContain('sheet-viewport-add-3d');
    screen.startPlace3d();
    await flush();
    const open = office(<ViewportTool screen={screen} canEdit />);
    expect(open).toMatch(/<form[^>]*data-testid="sheet-place-3d-form"[^>]*aria-label="Add 3D line drawing"/);
    // The picker is labeled and lists the saved views; Place submits the form (Enter), Cancel closes it (or Escape).
    expect(open).toMatch(/<label[^>]*><span>Saved view<\/span><select[^>]*data-testid="sheet-place-3d-view"/);
    expect(open).toContain('>Kitchen from the south</option>');
    expect(open).toContain('>Island</option>');
    expect(open).toMatch(/<button type="submit"[^>]*data-testid="sheet-place-3d-ok"[^>]*>Place<\/button>/);
    expect(open).toMatch(/<button type="button"[^>]*data-testid="sheet-place-3d-cancel"[^>]*>Cancel<\/button>/);
    screen.cancelPlace3d();
    expect(office(<ViewportTool screen={screen} canEdit />)).not.toContain('sheet-place-3d-form');
  });

  it('a viewport whose saved view was deleted draws empty and says so in its row', async () => {
    let jobs = 0;
    const { store, screen, views } = setup({
      run: async () => {
        jobs++;
        return RECT;
      },
    });
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    screen.open('A2.0');
    screen.startPlace3d();
    await flush();
    screen.place3d(VIEW);
    await until(drawn3d(screen));
    expect(jobs).toBe(1);
    // Deleted on the 3D tab; Sheets shown again reads the views again.
    views.list = views.list.filter((v) => v.id !== VIEW);
    screen.setShown(false);
    screen.setShown(true);
    await until(() => screen.get().views3d?.items[0]?.missing === true);
    const item = screen.get().views3d!.items[0]!;
    expect(item).toMatchObject({ index: 1, savedView: VIEW, missing: true, lines: [] });
    expect(jobs).toBe(1);
    expect(drawnLines(office(<SheetsCanvas screen={screen} />)).get(1)).toEqual([]);
    const row = office(<ViewportTool screen={screen} canEdit />);
    expect(row).toContain('data-testid="sheet-viewport-1-missing"');
    expect(row).toContain('This saved view was deleted. Pick another or remove the viewport.');
    // Picking another saved view draws again.
    expect(screen.editViewport({ kind: 'update', index: 1, patch: { savedView: OTHER_VIEW } })).toBe(true);
    await until(() => screen.get().views3d?.items[0]?.savedView === OTHER_VIEW);
    expect(screen.get().views3d!.items[0]).toMatchObject({ savedView: OTHER_VIEW, missing: false });
    expect(jobs).toBe(2);
  });

  it('the saved views are read only once a 3D drawing needs them', async () => {
    const { store, screen, asked } = setup({ run: async () => RECT });
    await screen.load();
    screen.setModel(store);
    screen.setShown(true);
    screen.open('A1.0');
    await flush();
    expect(asked.some((u) => u.endsWith('/camera-views'))).toBe(false);
    expect(screen.get().views3d).toBeNull();
  });
});

describe('EZD-3095 3D viewport rules', () => {
  it('the job kind is the hidden-line worker’s', () => {
    expect(HIDDEN_LINE_JOB_KIND).toBe(HIDDEN_LINE_JOB);
  });

  it('a camera-views answer is read for its ids, names and cameras; anything else is no list', () => {
    expect(readSavedViews({ views: [savedView(VIEW, 'A'), { id: 1 }] })).toEqual([
      { id: VIEW, name: 'A', position: FRONT.position, target: FRONT.target, up: FRONT.up },
    ]);
    expect(readSavedViews({ error: 'x' })).toBeNull();
    expect(readSavedViews(null)).toBeNull();
  });

  it('a 3D viewport changed to a plan drops its saved view; it cannot lose it otherwise', () => {
    const vp = { id: VIEW, sheet: 'A2.0', kind: '3d' as const, level: null, view: 'proposed' as const, scale: 'nts' as const, savedView: VIEW };
    const data = { viewports: [vp], viewportSheets: ['A2.0'] };
    const plan = changeViewports(data, 'A2.0', { kind: 'update', index: 0, patch: { kind: 'plan' } }, newId);
    expect(plan?.viewports[0]).toEqual({ id: VIEW, sheet: 'A2.0', kind: 'plan', level: null, view: 'proposed', scale: '1/4' });
    const lost = changeViewports(data, 'A2.0', { kind: 'update', index: 0, patch: { savedView: undefined } }, newId);
    expect(lost).toBeNull();
  });

  it('no segments draw no lines', () => {
    expect(fitSegments([], { x: 0, y: 0, width: 10, height: 10 })).toEqual([]);
  });
});
