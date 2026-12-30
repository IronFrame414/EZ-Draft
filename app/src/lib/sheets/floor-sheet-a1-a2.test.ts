// EZD-3076 (spec additions 2026-12-19-model-2-5d-build-spec.md "Sheets and export" row A1 "Floor plan: walls (existing
// and new), openings, all cabinets, dimensions; all of them dark; new walls hatched"; audit decision 2 "the original
// layout ... will be A-1"; AC-EZD-3076-1 to -4): A-1 Existing layout and A-2 Floor plan on the sample kitchen
// (geometry fixtures/sample-kitchen.ts: five Existing and Demo walls, the south wall's west 90" Demo; an Existing door
// and window; New cabinets and devices), with its auto overall and room dimensions and one New partition added.
// Expected texts are the spec's sizes in the plan's length format (Q-0207, feet and inches to 1/2"): inside 145 1/2" x
// 169 1/2" is 12' 1 1/2" x 14' 1 1/2"; with the 4 1/2" walls laid outside, the overall is 154 1/2" x 178 1/2",
// 12' 10 1/2" x 14' 10 1/2".
import { describe, expect, it } from 'vitest';
import {
  autoDimensionData,
  createWallData,
  hatchSegments,
  sampleKitchenModel,
  CURRENT_SCHEMA_VERSION,
  type DrawingItem,
  type DrawingList,
  type StoredObject,
} from '@ezdraft/geometry';
import { sheetJob, viewportDrawingList } from '../../workers/sheet-job';
import { sheetJobInputs, type SheetRenderRequest } from '../../lazy/sheets/renderer';
import { buildSetPages } from '../../server/jobs/pdf-export/set-pages';
import { defaultViewports, planSheetKind } from './viewport';
import { EXISTING_LAYOUT_SHEET, FLOOR_PLAN_SHEET } from './sheet-set';

const base = sampleKitchenModel();
const LEVEL = base.find((o) => o.type === 'floor')!.id;
const ROOM = base.find((o) => o.type === 'room')!;
const stored = (n: number, type: string, data: unknown): StoredObject => ({
  id: `3076aaaa-0000-4000-8000-${n.toString(16).padStart(12, '0')}`,
  type,
  schema_version: CURRENT_SCHEMA_VERSION,
  data,
});
const partition = createWallData({ start: { x: 0, y: 120 }, end: { x: 36, y: 120 }, level: LEVEL, thicknessSide: 'right', status: 'new' });
if (!partition.ok) throw new Error('partition');
const NEW_WALL = stored(1, 'wall', partition.data);
const room = { ...ROOM, data: ROOM.data } as Parameters<typeof autoDimensionData>[2];
const DIMENSIONS = [
  stored(2, 'dimension', autoDimensionData(LEVEL, 'x', null)),
  stored(3, 'dimension', autoDimensionData(LEVEL, 'y', null)),
  stored(4, 'dimension', autoDimensionData(LEVEL, 'x', room)),
  stored(5, 'dimension', autoDimensionData(LEVEL, 'y', room)),
];
// AC-EZD-3076-3: Existing trade objects, so A-1 (which shows Existing objects) proves the layer row leaves them off: a
// copy of the sample's first wall receptacle and first recessed light, and a sink, each marked Existing.
const sampleDevice = (kind: string) =>
  base.find((o) => o.type === 'device' && (o.data as { attributes: { kind: string } }).attributes.kind === kind)!;
const existingCopy = (n: number, o: StoredObject) =>
  stored(n, o.type, { ...(o.data as Record<string, unknown>), status: 'existing' });
const TRADE_OBJECTS = [
  existingCopy(6, sampleDevice('receptacle_duplex')),
  existingCopy(7, sampleDevice('recessed_light')),
  stored(8, 'fixture', {
    geometry: { center: { x: 72, y: 60 }, axis: { x: 1, y: 0 } },
    status: 'existing',
    level: LEVEL,
    attributes: { kind: 'sink', width: 30, depth: 20 },
  }),
];
const OBJECTS: StoredObject[] = [...base, NEW_WALL, ...DIMENSIONS, ...TRADE_OBJECTS];
const DIM_TEXTS = [`12' 10 1/2"`, `14' 10 1/2"`, `12' 1 1/2"`, `14' 1 1/2"`];

