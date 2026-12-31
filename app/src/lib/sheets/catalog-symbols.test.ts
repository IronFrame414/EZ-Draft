// EZD-3083 (2.5D build spec "Generated views > Flattened plan sheets": "Each catalog item draws the symbol defined for
// that sheet. A dishwasher is a cabinet box on the floor plan, a dedicated-circuit symbol on the electrical sheet, and
// a supply-and-drain tag on the plumbing sheet"; behavior test 8; AC-EZD-3083-1 to -3): a dishwasher placed from the
// catalog on the sample kitchen's DW24 space (geometry fixtures/sample-kitchen.ts), with the receptacle, water and drain
// points its placing creates (cabinets/created-items.ts, EZD-3034), drawn on A-2, E-1 and P-1. The catalog item's plan
// symbols are the ones the appliance seed writes for the dishwasher (20261222090000_standard_appliances.sql: floor_plan
// cabinet_box, electrical dedicated_circuit, plumbing supply_drain_tag). Expected marks are the symbol library's
// (drawing/symbols.ts) at the dishwasher's place.
import { describe, expect, it } from 'vitest';
import {
  cabinetPlanFootprint,
  parseStoredObject,
  planSymbol,
  sampleKitchenModel,
  sheetInk,
  CURRENT_SCHEMA_VERSION,
  SHEET_GRAY_INK,
  type DrawingItem,
  type DrawingList,
  type ModelObject,
  type StoredObject,
} from '@ezdraft/geometry';
import { createdItems } from '@ezdraft/geometry/appliance-items';
import { SHEET_LABEL_PT, viewportDrawingList } from '../../workers/sheet-job';
import { electricalViewportDrawingList } from '../../lazy/electrical-sheet';
import { plumbingViewportDrawingList } from '../../lazy/plumbing-sheet';
import { sheetJobInputs, type SheetRenderRequest } from '../../lazy/sheets/renderer';
import { buildSetPages } from '../../server/jobs/pdf-export/set-pages';
import { defaultViewports } from './viewport';
import {
  catalogSheetSymbol,
  catalogSymbolDrawing,
  planSymbolFor,
  sheetRoleOf,
  type SheetPlanSymbols,
} from './catalog-symbols';

const lower = (s: string) => s.toLowerCase();
const base = sampleKitchenModel();
const LEVEL = base.find((o) => o.type === 'floor')!.id;
const parsed = (objects: readonly StoredObject[]): ModelObject[] =>
  objects.flatMap((o) => {
    const r = parseStoredObject(o);
    return r.ok ? [r.object] : [];
  });
const attrs = (o: StoredObject) => (o.data as { attributes: Record<string, unknown> }).attributes;

const DW_ITEM = '30830000-0000-4000-8000-0000000000d1';
const SYMBOLS: SheetPlanSymbols = {
  [DW_ITEM]: {
    floor_plan: 'cabinet_box',
    electrical: 'dedicated_circuit',
    plumbing: 'supply_drain_tag',
  },
};

// The dishwasher placed at the DW24 space's centre, facing out of it (its front at the space's front; the axis turned
// from the front as editor/catalog/catalog-place.ts turns a fixture on a box); 24" x 24" (fixture-geometry.ts).
const DW24 = parsed(base).find(
  (o) => o.type === 'cabinet_box' && o.data.attributes.code === 'DW24',
)!;
const [a, b, c, d] = cabinetPlanFootprint(DW24 as never, parsed(base))!;
const CENTER = { x: (a.x + b.x + c.x + d.x) / 4, y: (a.y + b.y + c.y + d.y) / 4 };
const front = (() => {
  const v = { x: d.x - a.x, y: d.y - a.y };
  const l = Math.hypot(v.x, v.y);
  return { x: v.x / l, y: v.y / l };
})();
const AXIS = { x: 0 - front.y, y: front.x + 0 };
const ROTATION = (Math.atan2(AXIS.y, AXIS.x) * 180) / Math.PI;

