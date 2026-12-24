// EZD-3103 (2.5D build spec "Takeoff > Finish and fixture quantities": "Ceiling: floor area; vaulted ceilings use
// their sloped area"; AC-EZD-3103-1 to -3; vault/build/assumptions/EZD-3103.md). Every expected number is worked by
// hand here, never from running the code.
//
// Sample kitchen (flat ceiling): 145 1/2" x 169 1/2" inside = 24,662.25 sq in / 144 = 171.27 SF, 171.3 to the nearest
// 0.1 (the spec's floor area, EZD-3098).
//
// The 120" x 96" room, walls 96" high: floor 11,520 sq in = 80.0 SF. Vaulted with the ridge along the middle of its
// 120" length (y = 48) at 132": each side runs 48" and rises 132 - 96 = 36", so its slope is sqrt(48^2 + 36^2) = 60"
// (3-4-5); 2 x 60 x 120 = 14,400 sq in / 144 = 100.0 SF. A tray or a soffit keeps the floor area, 80.0 SF.
// A single slope with its ridge on the y = 96 edge at 132": one side runs 96" and rises 36", slope sqrt(96^2 + 36^2)
// = sqrt(10,512) = 102.53"; 102.53 x 120 = 12,303.4 sq in / 144 = 85.44 SF, 85.4.
import { describe, expect, it } from 'vitest';
import * as geometry from '../index';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { chain, roomObj, uid } from '../rooms/test-utils/fixtures';
import { parseStoredObject, type CeilingType, type ModelObject, type Point } from '../schema';
import { ceilingAreaSqIn } from '../ceiling/area';
import { takeoff } from './counts';
import { roomFinishTakeoff, type TakeoffSettings } from './takeoff';

const SETTINGS: TakeoffSettings & { countertopWaste: number; wireSlack: number } = {
  waste: { tile: 10, drywall: 10, paint: 5, trim: 10 },
  pattern: { straight: 0, diagonal: 2, herringbone: 5 },
  tileBoxSqFt: 10,
  drywallSheetSqFt: 32,
  paintCoats: 2,
  paintSqFtPerGallon: 350,
  countertopWaste: 10,
  wireSlack: 15,
};

const sample = (): ModelObject[] =>
  sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });

const LEVEL = '11111111-1111-4111-8111-111111111111';
const ROOM = uid(3103);
const BOX: Point[] = [
  { x: 0, y: 0 },
  { x: 120, y: 0 },
  { x: 120, y: 96 },
  { x: 0, y: 96 },
];
const walls = (): ModelObject[] =>
  chain(1, BOX, 'right', LEVEL).map((w) => {
    w.data.attributes.height = 96;
    return w;
  });

function room(
  type: CeilingType | null = null,
  ridge: { start: Point; end: Point; height: number } | null = null,
): ModelObject {
  const r = roomObj(ROOM, BOX, 'Den', LEVEL);
  r.data.attributes.ceilingType = type;
  r.data.attributes.ceiling =
    ridge === null
      ? null
      : { heightsBy: 'pitch', wallHeights: [], pointHeights: [], pitch: 9, ridge };
  return r;
}
const MIDDLE_RIDGE = { start: { x: 0, y: 48 }, end: { x: 120, y: 48 }, height: 132 };

const soffit = (): ModelObject =>
  ({
    id: uid(40),
    type: 'soffit',
    data: {
      geometry: {
        boundary: [
          { x: 0, y: 0 },
          { x: 120, y: 0 },
          { x: 120, y: 24 },
          { x: 0, y: 24 },
        ],
      },
      status: 'new',
      level: LEVEL,
      attributes: { dropHeight: 12 },
    },
  }) as unknown as ModelObject;
const tray = (): ModelObject =>
  ({
    id: uid(41),
    type: 'ceiling_shape',
    data: {
      geometry: {
        roomId: ROOM,
        boundary: [
          { x: 12, y: 12 },
          { x: 108, y: 12 },
          { x: 108, y: 84 },
          { x: 12, y: 84 },
        ],
      },
      status: 'new',
      level: LEVEL,
      attributes: { kind: 'tray', depth: 10 },
    },
  }) as unknown as ModelObject;

const linesOf = (objects: readonly ModelObject[], item: string, scope?: 'all' | 'new') =>
  roomFinishTakeoff(objects, SETTINGS, scope === undefined ? {} : { scope }).filter(
    (l) => l.item === item,
  );