const status = (o: StoredObject) => (o.data as { status?: unknown }).status;
const ofType = (type: string) => OBJECTS.filter((o) => o.type === type);
const lower = (s: string) => s.toLowerCase();
const byId = new Map(OBJECTS.map((o) => [lower(o.id), o]));
const itemsOf = (list: DrawingList, objectId: string) => list.items.filter((i) => lower(i.objectId) === lower(objectId));
const texts = (list: DrawingList) => list.items.flatMap((i) => (i.kind === 'text' ? [i.text] : []));

// Each sheet's own default viewport, as the Sheets screen and the PDF draw it.
function sheetList(sheet: string): DrawingList {
  const [vp] = defaultViewports(sheet);
  return viewportDrawingList(OBJECTS, LEVEL, vp!.view, planSheetKind(sheet));
}
const a1 = sheetList(EXISTING_LAYOUT_SHEET);
const a2 = sheetList(FLOOR_PLAN_SHEET);
const WALLS = base.filter((o) => o.type === 'wall');
const DEMO_WALL = WALLS.find((w) => status(w) === 'demo')!;
const OPENINGS = ofType('opening');
const CABINETS = ofType('cabinet_box');

describe('EZD-3076 sheet kinds', () => {
  it('A-1 and A-2 and their floor copies print through the layer table; other sheets do not', () => {
    expect(planSheetKind('A-1')).toBe('existing_layout');
    expect(planSheetKind('A-1.1')).toBe('existing_layout');
    expect(planSheetKind('A-2')).toBe('floor_plan');
    expect(planSheetKind('A-2.2')).toBe('floor_plan');
    for (const other of ['D-1', 'A-3', 'A-6', 'E-1', 'P-1', 'X-1', undefined]) expect(planSheetKind(other)).toBeNull();
  });
});

describe('AC-EZD-3076-1: A-1 Existing layout', () => {
  it('draws all four walls, the Demo part of the south wall included, as existing walls in the dark pen', () => {
    expect(WALLS).toHaveLength(5);
    for (const w of WALLS) {
      const items = itemsOf(a1, w.id);
      expect(items.length).toBeGreaterThan(0);
      for (const i of items) {
        expect(i.layer).toBe('existing');
        expect(i.pen).toBeUndefined();
      }
      // Drawn as existing: solid, with poché.
      expect(items.some((i) => i.kind === 'fill')).toBe(true);
    }
  });

  it('draws the door and the window in the dark pen', () => {
    expect(OPENINGS).toHaveLength(2);
    for (const o of OPENINGS) {
      const items = itemsOf(a1, o.id);
      expect(items.length).toBeGreaterThan(0);
      for (const i of items) expect(i.pen).toBeUndefined();
    }
  });

  it('draws no item with status New, and its dimensions dark', () => {
    for (const i of a1.items) {
      const o = byId.get(lower(i.objectId));
      if (o !== undefined) expect(status(o)).not.toBe('new');
      expect(i.layer).not.toBe('new');
      expect(i.pen).toBeUndefined();
    }
    expect(itemsOf(a1, NEW_WALL.id)).toEqual([]);
    for (const c of CABINETS) expect(itemsOf(a1, c.id)).toEqual([]);
    expect(texts(a1)).toEqual(expect.arrayContaining(DIM_TEXTS));
  });

  it('a Stored A-1 viewport set to Proposed still draws nothing New', () => {
    const list = viewportDrawingList(OBJECTS, LEVEL, 'proposed', 'existing_layout');
    for (const i of list.items) {
      const o = byId.get(lower(i.objectId));
      if (o !== undefined) expect(status(o)).not.toBe('new');
    }
  });

  // The viewport's view is editable (Viewport tool); A-1 is the existing layout whatever it is set to.
  for (const view of ['demo', 'proposed'] as const) {
    it(`an A-1 viewport set to ${view} still draws the Demo wall as an existing wall, dark, and nothing New`, () => {
      const list = viewportDrawingList(OBJECTS, LEVEL, view, 'existing_layout');
      const demo = itemsOf(list, DEMO_WALL.id);
      expect(demo.some((i) => i.kind === 'fill')).toBe(true);
      for (const i of demo) {
        expect(i.layer).toBe('existing');
        expect(i.pen).toBeUndefined();
      }
      expect(list).toEqual(a1);
    });
  }
});

