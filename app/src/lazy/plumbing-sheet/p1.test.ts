// EZD-3079 (spec additions 2026-12-19-model-2-5d-build-spec.md "Sheets and export" row P1 "Plumbing plan: walls,
// openings, base and tall cabinets, plumbing; printed dark: plumbing"; behavior test 7 "On E1 and P1, walls, doors and
// windows print gray"; EZD-3074 layer table plumbing row; AC-EZD-3079-1 to -3): P-1 Plumbing plan on the sample kitchen
// (geometry fixtures/sample-kitchen.ts: five walls, a door, a window, base, wall and tall cabinets, receptacles and
// recessed lights), with a sink, a toilet, an ice maker box, the water and drain points a dishwasher creates and a
// range fixture added.
import { describe, expect, it } from 'vitest';
import {
  planSymbol,
  sampleKitchenModel,
  sheetInk,
  CURRENT_SCHEMA_VERSION,
  SHEET_GRAY_INK,
  SYMBOL_TEXT,
  type DrawingItem,
  type DrawingList,
  type StoredObject,
} from '@ezdraft/geometry';
import { SHEET_LABEL_PT, sheetJob } from '../../workers/sheet-job';
import { sheetJobInputs, type SheetRenderRequest } from '../sheets/renderer';
import { buildSetPages } from '../../server/jobs/pdf-export/set-pages';
import { defaultViewports } from '../../lib/sheets/viewport';
import { defaultSheetSet } from '../../lib/sheets/sheet-set';
import { tradeFacts, withTradeSheets } from '../../lib/sheets/trade-sheets';
import { plumbingSheetJob, plumbingViewportDrawingList } from './index';

const P1 = 'P-1';
const base = sampleKitchenModel();
const LEVEL = base.find((o) => o.type === 'floor')!.id;
const lower = (s: string) => s.toLowerCase();
type Data = { status?: string; attributes: Record<string, unknown> };
const attrs = (o: StoredObject) => (o.data as Data).attributes;
const itemsOf = (list: DrawingList, id: string) => list.items.filter((i) => lower(i.objectId) === lower(id));
const shape = (items: readonly DrawingItem[]) =>
  items.map((i) => {
    const rest: Record<string, unknown> = { ...i };
    for (const k of ['objectId', 'layer', 'pen']) delete rest[k];
    return rest;
  });

const WALLS = base.filter((o) => o.type === 'wall');
// The south wall's west 90" is Demo: on the demo layer, which P-1 does not show (it prints the Proposed view).
const KEPT_WALLS = WALLS.filter((w) => (w.data as Data).status !== 'demo');
const OPENINGS = base.filter((o) => o.type === 'opening');
const BOXES = base.filter((o) => o.type === 'cabinet_box');
const box = (code: string) => BOXES.find((b) => attrs(b).code === code)!;
const devices = (kind: string) => base.filter((o) => o.type === 'device' && attrs(o).kind === kind);