const one = (objects: readonly ModelObject[], item: string) => {
  const found = linesOf(objects, item);
  expect(found).toHaveLength(1);
  return found[0]!;
};

describe('EZD-3103 ceiling area', () => {
  it('ceilingAreaSqIn is exported from the package', () => {
    expect(geometry.ceilingAreaSqIn).toBe(ceilingAreaSqIn);
  });

  it('AC-EZD-3103-1: the sample kitchen (flat ceiling) ceiling line is 171.3 SF', () => {
    const objects = sample();
    const r = objects.find((o) => o.type === 'room')!;
    expect(one(objects, 'ceiling_area')).toEqual({
      roomId: r.id,
      roomName: 'Kitchen',
      trade: 'ceiling',
      item: 'ceiling_area',
      unit: 'SF',
      qty: 171.3,
      waste: null,
      total: 171.3,
      count: null,
      sourceIds: [r.id],
    });
    expect(one(objects, 'paint_ceiling').qty).toBe(171.3);
  });

  it('the ceiling line comes after floor area and flooring, before the wall lines', () => {
    const items = takeoff(sample(), SETTINGS).map((l) => l.item);
    expect(items.slice(0, 4)).toEqual(['floor_area', 'flooring', 'ceiling_area', 'wall_gross']);
  });

  it('AC-EZD-3103-2: a 120" x 96" room vaulted along the middle of its length, 96" to 132", is 100.0 SF', () => {
    const r = room('vaulted', MIDDLE_RIDGE);
    const objects = [...walls(), r];
    expect(ceilingAreaSqIn(r as never, objects)).toBeCloseTo(14_400, 6);
    expect(one(objects, 'ceiling_area').qty).toBe(100);
    expect(one(objects, 'paint_ceiling').qty).toBe(100);
    expect(one(objects, 'floor_area').qty).toBe(80);
  });

  it('a single slope with its ridge on an edge uses its one sloped plane: 85.4 SF', () => {
    const r = room('single_slope', { start: { x: 0, y: 96 }, end: { x: 120, y: 96 }, height: 132 });
    const objects = [...walls(), r];
    expect(one(objects, 'ceiling_area').qty).toBe(85.4);
    // Paint ceiling takes the same area to the nearest 0.1 (up would give 85.5): with 5% waste 85.44 x 1.05 = 89.71,
    // 89.7 (up: 89.8); 2 coats at 350 SF per gallon is 175 SF per gallon, 89.71 / 175 = 0.51, 1 gallon.
    const paint = one(objects, 'paint_ceiling');
    expect(paint.qty).toBe(85.4);
    expect(paint.total).toBe(89.7);
    expect(paint.count).toEqual({ unit: 'gallons', value: 1 });
  });

  it('a vaulted type with no ridge, or a ridge no higher than the walls, is the floor area', () => {
    expect(one([...walls(), room('vaulted')], 'ceiling_area').qty).toBe(80);
    const level = { ...MIDDLE_RIDGE, height: 96 };
    expect(one([...walls(), room('vaulted', level)], 'ceiling_area').qty).toBe(80);
  });

  it('AC-EZD-3103-3: the same room with a tray or a soffit is 80.0 SF, and paint ceiling equals it', () => {
    const cases: ModelObject[][] = [
      [...walls(), room('tray')],
      [...walls(), room(), tray()],
      [...walls(), room(), soffit()],
    ];
    for (const objects of cases) {
      const c = one(objects, 'ceiling_area');
      expect(c.qty).toBe(80);
      expect(one(objects, 'paint_ceiling').qty).toBe(c.qty);
    }
  });

  it('the new-work scope gives no ceiling line for an Existing room; all scope gives one', () => {
    const objects = [...walls(), room('vaulted', MIDDLE_RIDGE)];
    expect(linesOf(objects, 'ceiling_area', 'new')).toEqual([]);
    expect(linesOf(objects, 'ceiling_area', 'all')).toHaveLength(1);
  });

  it('a Demo room gives no ceiling line', () => {
    const r = roomObj(ROOM, BOX, 'Den', LEVEL);
    r.data.status = 'demo';
    expect(linesOf([...walls(), r], 'ceiling_area')).toEqual([]);
  });
});
