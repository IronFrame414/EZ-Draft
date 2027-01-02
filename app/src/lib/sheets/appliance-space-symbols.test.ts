// EZD-2241 (AC-EZD-2241-2; spec readiness audit 2027-01-02 R2; 2.5D build spec "Generated views > Flattened plan sheets"
// "A dishwasher is a cabinet box on the floor plan, a dedicated-circuit symbol on the electrical sheet, and a
// supply-and-drain tag on the plumbing sheet", behavior test 8): the sample kitchen's DW24 space (geometry
// fixtures/sample-kitchen.ts) given the items the Cabinet tool creates for it (editor/cabinets/appliance-space.ts, the
// seed's Dishwasher: circuit, water supply, drain, 1200 VA at 120 V). E-1 prints the dedicated-circuit symbol and P-1
// the supply-and-drain tag at the box's centre, dark, the same marks EZD-3083 prints for the dishwasher placed from the
// catalog drawer (catalog-symbols.test.ts: planSymbol at the place, rotation 0, the sheet's label size); the created
// water and drain points get no second tag. Without created items the box draws as before (no symbol).
import { describe, expect, it } from 'vitest';
import {
  cabinetPlanFootprint,
  parseStoredObject,
  planSymbol,
  sampleKitchenModel,
  sheetInk,
  CURRENT_SCHEMA_VERSION,
  type DrawingItem,
  type DrawingList,
  type ModelObject,
  type StoredObject,
} from '@ezdraft/geometry';
import { electricalViewportDrawingList } from '../../lazy/electrical-sheet';
import { plumbingViewportDrawingList } from '../../lazy/plumbing-sheet';
import { spaceApplianceItems } from '../../editor/cabinets/appliance-space';
import { SHEET_LABEL_PT } from '../../workers/sheet-job';

const lower = (s: string) => s.toLowerCase();
const base = sampleKitchenModel();
const LEVEL = base.find((o) => o.type === 'floor')!.id;
const parsed = (objects: readonly StoredObject[]): ModelObject[] =>
  objects.flatMap((o) => {
    const r = parseStoredObject(o);
    return r.ok ? [r.object] : [];
  });
const DW24 = parsed(base).find(
  (o): o is Extract<ModelObject, { type: 'cabinet_box' }> =>
    o.type === 'cabinet_box' && o.data.attributes.code === 'DW24',
)!;
const [a, b, c, d] = cabinetPlanFootprint(DW24, parsed(base))!;
const CENTER = { x: (a.x + b.x + c.x + d.x) / 4, y: (a.y + b.y + c.y + d.y) / 4 };

let n = 0;
const CREATED = spaceApplianceItems({
  box: DW24,
  appliance: {
    id: '22410000-0000-4000-8000-0000000000d1',
    name: 'Dishwasher',
    subcategory: 'dishwasher',
    creates: [{ kind: 'circuit' }, { kind: 'water_supply' }, { kind: 'drain' }],
    electrical: { va: 1200, volts: 120, dedicated: true },
  },
  model: parsed(base),
  newId: () => `22410000-0000-4000-8000-${String(++n).padStart(12, '0')}`,
  status: 'new',
});
const stored = (o: ModelObject): StoredObject => ({
  id: o.id,
  type: o.type,
  schema_version: CURRENT_SCHEMA_VERSION,
  data: o.data,
});
const MODEL: StoredObject[] = [...base, ...CREATED.map(stored)];
const POINTS = CREATED.filter((o) => o.type === 'utility_point');

const itemsOf = (list: DrawingList, id: string) =>
  list.items.filter((i) => lower(i.objectId) === lower(id));
const shapeOf = (i: DrawingItem) => {
  const rest: Record<string, unknown> = { ...i };
  for (const k of ['objectId', 'layer', 'pen']) delete rest[k];
  return JSON.stringify(rest);
};
// The marks `expected` among `items`, each found once, in the dark pen.
function drawnDark(items: readonly DrawingItem[], expected: readonly DrawingItem[]) {
  expect(expected.length).toBeGreaterThan(0);
  for (const e of expected) {
    const found = items.filter((i) => shapeOf(i) === shapeOf(e));
    expect(found).toHaveLength(1);
    expect(found[0]!.pen).toBeUndefined();
    expect(sheetInk(found[0]!)).toBe('#000000');
  }
}
const circuit = () => planSymbol('dedicated_circuit', CENTER, 0, { textPt: SHEET_LABEL_PT });
const tag = () => planSymbol('supply_drain_tag', CENTER, 0, { textPt: SHEET_LABEL_PT });

describe('EZD-2241 AC-EZD-2241-2: a Cabinet-tool appliance space on E-1 and P-1', () => {
  it('the space was given one dedicated receptacle, one water supply and one drain (the kitchen has no panel, so no circuit)', () => {
    expect(base.some((o) => o.type === 'panel')).toBe(false);
    expect(CREATED.map((o) => o.type).sort()).toEqual(['device', 'utility_point', 'utility_point']);
  });

  it('E-1 prints the dedicated-circuit symbol at the box, dark, with no catalog symbols loaded', () => {
    drawnDark(itemsOf(electricalViewportDrawingList(MODEL, LEVEL, 'proposed'), DW24.id), circuit());
  });

  it('E-1 prints it once with catalog symbols loaded for other items too', () => {
    const list = electricalViewportDrawingList(MODEL, LEVEL, 'proposed', {
      '22410000-0000-4000-8000-0000000000ff': { electrical: 'dedicated_circuit' },
    });
    drawnDark(itemsOf(list, DW24.id), circuit());
  });

  it('P-1 prints the supply-and-drain tag at the box, dark, and no second tag for the water and drain points', () => {
    const list = plumbingViewportDrawingList(MODEL, LEVEL, 'proposed');
    drawnDark(itemsOf(list, DW24.id), tag());
    for (const p of POINTS) expect(itemsOf(list, p.id)).toEqual([]);
  });

  it('the sample kitchen as stored (no created items) prints neither mark at its DW24', () => {
    const e1 = itemsOf(electricalViewportDrawingList(base, LEVEL, 'proposed'), DW24.id).map(
      shapeOf,
    );
    for (const e of circuit()) expect(e1).not.toContain(shapeOf(e));
    const p1 = itemsOf(plumbingViewportDrawingList(base, LEVEL, 'proposed'), DW24.id).map(shapeOf);
    for (const e of tag()) expect(p1).not.toContain(shapeOf(e));
  });
});
