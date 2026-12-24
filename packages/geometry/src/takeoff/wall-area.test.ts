// EZD-3099 (2.5D build spec "Takeoff > Finish and fixture quantities": "Wall area, gross: inside length x height for
// each non-demo wall face", "Openings: width x height of each opening", "Drywall and paint, net: gross wall area less
// openings"; "Acceptance tests > Expected results": 360.0, 28.3 and 331.7 SF; AC-EZD-3099-1 to -4;
// vault/build/assumptions/EZD-3099.md). Every expected number is worked by hand here, never from running the code.
//
// Sample kitchen: inside perimeter 2 x (145 1/2 + 169 1/2) = 630", less the 90" demo part of the south wall = 540";
// x 96" = 51,840 sq in / 144 = 360.0 SF. Openings: door 32 x 80 = 2,560 + window 36 x 42 = 1,512 = 4,072 sq in / 144 =
// 28.28, 28.3 SF. Net: 51,840 - 4,072 = 47,768 sq in / 144 = 331.72, 331.7 SF (to the nearest 0.1).
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject, type Point } from '../schema';
import { roomFinishTakeoff, type TakeoffSettings } from './takeoff';

const SETTINGS: TakeoffSettings = {
  waste: { tile: 10, drywall: 10, paint: 5, trim: 10 },
  pattern: { straight: 0, diagonal: 2, herringbone: 5 },
  tileBoxSqFt: 10,
  drywallSheetSqFt: 32,
  paintCoats: 2,
  paintSqFtPerGallon: 350,
};

const sample = (): ModelObject[] =>
  sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });

const WALL_ITEMS = ['wall_gross', 'openings', 'wall_net'];
const wallLines = (objects: readonly ModelObject[], scope?: 'all' | 'new') =>
  roomFinishTakeoff(objects, SETTINGS, scope === undefined ? {} : { scope }).filter((l) =>
    WALL_ITEMS.includes(l.item),
  );
const qtyOf = (objects: readonly ModelObject[], item: string, roomId?: string) => {
  const found = wallLines(objects).filter(
    (l) => l.item === item && (roomId === undefined || l.roomId === roomId),
  );
  expect(found).toHaveLength(1);
  return found[0]!;
};

type Of<T extends ModelObject['type']> = Extract<ModelObject, { type: T }>;
const byKind = (objects: readonly ModelObject[], kind: string) =>
  objects.find((o) => o.type === 'opening' && o.data.attributes.kind === kind) as Of<'opening'>;
const walls = (objects: readonly ModelObject[]) =>
  objects.filter((o): o is Of<'wall'> => o.type === 'wall');

describe('EZD-3099 sample kitchen wall lines', () => {
  it('AC-EZD-3099-1: gross wall area is 360.0 SF, from the four kept walls only', () => {
    const objects = sample();
    const room = objects.find((o) => o.type === 'room')!;
    const l = qtyOf(objects, 'wall_gross');
    expect(l).toEqual({
      roomId: room.id,
      roomName: 'Kitchen',
      trade: 'drywall',
      item: 'wall_gross',
      unit: 'SF',
      qty: 360,
      waste: null,
      total: 360,
      count: null,
      sourceIds: expect.any(Array) as unknown as string[],
    });
    const kept = walls(objects)
      .filter((w) => w.data.status !== 'demo')
      .map((w) => w.id);
    const demo = walls(objects).find((w) => w.data.status === 'demo')!;
    expect(l.sourceIds[0]).toBe(room.id);
    expect([...l.sourceIds.slice(1)].sort()).toEqual([...kept].sort());
    expect(l.sourceIds).not.toContain(demo.id);
  });

  it('AC-EZD-3099-2: openings are 28.3 SF, the door and the window', () => {
    const objects = sample();
    const l = qtyOf(objects, 'openings');
    expect(l).toMatchObject({
      trade: 'drywall',
      unit: 'SF',
      qty: 28.3,
      total: 28.3,
      waste: null,
      count: null,
    });
    expect([...l.sourceIds.slice(1)].sort()).toEqual(
      [byKind(objects, 'door').id, byKind(objects, 'window').id].sort(),
    );
  });

  it('AC-EZD-3099-3: net drywall and paint is 331.7 SF (47,768 sq in, to the nearest 0.1, not up)', () => {
    const objects = sample();
    const l = qtyOf(objects, 'wall_net');
    expect(l).toMatchObject({
      trade: 'drywall',
      unit: 'SF',
      qty: 331.7,
      total: 331.7,
      waste: null,
      count: null,
    });
  });

  it('the three lines follow floor area and flooring, in the spec table order', () => {
    const items = roomFinishTakeoff(sample(), SETTINGS).map((l) => l.item);
    // EZD-3103: the spec table's Ceiling row sits between Flooring and Wall area, gross.
    expect(items.slice(0, 6)).toEqual([
      'floor_area',
      'flooring',
      'ceiling_area',
      'wall_gross',
      'openings',
      'wall_net',
    ]);
  });

  it('AC-EZD-3099-4: a Demo door on a kept wall is not deducted', () => {
    // Only the window: 1,512 sq in = 10.5 SF; net 51,840 - 1,512 = 50,328 sq in = 349.5 SF; gross unchanged.
    const objects = sample().map((o) =>
      o.type === 'opening' && o.data.attributes.kind === 'door'
        ? ({ ...o, data: { ...o.data, status: 'demo' } } as ModelObject)
        : o,
    );
    expect(qtyOf(objects, 'wall_gross').qty).toBe(360);
    expect(qtyOf(objects, 'openings').qty).toBe(10.5);
    expect(qtyOf(objects, 'openings').sourceIds).not.toContain(byKind(objects, 'door').id);
    expect(qtyOf(objects, 'wall_net').qty).toBe(349.5);
  });

  it('AC-EZD-3099-4: an opening on the demo wall is not in the openings line', () => {
    const base = sample();
    const demo = walls(base).find((w) => w.data.status === 'demo')!;
    const window = byKind(base, 'window');
    const onDemo: ModelObject = {
      ...window,
      id: '5a3d0000-0000-4000-8000-000000000ff1',
      data: {
        ...window.data,
        geometry: { center: { x: 45, y: 0 }, hostWallId: demo.id, axis: null, offset: 45 },
      },
    };
    const objects = [...base, onDemo];
    expect(qtyOf(objects, 'openings').qty).toBe(28.3);
    expect(qtyOf(objects, 'openings').sourceIds).not.toContain(onDemo.id);
    expect(qtyOf(objects, 'wall_gross').qty).toBe(360);
    expect(qtyOf(objects, 'wall_net').qty).toBe(331.7);
  });

  it('the new-work scope gives no wall lines for the Existing kitchen', () => {
    expect(wallLines(sample(), 'new')).toEqual([]);
  });
});

