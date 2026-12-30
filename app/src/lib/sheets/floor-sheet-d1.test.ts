// EZD-3077 (spec additions 2026-12-19-model-2-5d-build-spec.md "Sheets and export" row D1 "Demolition plan: existing
// walls, demo items, openings; printed dark: demo items, dashed and tagged"; EZD-3074 layer table demolition row;
// AC-EZD-3077-1 to -3): D-1 Demolition plan on the sample kitchen (geometry fixtures/sample-kitchen.ts: five walls, the
// south wall's west 90" Demo; an Existing door and window; New cabinets), and on a copy with the door and one cabinet
// marked Demo and a New partition added.
import { describe, expect, it } from 'vitest';
import {
  createWallData,
  sampleKitchenModel,
  sheetDash,
  sheetInk,
  CURRENT_SCHEMA_VERSION,
  DEMO_TAG_TEXT,
  SHEET_GRAY_INK,
  SHEET_HIDDEN_DASH_IN,
  type DrawingItem,
  type DrawingList,
  type StoredObject,
} from '@ezdraft/geometry';
import { sheetJob, viewportDrawingList } from '../../workers/sheet-job';
import { sheetJobInputs, type SheetRenderRequest } from '../../lazy/sheets/renderer';
import { buildSetPages } from '../../server/jobs/pdf-export/set-pages';
import { defaultViewports, planSheetKind } from './viewport';
import { DEMOLITION_SHEET, defaultSheetSet } from './sheet-set';

const base = sampleKitchenModel();
const LEVEL = base.find((o) => o.type === 'floor')!.id;
const lower = (s: string) => s.toLowerCase();
const status = (o: StoredObject) => (o.data as { status?: unknown }).status;
const itemsOf = (list: DrawingList, id: string) => list.items.filter((i) => lower(i.objectId) === lower(id));
const lines = (items: DrawingItem[]) => items.filter((i) => i.kind !== 'text' && i.kind !== 'fill');
const tagsOf = (list: DrawingList, id: string) =>
  itemsOf(list, id).filter((i) => i.kind === 'text' && i.text === DEMO_TAG_TEXT);

function d1(objects: readonly StoredObject[]): DrawingList {
  const [vp] = defaultViewports(DEMOLITION_SHEET);
  return viewportDrawingList(objects, LEVEL, vp!.view, planSheetKind(DEMOLITION_SHEET));
}

// A demo item prints dark (no gray pen, black ink), dashed (the demo plan's hidden dash) and carries one DEMO tag.
function expectDemo(list: DrawingList, id: string) {
  const items = itemsOf(list, id);
  expect(lines(items).length).toBeGreaterThan(0);
  for (const i of items) {
    expect(i.layer).toBe('demo');
    expect(i.pen).toBeUndefined();
    expect(sheetInk(i)).toBe('#000000');
    if (i.kind === 'line' || i.kind === 'arc') expect(sheetDash(i.role, i.layer)).toEqual(SHEET_HIDDEN_DASH_IN);
  }
  expect(tagsOf(list, id)).toHaveLength(1);
}

const WALLS = base.filter((o) => o.type === 'wall');
const DEMO_WALL = WALLS.find((w) => status(w) === 'demo')!;
const OPENINGS = base.filter((o) => o.type === 'opening');
const CABINETS = base.filter((o) => o.type === 'cabinet_box');

describe('EZD-3077 sheet kind', () => {
  it('D-1 and its floor copies print through the demolition row', () => {
    expect(planSheetKind('D-1')).toBe('demolition');
    expect(planSheetKind('D-1.1')).toBe('demolition');
  });
});

describe('AC-EZD-3077-1: the sample kitchen D-1', () => {
  const list = d1(base);

  it("draws the south wall's west 90\" dashed, dark and tagged", () => {
    expect(WALLS).toHaveLength(5);
    const geometry = (DEMO_WALL.data as { geometry: { start: { x: number }; end: { x: number } } }).geometry;
    expect(Math.abs(geometry.end.x - geometry.start.x)).toBe(90);
    expectDemo(list, DEMO_WALL.id);
  });

  it('draws the other walls, the door and the window in the gray pen, with no tag', () => {
    expect(OPENINGS).toHaveLength(2);
    for (const o of [...WALLS.filter((w) => w !== DEMO_WALL), ...OPENINGS]) {
      const items = itemsOf(list, o.id);
      expect(items.length).toBeGreaterThan(0);
      for (const i of items) {
        expect(i.pen).toBe('gray');
        expect(sheetInk(i)).toBe(SHEET_GRAY_INK);
      }
      expect(tagsOf(list, o.id)).toEqual([]);
    }
  });

  it('draws only one tag, and no New cabinet', () => {
    expect(list.items.filter((i) => i.kind === 'text' && i.text === DEMO_TAG_TEXT)).toHaveLength(1);
    for (const c of CABINETS) expect(itemsOf(list, c.id)).toEqual([]);
  });

  it('the sheet SVG prints the demo wall dashed in black and the other walls in gray', () => {
    const [input] = sheetJobInputs(request(base));
    const { markup } = sheetJob(input);
    expect(markup).toContain(SHEET_GRAY_INK);
    expect(markup).toContain('stroke-dasharray');
    expect(markup).toContain('>DEMO<');
  });
});