describe('AC-EZD-3076-2: A-2 Floor plan', () => {
  it('leaves out the demo wall', () => {
    expect(itemsOf(a2, DEMO_WALL.id)).toEqual([]);
    expect(a2.items.some((i) => i.layer === 'demo')).toBe(false);
  });

  it('draws existing walls dark without hatch', () => {
    for (const w of WALLS.filter((x) => x !== DEMO_WALL)) {
      const items = itemsOf(a2, w.id);
      expect(items.some((i) => i.kind === 'fill')).toBe(true);
      expect(items.some((i) => i.kind === 'hatch')).toBe(false);
      for (const i of items) expect(i.pen).toBeUndefined();
    }
  });

  it('draws the New wall dark with the new-wall hatch over its poché', () => {
    const items = itemsOf(a2, NEW_WALL.id);
    const fills = items.filter((i): i is Extract<DrawingItem, { kind: 'fill' }> => i.kind === 'fill');
    const hatches = items.filter((i): i is Extract<DrawingItem, { kind: 'hatch' }> => i.kind === 'hatch');
    expect(fills).toHaveLength(1);
    expect(hatches).toHaveLength(1);
    // The 36" partition at y 120, 4 1/2" thick to its right (y 115 1/2 to 120), hatched at 45 degrees every 3": over its
    // corners (y - x) / sqrt 2 runs from 79.5 / sqrt 2 = 56.2 to 120 / sqrt 2 = 84.9, so the multiples 19 x 3 to 28 x 3
    // cross it: 10 lines, the hatch of the poché outline.
    expect(hatches[0]!.segments).toEqual(hatchSegments(fills[0]!.points, 45, 3));
    expect(hatches[0]!.segments).toHaveLength(10);
    for (const i of items) {
      expect(i.layer).toBe('new');
      expect(i.pen).toBeUndefined();
    }
  });

  it('draws the door and window, every cabinet and the plan dimensions, all dark', () => {
    for (const o of OPENINGS) expect(itemsOf(a2, o.id).length).toBeGreaterThan(0);
    expect(CABINETS.length).toBeGreaterThan(0);
    for (const c of CABINETS) expect(itemsOf(a2, c.id).length).toBeGreaterThan(0);
    // Wall cabinets dashed and tall cabinets with an X, as on the working plan (EZD-3039).
    for (const c of CABINETS) {
      const boxType = (c.data as { attributes: { boxType: string } }).attributes.boxType;
      const lines = itemsOf(a2, c.id).filter((i) => i.kind === 'line');
      if (boxType === 'wall') for (const l of lines) expect(l.dash).toBe(true);
      if (boxType === 'tall') expect(lines).toHaveLength(6);
    }
    expect(texts(a2)).toEqual(expect.arrayContaining(DIM_TEXTS));
    for (const d of DIMENSIONS) expect(itemsOf(a2, d.id).length).toBeGreaterThan(0);
    for (const i of a2.items) expect(i.pen).toBeUndefined();
  });
});

