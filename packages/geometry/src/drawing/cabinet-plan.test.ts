// EZD-3039 (AC-EZD-3039-1, -2, -3 and the demo half of -4; spec additions 2026-12-19-model-2-5d-build-spec.md
// "Generated views > Working plan"): the hosted cabinets as plan drawing items. Expected places come from the sample
// kitchen fixture's stated values: the room is 145 1/2" x 169 1/2" inside, the north wall's inside face is y 169 1/2",
// the first B18 is 18" wide and 24" deep at offset 0, the W1830 above it 18" x 12"; the island's back is at
// y 169 1/2 - 75 3/4 - 12 = 81 3/4" from x 49 3/4 - 12 = 37 3/4", its boxes B24, DB24, B24 (72" in all) 24" deep.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject, type Point, type StoredObject } from '../schema';
import { modelLayerOf, type ModelLayer } from './model-layers';
import { cabinetPlanItems, cabinetPlanPickShape, cabinetPlanFootprint } from './cabinet-plan';
import type { DrawingItem } from './types';

const parse = (stored: readonly StoredObject[]): ModelObject[] =>
  stored.flatMap((s) => {
    const r = parseStoredObject(s);
    return r.ok ? [r.object] : [];
  });

const stored = sampleKitchenModel();
const model = parse(stored);
const level = model.find((o) => o.type === 'floor')!.id;
const D = 169.5;
const W = 145.5;

const code = (o: ModelObject) =>
  o.type === 'cabinet_box' ? o.data.attributes.code : null;
const boxes = (c: string) => model.filter((o) => code(o) === c);
const itemsOf = (items: DrawingItem[], id: string) => items.filter((i) => i.objectId === id);

type Line = Extract<DrawingItem, { kind: 'line' }>;
const lines = (items: DrawingItem[]): Line[] => items.filter((i): i is Line => i.kind === 'line');
const key = (p: Point) => `${p.x.toFixed(4)},${p.y.toFixed(4)}`;
const box = (x0: number, y0: number, x1: number, y1: number) =>
  [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ].map(([x, y]) => key({ x: x!, y: y! }));
// The four outline corners an item set draws (both ends of every edge that is not a diagonal).
const outlineCorners = (ls: Line[]) =>
  [...new Set(ls.slice(0, 4).flatMap((l) => [key(l.from), key(l.to)]))].sort();
const isDiagonal = (l: Line) =>
  Math.abs(l.from.x - l.to.x) > 1e-9 && Math.abs(l.from.y - l.to.y) > 1e-9;

describe('EZD-3039 AC-EZD-3039-1: base solid, wall dashed over it, tall and appliance with an X', () => {
  const items = cabinetPlanItems(model, level);

  it('the first B18 at the north wall west end is a solid 18" x 24" outline', () => {
    const b18 = boxes('B18')[0]!;
    const ls = lines(itemsOf(items, b18.id));
    expect(ls).toHaveLength(4);
    expect(ls.every((l) => l.dash === undefined && l.role !== 'hidden')).toBe(true);
    expect(outlineCorners(ls)).toEqual(box(0, D - 24, 18, D).sort());
  });

  it('the W1830 over it is a dashed 18" x 12" outline drawn later in the list', () => {
    const b18 = boxes('B18')[0]!;
    const w = boxes('W1830')[0]!;
    const ls = lines(itemsOf(items, w.id));
    expect(ls).toHaveLength(4);
    expect(ls.every((l) => l.dash === true)).toBe(true);
    expect(outlineCorners(ls)).toEqual(box(0, D - 12, 18, D).sort());
    const lastBase = items.map((i) => i.objectId).lastIndexOf(b18.id);
    const firstWall = items.findIndex((i) => i.objectId === w.id);
    expect(firstWall).toBeGreaterThan(lastBase);
    // Every dashed outline comes after every solid one.
    const firstDashed = items.findIndex((i) => i.dash === true);
    expect(items.slice(firstDashed).every((i) => i.dash === true)).toBe(true);
  });

  it('T2484, RNG30, DW24 and REF36 draw an outline with both diagonals', () => {
    for (const c of ['T2484', 'RNG30', 'DW24', 'REF36']) {
      const o = boxes(c)[0]!;
      const ls = lines(itemsOf(items, o.id));
      expect(ls, c).toHaveLength(6);
      expect(ls.every((l) => l.dash === undefined), c).toBe(true);
      const diagonals = ls.filter(isDiagonal);
      expect(diagonals, c).toHaveLength(2);
      const fp = cabinetPlanFootprint(o as never, model)!;
      const ends = diagonals.map((l) => [key(l.from), key(l.to)].sort().join(' ')).sort();
      expect(ends, c).toEqual(
        [
          [key(fp[0]), key(fp[2])].sort().join(' '),
          [key(fp[1]), key(fp[3])].sort().join(' '),
        ].sort(),
      );
    }
  });

  it('the REF36 stands 30" out from the east wall, 36" along it from 24 3/4" off the north inside end', () => {
    const ref = boxes('REF36')[0]!;
    const fp = cabinetPlanFootprint(ref as never, model)!;
    expect([...fp].map(key).sort()).toEqual(box(W - 30, D - 24.75 - 36, W, D - 24.75).sort());
  });

  it('base cabinets have no X and wall cabinets no diagonals', () => {
    for (const c of ['B18', 'SB36', 'W1830', 'W2430', 'W3615']) {
      for (const o of boxes(c)) expect(lines(itemsOf(items, o.id)).some(isDiagonal), c).toBe(false);
    }
  });

  it('counters are not drawn: every item is a hosted cabinet member', () => {
    const memberIds = new Set(
      model.filter((o) => o.type.startsWith('cabinet_') && o.type !== 'cabinet_run').map((o) => o.id),
    );
    expect(items.every((i) => memberIds.has(i.objectId))).toBe(true);
  });

  it('each item is on its cabinet\'s phase layer', () => {
    expect(items.every((i) => i.layer === 'new')).toBe(true);
  });

  it('a cabinet on another floor is not drawn', () => {
    expect(cabinetPlanItems(model, '00000000-0000-4000-8000-0000000000ff')).toEqual([]);
  });
});