// The door and the first base cabinet marked Demo, and a New partition.
const DOOR = OPENINGS.find((o) => (o.data as { attributes: { kind?: string } }).attributes.kind !== 'window') ?? OPENINGS[0]!;
const DEMO_CABINET = CABINETS.find(
  (c) => (c.data as { attributes: { boxType: string } }).attributes.boxType === 'base',
)!;
const partition = createWallData({
  start: { x: 0, y: 120 },
  end: { x: 36, y: 120 },
  level: LEVEL,
  thicknessSide: 'right',
  status: 'new',
});
if (!partition.ok) throw new Error('partition');
const NEW_WALL: StoredObject = {
  id: '3077aaaa-0000-4000-8000-000000000001',
  type: 'wall',
  schema_version: CURRENT_SCHEMA_VERSION,
  data: partition.data,
};
const asDemo = (o: StoredObject): StoredObject => ({ ...o, data: { ...(o.data as object), status: 'demo' } });
const MARKED: StoredObject[] = [
  ...base.map((o) => (o === DOOR || o === DEMO_CABINET ? asDemo(o) : o)),
  NEW_WALL,
];

describe('AC-EZD-3077-2: a Demo door and a Demo cabinet; New work left out', () => {
  const list = d1(MARKED);

  it('the Demo door draws dashed, dark and tagged', () => {
    expectDemo(list, DOOR.id);
  });

  it('the Demo cabinet draws dashed, dark and tagged', () => {
    expect(status(DEMO_CABINET)).toBe('new');
    expectDemo(list, DEMO_CABINET.id);
  });

  it('the New wall and the New cabinets are not drawn', () => {
    expect(itemsOf(list, NEW_WALL.id)).toEqual([]);
    const NEW_CABINETS = CABINETS.filter((c) => c !== DEMO_CABINET);
    expect(NEW_CABINETS.length).toBeGreaterThan(0);
    for (const c of NEW_CABINETS) expect(itemsOf(list, c.id)).toEqual([]);
  });

  for (const view of ['existing', 'proposed'] as const) {
    it(`a D-1 viewport set to ${view} still draws the Demo view`, () => {
      expect(viewportDrawingList(MARKED, LEVEL, view, 'demolition')).toEqual(list);
    });
  }
});

function request(objects: readonly StoredObject[]): SheetRenderRequest {
  return {
    objects: new Map(objects.map((o) => [o.id, { type: o.type, schemaVersion: o.schema_version, data: o.data }])) as never,
    size: '24x36',
    viewports: defaultViewports(DEMOLITION_SHEET).map(({ kind, level, view, scale }) => ({ kind, level, view, scale })),
    sheet: DEMOLITION_SHEET,
  };
}

describe('AC-EZD-3077-3: title, and the preview and PDF page from the same drawing list', () => {
  it('the sheet is titled Demolition plan', () => {
    expect(defaultSheetSet([]).find((s) => s.number === DEMOLITION_SHEET)?.title).toBe('Demolition plan');
  });

  for (const [name, objects] of [
    ['sample kitchen', base],
    ['with Demo door and cabinet', MARKED],
  ] as const) {
    it(`${name}: the job the Sheets screen sends draws the list the PDF prints`, async () => {
      const [input] = sheetJobInputs(request(objects));
      expect(input?.sheet).toBe(DEMOLITION_SHEET);
      const set = await buildSetPages(stubDb(), {
        tenantId: '3077aaaa-0000-4000-8000-0000000000f0',
        projectId: '3077aaaa-0000-4000-8000-0000000000f1',
        objects: [...objects],
        scopeTrades: [],
        kind: 'permit',
      });
      const page = set.pages.get(DEMOLITION_SHEET)!;
      expect(page.viewports).toHaveLength(1);
      const preview = viewportDrawingList(input!.objects, input!.level, input!.view, planSheetKind(input!.sheet));
      expect(page.viewports[0]!.list).toEqual(preview);
      expect(page.viewports[0]!.list).toEqual(d1(objects));
      const shown = [...new Set(preview.items.map((i) => lower(i.objectId)))].sort();
      expect(sheetJob(input).shown.map(lower).sort()).toEqual(shown);
    });
  }
});

// A stub that answers every read with no rows (no company Defaults, no catalog), as floor-sheet-a1-a2.test.ts.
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