const id = (n: number) => `30790000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const o = (n: number, type: string, data: unknown): StoredObject => ({
  id: id(n),
  type,
  schema_version: CURRENT_SCHEMA_VERSION,
  data,
});
const fixture = (n: number, kind: string, x: number, y: number, width: number, depth: number) =>
  o(n, 'fixture', {
    geometry: { center: { x, y }, axis: { x: 1, y: 0 } },
    status: 'new',
    level: LEVEL,
    attributes: { kind, width, depth },
  });
const utility = (n: number, kind: 'water' | 'drain', x: number, y: number, source: string) =>
  o(n, 'utility_point', {
    geometry: { point: { x, y } },
    status: 'new',
    level: LEVEL,
    attributes: { kind, volts: null, amps: null, servesObjectId: null, sourceCabinetId: source },
  });

const SINK = fixture(1, 'sink', 60, 40, 33, 22);
const TOILET = fixture(2, 'toilet', 100, 40, 20, 28);
const RANGE = fixture(3, 'range', 30, 40, 30, 26);
// The dishwasher that created them: a fixture placed from the catalog drawer with no catalog symbols loaded (EZD-2241:
// points a cabinet box created are drawn by the box's own tag, appliance-space-symbols.test.ts).
const DW_FIXTURE = id(7);
const WATER = utility(4, 'water', 20, 20, DW_FIXTURE);
const DRAIN = utility(5, 'drain', 20, 20, DW_FIXTURE);
// The ice maker box on the refrigerator wall where its dedicated receptacle is, with its height note turned on.
const RECEPTACLE = devices('receptacle_duplex')[0]!;
const ICE_MAKER: StoredObject = {
  ...RECEPTACLE,
  id: id(6),
  data: {
    ...(RECEPTACLE.data as object),
    attributes: { kind: 'ice_maker_box', heightNote: true, heightLabel: 'IM' },
  },
};
const MODEL: StoredObject[] = [...base, SINK, TOILET, RANGE, WATER, DRAIN, ICE_MAKER];

const p1 = (objects: readonly StoredObject[] = MODEL) => plumbingViewportDrawingList(objects, LEVEL, 'proposed');

function expectGray(list: DrawingList, o: StoredObject) {
  const items = itemsOf(list, o.id);
  expect(items.length, o.type).toBeGreaterThan(0);
  for (const i of items) {
    expect(i.pen).toBe('gray');
    expect(sheetInk(i)).toBe(SHEET_GRAY_INK);
  }
}

function expectDark(list: DrawingList, o: StoredObject) {
  const items = itemsOf(list, o.id);
  expect(items.length, String(attrs(o).kind)).toBeGreaterThan(0);
  for (const i of items) {
    expect(i.pen).toBeUndefined();
    expect(sheetInk(i)).toBe('#000000');
  }
}

describe('EZD-3079 AC-EZD-3079-1: walls, the door and the window print gray (behavior test 7)', () => {
  for (const [name, objects] of [
    ['sample kitchen', base],
    ['with the plumbing added', MODEL],
  ] as const) {
    it(`${name}: every wall, the door and the window are in the gray pen`, () => {
      expect(WALLS).toHaveLength(5);
      expect(OPENINGS.map((x) => attrs(x).kind).sort()).toEqual(['door', 'window']);
      expect(KEPT_WALLS).toHaveLength(4);
      const list = p1(objects);
      for (const x of [...KEPT_WALLS, ...OPENINGS]) expectGray(list, x);
      for (const w of WALLS.filter((x) => !KEPT_WALLS.includes(x))) expect(itemsOf(list, w.id)).toEqual([]);
    });
  }

  it('the sheet SVG prints them in the gray ink', () => {
    const { markup } = plumbingSheetJob(jobInput(MODEL));
    expect(markup).toContain(SHEET_GRAY_INK);
  });
});

describe('EZD-3079 AC-EZD-3079-2: plumbing dark with its seeded symbols; cabinets by row; electrical and lighting off', () => {
  const list = p1();

  it('the sink and the toilet draw their seeded symbols dark, at their centres', () => {
    for (const [f, symbol] of [
      [SINK, 'sink'],
      [TOILET, 'toilet'],
    ] as const) {
      expectDark(list, f);
      const center = (f.data as { geometry: { center: { x: number; y: number } } }).geometry.center;
      const mark = planSymbol(symbol, center, 0);
      const drawn = shape(itemsOf(list, f.id));
      expect(drawn.slice(0, mark.length)).toEqual(shape(mark));
    }
  });

  it('the sink keeps its supply and drain locations: three diamonds after its symbol', () => {
    const mark = planSymbol('sink', { x: 60, y: 40 }, 0).length;
    expect(itemsOf(list, SINK.id)).toHaveLength(mark + 12);
  });

  it("the dishwasher's water and drain point draw one supply and drain tag, dark", () => {
    expectDark(list, WATER);
    expect(shape(itemsOf(list, WATER.id))).toEqual(shape(planSymbol('supply_drain_tag', { x: 20, y: 20 }, 0, { textPt: SHEET_LABEL_PT })));
    expect(itemsOf(list, DRAIN.id)).toEqual([]);
  });

  it('the ice maker box draws its seeded IM box dark', () => {
    expectDark(list, ICE_MAKER);
    const texts = itemsOf(list, ICE_MAKER.id).flatMap((i) => (i.kind === 'text' ? [i.text] : []));
    expect(texts).toEqual([SYMBOL_TEXT.ice_maker_box]);
    expect(itemsOf(list, ICE_MAKER.id).filter((i) => i.kind === 'line')).toHaveLength(4);
  });

  it('base and tall cabinets draw gray', () => {
    for (const code of ['B24', 'SB36', 'DW24', 'DB24', 'T2484', 'REF36', 'RNG30']) expectGray(list, box(code));
  });

  it('a wall cabinet, a receptacle and a ceiling light do not draw', () => {
    const off = [
      ...BOXES.filter((b) => attrs(b).boxType === 'wall'),
      ...devices('receptacle_duplex'),
      ...devices('recessed_light'),
    ];
    expect(off.some((b) => attrs(b).code === 'W1830')).toBe(true);
    expect(devices('recessed_light').length).toBeGreaterThan(0);
    for (const x of off) expect(itemsOf(list, x.id), String(attrs(x).code ?? attrs(x).kind)).toEqual([]);
  });

  it('an appliance fixture (no model layer) is left off', () => {
    expect(itemsOf(list, RANGE.id)).toEqual([]);
  });
});

function jobInput(objects: readonly StoredObject[]) {
  const [input] = sheetJobInputs(request(objects));
  return input!;
}

function request(objects: readonly StoredObject[]): SheetRenderRequest {
  return {
    objects: new Map(objects.map((x) => [x.id, { type: x.type, schemaVersion: x.schema_version, data: x.data }])) as never,
    size: '24x36',
    viewports: defaultViewports(P1).map(({ kind, level, view, scale }) => ({ kind, level, view, scale })),
    sheet: P1,
  };
}

describe('EZD-3079 AC-EZD-3079-3: no mounting height, and the preview and PDF page from the same drawing list', () => {
  it('P-1 prints no height note, though the ice maker box has its note on', () => {
    const texts = p1().items.flatMap((i) => (i.kind === 'text' ? [i.text] : []));
    expect(texts.length).toBeGreaterThan(0);
    for (const t of texts) expect(t).not.toMatch(/\+\d/);
    const { markup } = plumbingSheetJob(jobInput(MODEL));
    expect(markup).toContain(`>${SYMBOL_TEXT.ice_maker_box}<`);
    expect(markup).not.toMatch(/>[^<]*\+\d[^<]*</);
  });

  it('P-1 is in the set, titled Plumbing plan, once the model has a plumbing fixture', () => {
    expect(tradeFacts(MODEL).plumbing).toBe(true);
    const floors = [{ id: LEVEL, name: 'Floor 1' }];
    const sheets = withTradeSheets(defaultSheetSet([]), 'permit', tradeFacts(MODEL), floors as never);
    expect(sheets.find((s) => s.number === P1)?.title).toBe('Plumbing plan');
  });

  it('the job the Sheets screen sends is a plumbing job and draws the list the PDF prints', async () => {
    const input = jobInput(MODEL);
    expect(input.plumbing).toBe(true);
    const set = await buildSetPages(stubDb(), {
      tenantId: '30790000-0000-4000-8000-0000000000f0',
      projectId: '30790000-0000-4000-8000-0000000000f1',
      objects: [...MODEL],
      scopeTrades: [],
      kind: 'permit',
    });
    const page = set.pages.get(P1)!;
    expect(page.viewports).toHaveLength(1);
    const preview = plumbingViewportDrawingList(input.objects, input.level, input.view);
    expect(page.viewports[0]!.list).toEqual(preview);
    expect(preview).toEqual(p1());
    const shown = [...new Set(preview.items.map((i) => lower(i.objectId)))].sort();
    const { shown: svgShown } = plumbingSheetJob(input);
    expect(svgShown.map(lower).sort()).toEqual(shown);
    expect(() => sheetJob(input)).toThrow('sheet_plumbing_lazy');
  });
});

// A stub that answers every read with no rows (no company Defaults, no catalog), as floor-sheet-d1.test.ts.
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