describe('EZD-3039 AC-EZD-3039-2: the island at its run position and rotation', () => {
  const items = cabinetPlanItems(model, level);
  const island = model.find((o) => o.type === 'cabinet_run' && o.data.attributes.name === 'Island');
  const ids = island!.type === 'cabinet_run' ? island!.data.attributes.base : [];

  it('three solid outlines side by side, 72" x 24" in all', () => {
    expect(ids).toHaveLength(3);
    const x0 = 37.75;
    const y0 = D - 75.75 - 12;
    const widths = [24, 24, 24];
    let x = x0;
    ids.forEach((id, i) => {
      const ls = lines(itemsOf(items, id));
      expect(ls).toHaveLength(4);
      expect(ls.every((l) => l.dash === undefined && !isDiagonal(l))).toBe(true);
      expect(outlineCorners(ls)).toEqual(box(x, y0, x + widths[i]!, y0 + 24).sort());
      x += widths[i]!;
    });
    expect(x - x0).toBe(72);
  });

  it('a run-hosted box with no stored position takes its run start, axis and offset; a rotation turns it', () => {
    const first = model.find((o) => o.id === ids[0])!;
    if (first.type !== 'cabinet_box' || first.data.geometry === undefined) throw new Error('fixture');
    const noPlace = {
      ...first,
      data: { ...first.data, geometry: { host: first.data.geometry.host, offset: 24 } },
    } as ModelObject;
    const fp = cabinetPlanFootprint(noPlace as never, model)!;
    expect([...fp].map(key).sort()).toEqual(box(61.75, 81.75, 85.75, 105.75).sort());
    // Turned 90° about its centre (49 3/4", 93 3/4"): the width runs north, the front faces west.
    const turned = {
      ...first,
      data: { ...first.data, geometry: { ...first.data.geometry, rotation: 90 } },
    } as ModelObject;
    const t = cabinetPlanFootprint(turned as never, model)!;
    expect([...t].map(key).sort()).toEqual(box(37.75, 81.75, 61.75, 105.75).sort());
    // Back at the start is on the east side (the front's opposite), at the south end.
    expect(key(t[0])).toBe(key({ x: 61.75, y: 81.75 }));
  });
});

describe('EZD-3039 AC-EZD-3039-3: the cabinet layers', () => {
  // The plan draws only objects on a shown layer (EZD-3036), so a layer off is the model without its objects.
  const without = (layer: ModelLayer) =>
    cabinetPlanItems(
      model.filter((o) => modelLayerOf(stored.find((s) => s.id === o.id)!, stored) !== layer),
      level,
    );
  const all = cabinetPlanItems(model, level);
  const ids = (items: DrawingItem[]) => new Set(items.map((i) => i.objectId));
  const crossed = (items: DrawingItem[], id: string) => lines(itemsOf(items, id)).some(isDiagonal);

  it('Wall cabinets off removes only the dashed outlines, all of them', () => {
    const left = without('wall_cabinets');
    expect(left.some((i) => i.dash === true)).toBe(false);
    expect(left).toEqual(all.filter((i) => i.dash !== true));
  });

  it('Tall cabinets off removes only outlines with an X', () => {
    const left = without('tall_cabinets');
    const gone = [...ids(all)].filter((id) => !ids(left).has(id));
    expect(gone.map((id) => code(model.find((o) => o.id === id)!)).sort()).toEqual(['REF36', 'RNG30', 'T2484']);
    expect(gone.every((id) => crossed(all, id))).toBe(true);
    expect(left).toEqual(all.filter((i) => !gone.includes(i.objectId)));
  });
});

describe('EZD-3039 AC-EZD-3039-4: a demo cabinet and the pick footprint', () => {
  it('a demo-status cabinet draws on the demo layer', () => {
    const b18 = boxes('B18')[0]!;
    const demo = model.map((o) =>
      o.id === b18.id ? ({ ...o, data: { ...o.data, status: 'demo' } } as ModelObject) : o,
    );
    const items = cabinetPlanItems(demo, level);
    expect(itemsOf(items, b18.id).every((i) => i.layer === 'demo')).toBe(true);
    expect(items.filter((i) => i.objectId !== b18.id).every((i) => i.layer === 'new')).toBe(true);
  });

  it('the pick shape is the footprint quad with its area', () => {
    const fp = cabinetPlanFootprint(boxes('B18')[0]! as never, model)!;
    const shape = cabinetPlanPickShape(fp);
    expect(shape.kind).toBe('quad');
    expect(shape.area).toBe(18 * 24);
  });

  it('a wall-hosted cabinet whose wall is gone has no footprint', () => {
    const b18 = boxes('B18')[0]!;
    expect(cabinetPlanFootprint(b18 as never, model.filter((o) => o.type !== 'wall'))).toBeNull();
  });
});