let n = 0;
const newId = () => `30830000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const DW_ID = newId();
const DISHWASHER = {
  id: DW_ID,
  type: 'fixture',
  data: {
    geometry: { center: CENTER, axis: AXIS },
    status: 'new',
    level: LEVEL,
    attributes: { kind: 'dishwasher', width: 24, depth: 24, catalogItemId: DW_ITEM },
  },
} as unknown as Extract<ModelObject, { type: 'fixture' }>;
const CREATED = createdItems({
  appliance: DISHWASHER,
  creates: [{ kind: 'circuit' }, { kind: 'water_supply' }, { kind: 'drain' }],
  electrical: { va: 1200, volts: 120, dedicated: true },
  objects: parsed(base),
  circuitName: 'Dishwasher',
  newId,
  status: 'new',
});
const stored = (o: ModelObject): StoredObject => ({
  id: o.id,
  type: o.type,
  schema_version: CURRENT_SCHEMA_VERSION,
  data: o.data,
});
const MODEL: StoredObject[] = [...base, stored(DISHWASHER), ...CREATED.map(stored)];
const RECEPTACLE = CREATED.find((o) => o.type === 'device')!;
const POINTS = CREATED.filter((o) => o.type === 'utility_point');

const a2 = (
  objects: readonly StoredObject[] = MODEL,
  symbols: SheetPlanSymbols | undefined = SYMBOLS,
) => viewportDrawingList(objects, LEVEL, 'proposed', 'floor_plan', symbols);
const e1 = (
  objects: readonly StoredObject[] = MODEL,
  symbols: SheetPlanSymbols | undefined = SYMBOLS,
) => electricalViewportDrawingList(objects, LEVEL, 'proposed', symbols);
const p1 = (
  objects: readonly StoredObject[] = MODEL,
  symbols: SheetPlanSymbols | undefined = SYMBOLS,
) => plumbingViewportDrawingList(objects, LEVEL, 'proposed', symbols);

const itemsOf = (list: DrawingList, id: string) =>
  list.items.filter((i) => lower(i.objectId) === lower(id));
const shape = (items: readonly DrawingItem[]) =>
  items.map((i) => {
    const rest: Record<string, unknown> = { ...i };
    for (const k of ['objectId', 'layer', 'pen']) delete rest[k];
    return rest;
  });
const box = () => planSymbol('cabinet_box', CENTER, ROTATION, { textPt: SHEET_LABEL_PT });
const circuit = () => planSymbol('dedicated_circuit', CENTER, 0, { textPt: SHEET_LABEL_PT });
const tag = () => planSymbol('supply_drain_tag', CENTER, 0, { textPt: SHEET_LABEL_PT });
const dark = (items: readonly DrawingItem[]) => {
  expect(items.length).toBeGreaterThan(0);
  for (const i of items) {
    expect(i.pen).toBeUndefined();
    expect(sheetInk(i)).toBe('#000000');
  }
};
const gray = (items: readonly DrawingItem[]) => {
  expect(items.length).toBeGreaterThan(0);
  for (const i of items) {
    expect(i.pen).toBe('gray');
    expect(sheetInk(i)).toBe(SHEET_GRAY_INK);
  }
};

describe('EZD-3083 the test model', () => {
  it('placing the dishwasher made its dedicated receptacle, water and drain, each naming it', () => {
    expect(RECEPTACLE.type === 'device' && RECEPTACLE.data.attributes.kind).toBe(
      'receptacle_dedicated',
    );
    expect(
      POINTS.map((p) => (p.type === 'utility_point' ? p.data.attributes.kind : null)).sort(),
    ).toEqual(['drain', 'water']);
    for (const o of CREATED)
      expect(lower(String(attrs(stored(o)).sourceCabinetId))).toBe(lower(DW_ID));
  });

  it('sheet kinds read their catalog role; a Custom sheet reads none', () => {
    expect(sheetRoleOf('floor_plan')).toBe('floor_plan');
    expect(sheetRoleOf('existing_layout')).toBe('floor_plan');
    expect(sheetRoleOf('demolition')).toBe('demo');
    expect(sheetRoleOf('electrical')).toBe('electrical');
    expect(sheetRoleOf('plumbing')).toBe('plumbing');
    expect(sheetRoleOf('cabinet_plan')).toBe('cabinets');
    expect(sheetRoleOf('custom')).toBeNull();
    expect(planSymbolFor(SYMBOLS[DW_ITEM], 'electrical')).toBe('dedicated_circuit');
    expect(planSymbolFor(SYMBOLS[DW_ITEM], 'demolition')).toBeNull();
  });

  it("an id the symbol library does not draw (the cabinet seed's appliance_box) is no symbol", () => {
    expect(catalogSheetSymbol({ floor_plan: 'appliance_box' }, 'floor_plan')).toBeNull();
    expect(catalogSheetSymbol({ floor_plan: 'cabinet_box' }, 'floor_plan')).toBe('cabinet_box');
  });
});

describe('EZD-3083 AC-EZD-3083-1: A-2 a cabinet box, E-1 a dedicated-circuit symbol, P-1 a supply-and-drain tag (behavior test 8)', () => {
  it('A-2 draws the dishwasher as a cabinet box at its place, dark', () => {
    const items = itemsOf(a2(), DW_ID);
    expect(shape(items)).toEqual(shape(box()));
    dark(items);
  });

  it('E-1 draws a dedicated-circuit symbol at its place, in the dark pen', () => {
    const items = itemsOf(e1(), DW_ID).slice(box().length);
    expect(shape(items)).toEqual(shape(circuit()));
    dark(items);
  });

  it('P-1 draws a supply-and-drain tag at its place, in the dark pen', () => {
    const items = itemsOf(p1(), DW_ID).slice(box().length);
    expect(shape(items)).toEqual(shape(tag()));
    dark(items);
  });

  it('the tag stands for the water and drain points the dishwasher created: no second tag on P-1', () => {
    const list = p1();
    for (const p of POINTS) expect(itemsOf(list, p.id)).toEqual([]);
    const tags = list.items.filter((i) => i.kind === 'text' && (i.text === 'S' || i.text === 'D'));
    expect(tags).toHaveLength(2);
  });

  it('without the catalog symbols the dishwasher draws by the layer table alone, as before', () => {
    // A-2: the fixture outline it drew before (with its DW label); P-1: an appliance fixture is left off (EZD-3079);
    // E-1: no dedicated-circuit symbol (its solid triangle is the only fill).
    const plain = viewportDrawingList(MODEL, LEVEL, 'proposed', 'floor_plan');
    expect(itemsOf(plain, DW_ID).some((i) => i.kind === 'text' && i.text === 'DW')).toBe(true);
    expect(itemsOf(a2(MODEL, {}), DW_ID)).toEqual(itemsOf(plain, DW_ID));
    expect(itemsOf(p1(MODEL, {}), DW_ID)).toEqual([]);
    expect(itemsOf(plumbingViewportDrawingList(MODEL, LEVEL, 'proposed'), DW_ID)).toEqual([]);
    expect(itemsOf(e1(MODEL, {}), DW_ID).some((i) => i.kind === 'fill')).toBe(false);
    expect(itemsOf(e1(MODEL, {}), DW_ID)).toEqual(
      itemsOf(electricalViewportDrawingList(MODEL, LEVEL, 'proposed'), DW_ID),
    );
  });
});

describe('EZD-3083 AC-EZD-3083-2: the box is gray on E-1 and P-1; A-2 draws no circuit symbol and no tag', () => {
  it("E-1 and P-1 draw the dishwasher's box first, in the gray pen", () => {
    for (const list of [e1(), p1()]) {
      const items = itemsOf(list, DW_ID).slice(0, box().length);
      expect(shape(items)).toEqual(shape(box()));
      gray(items);
    }
  });

  it('every other item of the dishwasher on E-1 and P-1 is its sheet symbol, so nothing of it prints dark but that', () => {
    expect(itemsOf(e1(), DW_ID)).toHaveLength(box().length + circuit().length);
    expect(itemsOf(p1(), DW_ID)).toHaveLength(box().length + tag().length);
  });

  it('A-2 draws no dedicated-circuit symbol and no supply-and-drain tag', () => {
    const list = a2();
    expect(itemsOf(list, DW_ID)).toHaveLength(box().length);
    expect(list.items.some((i) => i.kind === 'fill' && lower(i.objectId) === lower(DW_ID))).toBe(
      false,
    );
    expect(list.items.some((i) => i.kind === 'text' && (i.text === 'S' || i.text === 'D'))).toBe(
      false,
    );
    for (const o of CREATED) expect(itemsOf(list, o.id)).toEqual([]);
  });

  it('the DW24 space itself stays gray on E-1 and P-1', () => {
    for (const list of [e1(), p1()]) gray(itemsOf(list, DW24.id));
  });
});

describe('EZD-3083 AC-EZD-3083-3: removing the dishwasher removes all three drawings', () => {
  // As the editor deletes it (EZD-3034): the dishwasher and every object naming it in sourceCabinetId.
  const gone = new Set([DW_ID, ...CREATED.map((o) => o.id)].map(lower));
  const removed = MODEL.filter((o) => !gone.has(lower(o.id)));

  it('A-2, E-1 and P-1 draw nothing of the dishwasher or what it created', () => {
    for (const list of [a2(removed), e1(removed), p1(removed)])
      for (const id of gone) expect(itemsOf(list, id)).toEqual([]);
  });

  it('and they draw what the sample kitchen drew without it', () => {
    expect(a2(removed)).toEqual(a2(base));
    expect(e1(removed)).toEqual(e1(base));
    expect(p1(removed)).toEqual(p1(base));
  });

  it('drawing does not change the model', () => {
    const before = structuredClone(MODEL);
    a2();
    e1();
    p1();
    catalogSymbolDrawing(parsed(MODEL), LEVEL, 'electrical', SYMBOLS, SHEET_LABEL_PT);
    expect(MODEL).toEqual(before);
  });
});

describe('EZD-3083 a sheet that shows no cabinets, and an appliance of another size', () => {
  // D-1 shows no cabinets and the dishwasher item gives the demo sheet no symbol: it draws by the layer table alone.
  const withStatus = (status: string): StoredObject[] =>
    MODEL.map((o) =>
      lower(o.id) === lower(DW_ID) ? { ...o, data: { ...(o.data as object), status } } : o,
    );
  const d1 = (objects: readonly StoredObject[], symbols?: SheetPlanSymbols) =>
    viewportDrawingList(objects, LEVEL, 'demo', 'demolition', symbols);

  for (const status of ['existing', 'demo']) {
    it(`D-1 draws a ${status} dishwasher as it did without the catalog symbols`, () => {
      const objects = withStatus(status);
      expect(d1(objects, SYMBOLS)).toEqual(d1(objects));
    });
  }

  it('a demo dishwasher still draws on D-1 (its outline and DEMO tag)', () => {
    expect(itemsOf(d1(withStatus('demo'), SYMBOLS), DW_ID).length).toBeGreaterThan(0);
  });

  it('a 30" x 26" range linked to an item with a cabinet box draws a 30" x 26" box on A-2', () => {
    const RANGE_ITEM = '30830000-0000-4000-8000-0000000000d2';
    const RANGE_ID = '30830000-0000-4000-8000-0000000000e1';
    const range: StoredObject = {
      id: RANGE_ID,
      type: 'fixture',
      schema_version: CURRENT_SCHEMA_VERSION,
      data: {
        geometry: { center: { x: 50, y: 60 }, axis: { x: 1, y: 0 } },
        status: 'new',
        level: LEVEL,
        attributes: { kind: 'range', width: 30, depth: 26, catalogItemId: RANGE_ITEM },
      },
    };
    const list = viewportDrawingList([...base, range], LEVEL, 'proposed', 'floor_plan', {
      [RANGE_ITEM]: { floor_plan: 'cabinet_box', electrical: 'dedicated_circuit' },
    });
    const lines = itemsOf(list, RANGE_ID);
    expect(lines.map((i) => (i.kind === 'line' ? [i.from, i.to] : null))).toEqual([
      [
        { x: 35, y: 47 },
        { x: 65, y: 47 },
      ],
      [
        { x: 65, y: 47 },
        { x: 65, y: 73 },
      ],
      [
        { x: 65, y: 73 },
        { x: 35, y: 73 },
      ],
      [
        { x: 35, y: 73 },
        { x: 35, y: 47 },
      ],
    ]);
  });
});

function request(sheet: string, symbols: SheetPlanSymbols): SheetRenderRequest {
  return {
    objects: new Map(
      MODEL.map((x) => [x.id, { type: x.type, schemaVersion: x.schema_version, data: x.data }]),
    ) as never,
    size: '24x36',
    viewports: defaultViewports(sheet).map(({ kind, level, view, scale }) => ({
      kind,
      level,
      view,
      scale,
    })),
    sheet,
    planSymbols: symbols,
  };
}

// A stub that answers the plan symbols read with the dishwasher's item, and every other read with no rows.
function stubDb() {
  return {
    from(table: string) {
      const q: Record<string, unknown> = {};
      let cols = '';
      for (const m of ['is', 'order', 'limit', 'eq', 'in']) q[m] = () => q;
      q.select = (c: string) => {
        cols = c;
        return q;
      };
      q.then = (resolve: (v: unknown) => unknown) =>
        resolve({
          data:
            table === 'catalog_item' && cols === 'id, plan_symbols'
              ? [{ id: DW_ITEM, plan_symbols: SYMBOLS[DW_ITEM] }]
              : [],
          error: null,
        });
      return q;
    },
  } as never;
}

describe('EZD-3083: the Sheets screen and the PDF print the same symbols', () => {
  it('the plan jobs of A-2, E-1 and P-1 carry the plan symbols', () => {
    for (const sheet of ['A-2', 'E-1', 'P-1']) {
      const [input] = sheetJobInputs(request(sheet, SYMBOLS));
      expect(input!.planSymbols, sheet).toEqual(SYMBOLS);
    }
  });

  it('the PDF pages draw the lists the preview draws', async () => {
    const set = await buildSetPages(stubDb(), {
      tenantId: '30830000-0000-4000-8000-0000000000f0',
      projectId: '30830000-0000-4000-8000-0000000000f1',
      objects: [...MODEL],
      scopeTrades: [],
      kind: 'permit',
    });
    expect(set.pages.get('A-2')!.viewports[0]!.list).toEqual(a2());
    expect(set.pages.get('E-1')!.viewports[0]!.list).toEqual(e1());
    expect(set.pages.get('P-1')!.viewports[0]!.list).toEqual(p1());
  });
});