describe('AC-EZD-3076-2: A-2 whatever its viewport view', () => {
  for (const view of ['existing', 'demo'] as const) {
    it(`an A-2 viewport set to ${view} still leaves out the Demo wall and hatches the New wall`, () => {
      const list = viewportDrawingList(OBJECTS, LEVEL, view, 'floor_plan');
      expect(itemsOf(list, DEMO_WALL.id)).toEqual([]);
      expect(itemsOf(list, NEW_WALL.id).some((i) => i.kind === 'hatch')).toBe(true);
      expect(list).toEqual(a2);
    });
  }
});

describe('AC-EZD-3076-3: no trade symbols and no mounting heights', () => {
  const TRADE = new Set(['device', 'fixture', 'valve', 'utility_point', 'plumbing_location']);
  it('the Existing sink does draw on a plan with no sheet, so its absence below is the layer row', () => {
    // Devices are drawn only by the electrical sheet's module (lazy/electrical-sheet), never by the plan list.
    const plain = viewportDrawingList(OBJECTS, LEVEL, 'existing');
    expect(itemsOf(plain, TRADE_OBJECTS[2]!.id).length).toBeGreaterThan(0);
  });

  it('neither sheet draws an electrical, lighting or plumbing symbol, or prints a mounting height', () => {
    expect(ofType('device').length).toBeGreaterThan(0);
    for (const o of TRADE_OBJECTS) {
      expect(itemsOf(a1, o.id)).toEqual([]);
      expect(itemsOf(a2, o.id)).toEqual([]);
    }
    for (const list of [a1, a2]) {
      for (const i of list.items) {
        const o = byId.get(lower(i.objectId));
        if (o !== undefined) expect(TRADE.has(o.type)).toBe(false);
      }
      for (const t of texts(list)) expect(t).not.toMatch(/AFF/);
    }
  });
});

// A stub that answers every read with no rows (no company Defaults, no catalog), as set-pages-rcp-defaults.test.ts.
function stubDb() {
  return {
    from() {
      const q: Record<string, unknown> = {};
      for (const m of ['select', 'is', 'order', 'limit', 'eq', 'in']) q[m] = () => q;
      q.then = (resolve: (v: unknown) => unknown) => resolve({ data: [], error: null });
      return q;
    },
  } as never;
}

describe('AC-EZD-3076-4: the preview and the PDF page come from the same drawing list', () => {
  const request = (sheet: string): SheetRenderRequest => ({
    objects: new Map(OBJECTS.map((o) => [o.id, { type: o.type, schemaVersion: o.schema_version, data: o.data }])) as never,
    size: '24x36',
    viewports: defaultViewports(sheet).map(({ kind, level, view, scale }) => ({ kind, level, view, scale })),
    sheet,
  });

  for (const sheet of [EXISTING_LAYOUT_SHEET, FLOOR_PLAN_SHEET]) {
    it(`${sheet}: the job the Sheets screen sends draws the list the PDF prints`, async () => {
      const [input] = sheetJobInputs(request(sheet));
      expect(input?.sheet).toBe(sheet);
      const set = await buildSetPages(stubDb(), {
        tenantId: '3076aaaa-0000-4000-8000-0000000000f0',
        projectId: '3076aaaa-0000-4000-8000-0000000000f1',
        objects: OBJECTS,
        scopeTrades: [],
        kind: 'permit',
      });
      const page = set.pages.get(sheet)!;
      expect(page.viewports).toHaveLength(1);
      const preview = viewportDrawingList(input!.objects, input!.level, input!.view, planSheetKind(input!.sheet));
      expect(page.viewports[0]!.list).toEqual(preview);
      expect(page.viewports[0]!.list).toEqual(sheet === EXISTING_LAYOUT_SHEET ? a1 : a2);
      // The worker's SVG shows the same objects the list draws.
      const shown = [...new Set(preview.items.map((i) => lower(i.objectId)))].sort();
      expect(sheetJob(input).shown.map(lower).sort()).toEqual(shown);
      if (sheet === FLOOR_PLAN_SHEET) expect(sheetJob(input).markup).toContain(`data-object-id="${NEW_WALL.id}"`);
    });
  }
});