describe('EZD-3099 two rooms on one partition', () => {
  const LEVEL = 'd0990000-0000-4000-8000-000000000001';
  const id = (n: number) => `d0990000-0000-4000-8000-${String(n).padStart(12, '0')}`;
  const floor = { id: LEVEL, type: 'floor', data: { name: 'Floor 1', order: 1 } } as ModelObject;
  // A centred 4 1/2" partition on x = 122.25, 96" long and 96" high: its faces are x = 120 and x = 124.5.
  const partition = {
    id: id(2),
    type: 'wall',
    data: {
      geometry: { start: { x: 122.25, y: 0 }, end: { x: 122.25, y: 96 } },
      status: 'existing',
      level: LEVEL,
      attributes: {
        thickness: 4.5,
        thicknessSide: 'center',
        height: 96,
        topCutToCeiling: false,
        bearing: false,
        layers: [
          { material: 'drywall', thickness: 0.5 },
          { material: 'stud', thickness: 3.5 },
          { material: 'drywall', thickness: 0.5 },
        ],
      },
    },
  } as ModelObject;
  const room = (n: number, name: string, x0: number, x1: number): ModelObject => {
    const kitchen = sample().find((o) => o.type === 'room')!;
    return {
      ...kitchen,
      id: id(n),
      data: {
        ...kitchen.data,
        level: LEVEL,
        geometry: {
          boundary: [
            { x: x0, y: 0 },
            { x: x1, y: 0 },
            { x: x1, y: 96 },
            { x: x0, y: 96 },
          ] satisfies Point[],
        },
        attributes: { ...(kitchen.data as { attributes: object }).attributes, name },
      },
    } as ModelObject;
  };
  const opening = (
    n: number,
    kind: 'door' | 'cased_opening',
    width: number,
    height: number,
  ): ModelObject =>
    ({
      id: id(n),
      type: 'opening',
      data: {
        geometry: { center: { x: 122.25, y: 48 }, hostWallId: id(2), axis: null, offset: 48 },
        status: 'existing',
        level: LEVEL,
        attributes: {
          kind,
          width,
          height,
          roughOpening: { width: width + 2, height: height + 2 },
          sillHeight: 0,
          swing: kind === 'door' ? 'left' : null,
          hand: kind === 'door' ? 'left' : null,
          impactRating: 'not_rated',
          shutterType: null,
          roughOpeningMode: 'typed',
        },
      },
    }) as ModelObject;
  const A = id(5);
  const B = id(6);
  const shell = [floor, partition, room(5, 'Den', 0, 120), room(6, 'Office', 124.5, 244.5)];

  it('each room counts its own face of the shared wall: 96 x 96 = 9,216 sq in = 64.0 SF each', () => {
    expect(qtyOf(shell, 'wall_gross', A)).toMatchObject({ qty: 64, sourceIds: [A, id(2)] });
    expect(qtyOf(shell, 'wall_gross', B)).toMatchObject({ qty: 64, sourceIds: [B, id(2)] });
    expect(qtyOf(shell, 'openings', A).qty).toBe(0);
    expect(qtyOf(shell, 'wall_net', A).qty).toBe(64);
  });

  it('a door under 20 SF comes off both faces: 32 x 80 = 2,560 sq in = 17.8 SF; net 6,656 = 46.2 SF', () => {
    const objects = [...shell, opening(7, 'door', 32, 80)];
    for (const r of [A, B]) {
      expect(qtyOf(objects, 'openings', r)).toMatchObject({ qty: 17.8, sourceIds: [r, id(7)] });
      expect(qtyOf(objects, 'wall_net', r).qty).toBe(46.2);
    }
  });

  it('a cased opening is deducted: 36 x 80 = 2,880 sq in = 20.0 SF; net 6,336 = 44.0 SF', () => {
    const objects = [...shell, opening(8, 'cased_opening', 36, 80)];
    expect(qtyOf(objects, 'openings', A).qty).toBe(20);
    expect(qtyOf(objects, 'wall_net', A).qty).toBe(44);
  });
});
