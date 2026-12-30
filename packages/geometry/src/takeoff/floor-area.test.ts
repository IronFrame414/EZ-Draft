// EZD-3098 (2.5D build spec "Takeoff > Finish and fixture quantities": "Floor area: inside area of each room",
// "Flooring: floor area less the footprint of base, tall, island and appliance-space cabinets"; "Acceptance tests >
// Expected results": floor area 171.3 SF, flooring less cabinets 123.4 SF; AC-EZD-3098-1 to -4;
// vault/build/assumptions/EZD-3098.md). Every expected number is worked by hand here, never from running the code.
//
// Sample kitchen: 145 1/2" x 169 1/2" inside = 24,662.25 sq in / 144 = 171.27 SF, 171.3 to the nearest 0.1. Its
// floor-standing boxes (EZD-3001 fixture widths x depths): north B18 432, RNG30 30 x 26 = 780, B18 432, DW24 576, SB36
// 864, B18 432; east REF36 36 x 30 = 1,080, T2484 576; island B24, DB24, B24 3 x 576 = 1,728; 6,900 sq in / 144 =
// 47.92 SF, 47.9. Flooring: 171.3 - 47.9 = 123.4 SF (the spec's figure).
//
// The 120" x 96" room: 11,520 sq in = 80.0 SF. A B24 24" deep: 576 sq in = 4.0 SF, so 10,944 sq in = 76.0 SF.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { parseStoredObject, type ModelObject, type Point } from '../schema';
import { takeoff } from './counts';
import { roomFinishTakeoff, roundTenth, type TakeoffSettings } from './takeoff';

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

const floorLines = (objects: readonly ModelObject[], scope?: 'all' | 'new') =>
  roomFinishTakeoff(objects, SETTINGS, scope === undefined ? {} : { scope }).filter(
    (l) => l.trade === 'flooring',
  );
const lineOf = (objects: readonly ModelObject[], item: string, roomId?: string) => {
  const found = floorLines(objects).filter(
    (l) => l.item === item && (roomId === undefined || l.roomId === roomId),
  );
  expect(found).toHaveLength(1);
  return found[0]!;
};

describe('EZD-3098 floor area and flooring', () => {
  it('AC-EZD-3098-1: the sample kitchen floor area line is 171.3 SF', () => {
    const objects = sample();
    const room = objects.find((o) => o.type === 'room')!;
    const l = lineOf(objects, 'floor_area');
    expect(l).toEqual({
      roomId: room.id,
      roomName: 'Kitchen',
      trade: 'flooring',
      item: 'floor_area',
      unit: 'SF',
      qty: 171.3,
      waste: null,
      total: 171.3,
      count: null,
      sourceIds: [room.id],
    });
  });

  it('AC-EZD-3098-2: the sample kitchen flooring is 123.4 SF, from the room and every floor-standing box', () => {
    const objects = sample();
    const room = objects.find((o) => o.type === 'room')!;
    const l = lineOf(objects, 'flooring');
    expect(l.qty).toBe(123.4);
    expect(l.total).toBe(123.4);
    expect(l.unit).toBe('SF');
    expect(l.waste).toBeNull();
    expect(l.count).toBeNull();
    expect(l.sourceIds[0]).toBe(room.id);
    const code = (id: string) => {
      const o = objects.find((x) => x.id.toLowerCase() === id.toLowerCase());
      return o?.type === 'cabinet_box' ? o.data.attributes.code : `not a box ${id}`;
    };
    // Base, appliance-space (RNG30, DW24, REF36), tall (T2484) and island boxes; no wall cabinet.
    expect(l.sourceIds.slice(1).map(code).sort()).toEqual(
      ['B18', 'RNG30', 'B18', 'DW24', 'SB36', 'B18', 'REF36', 'T2484', 'B24', 'DB24', 'B24'].sort(),
    );
    expect(new Set(l.sourceIds).size).toBe(l.sourceIds.length);
  });

  it('both lines come first in the room, and also in the whole takeoff', () => {
    const objects = sample();
    const all = takeoff(objects, SETTINGS);
    expect(all.slice(0, 2).map((l) => l.item)).toEqual(['floor_area', 'flooring']);
    expect(
      all.filter((l) => l.item === 'floor_area' || l.item === 'flooring').map((l) => l.qty),
    ).toEqual([171.3, 123.4]);
  });

  it('the new-work scope gives no floor lines for an Existing room (EZD-3097: Existing rooms only measure)', () => {
    expect(floorLines(sample(), 'new')).toEqual([]);
  });

  describe('hand-built rooms', () => {
    const base = sample();
    const LEVEL = base.find((o) => o.type === 'floor')!.id;
    const roomOf = base.find((o) => o.type === 'room')!;
    const id = (n: number) => `d0980000-0000-4000-8000-${String(n).padStart(12, '0')}`;
    // Thickness to the right of start -> end; a wall along y = 0 running +x has its body below, the room on its left.
    const wall = (n: number, start: Point, end: Point): ModelObject => ({
      id: id(n),
      type: 'wall',
      data: {
        geometry: { start, end },
        status: 'existing',
        level: LEVEL,
        attributes: {
          thickness: 4.5,
          thicknessSide: 'right',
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
    });
    const room = (n: number, name: string, x0: number, x1: number): ModelObject =>
      ({
        ...roomOf,
        id: id(n),
        data: {
          ...roomOf.data,
          level: LEVEL,
          geometry: {
            boundary: [
              { x: x0, y: 0 },
              { x: x1, y: 0 },
              { x: x1, y: 96 },
              { x: x0, y: 96 },
            ],
          },
          attributes: { ...(roomOf.data as { attributes: object }).attributes, name },
        },
      }) as ModelObject;
    const box = (
      n: number,
      wallId: string,
      offset: number,
      b: { code: string; width: number; depth: number; height: number; wall?: boolean },
      status: 'new' | 'existing' | 'demo' = 'new',
    ): ModelObject =>
      ({
        id: id(n),
        type: 'cabinet_box',
        data: {
          geometry: { host: { kind: 'wall', wallId, side: 'left' }, offset },
          status,
          level: LEVEL,
          attributes: {
            code: b.code,
            boxType: b.wall === true ? 'wall' : 'base',
            width: b.width,
            depth: b.depth,
            height: b.height,
            faceLayout: 'door_1',
            hingeSide: 'left',
            finishedEnds: 'none',
            catalogItemId: null,
            finish: null,
            group: b.wall === true ? 'wall' : 'base',
            counter: b.wall !== true,
          },
        },
      }) as ModelObject;
    const run = (n: number, wallId: string, baseIds: string[], upperIds: string[]): ModelObject =>
      ({
        id: id(n),
        type: 'cabinet_run',
        data: {
          geometry: { hostWallId: wallId, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
          level: LEVEL,
          attributes: { name: 'Back wall', base: baseIds, upper: upperIds },
        },
      }) as ModelObject;
    const floor = { id: LEVEL, type: 'floor', data: { name: 'Floor 1', order: 1 } } as ModelObject;
    const B24 = { code: 'B24', width: 24, depth: 24, height: 34.5 };
    const B18 = { code: 'B18', width: 18, depth: 24, height: 34.5 };
    const W3030 = { code: 'W3030', width: 30, depth: 12, height: 30, wall: true };

    // A 120" x 96" room, walls on its inside faces (bodies outside).
    const BACK = wall(1, { x: 0, y: 0 }, { x: 120, y: 0 });
    const shell = [
      floor,
      BACK,
      wall(2, { x: 120, y: 0 }, { x: 120, y: 96 }),
      wall(3, { x: 120, y: 96 }, { x: 0, y: 96 }),
      wall(4, { x: 0, y: 96 }, { x: 0, y: 0 }),
      room(5, 'Kitchen', 0, 120),
    ];

    it('AC-EZD-3098-3: a 120" x 96" room with a B24 is 76.0 SF; a W3030 over it leaves 76.0; the B24 Demo gives 80.0', () => {
      const one = [...shell, box(11, BACK.id, 0, B24), run(10, BACK.id, [id(11)], [])];
      expect(lineOf(one, 'floor_area').qty).toBe(80);
      expect(lineOf(one, 'flooring').qty).toBe(76);
      expect(lineOf(one, 'flooring').sourceIds).toEqual([id(5), id(11)]);

      const withWall = [
        ...shell,
        box(11, BACK.id, 0, B24),
        box(12, BACK.id, 0, W3030),
        run(10, BACK.id, [id(11)], [id(12)]),
      ];
      expect(lineOf(withWall, 'flooring').qty).toBe(76);
      expect(lineOf(withWall, 'flooring').sourceIds).toEqual([id(5), id(11)]);

      const demo = [...shell, box(11, BACK.id, 0, B24, 'demo'), run(10, BACK.id, [id(11)], [])];
      expect(lineOf(demo, 'floor_area').qty).toBe(80);
      expect(lineOf(demo, 'flooring').qty).toBe(80);
      expect(lineOf(demo, 'flooring').sourceIds).toEqual([id(5)]);
    });

    it('an Existing box still takes its footprint off in the all scope', () => {
      const existing = [
        ...shell,
        box(11, BACK.id, 0, B24, 'existing'),
        run(10, BACK.id, [id(11)], []),
      ];
      expect(lineOf(existing, 'flooring').qty).toBe(76);
    });

    it('AC-EZD-3098-4: a cabinet standing in another room takes nothing off this room', () => {
      // Two rooms split a 144" x 96" floor at x = 36: West 36 x 96 = 3,456 sq in = 24.0 SF; East 108 x 96 = 10,368
      // sq in = 72.0 SF. A B18 hosted at offset 40 on the back wall spans x 40-58; its middle x 49 is in East, so
      // East is 72.0 - 3.0 (432 sq in) = 69.0 SF and West stays 24.0 SF.
      const back = wall(21, { x: 0, y: 0 }, { x: 144, y: 0 });
      const model = [
        floor,
        back,
        wall(22, { x: 0, y: 96 }, { x: 0, y: 0 }),
        wall(23, { x: 144, y: 0 }, { x: 144, y: 96 }),
        room(24, 'West', 0, 36),
        room(25, 'East', 36, 144),
        box(31, back.id, 40, B18),
        run(30, back.id, [id(31)], []),
      ];
      expect(lineOf(model, 'floor_area', id(24)).qty).toBe(24);
      expect(lineOf(model, 'flooring', id(24)).qty).toBe(24);
      expect(lineOf(model, 'flooring', id(24)).sourceIds).toEqual([id(24)]);
      expect(lineOf(model, 'floor_area', id(25)).qty).toBe(72);
      expect(lineOf(model, 'flooring', id(25)).qty).toBe(69);
      expect(lineOf(model, 'flooring', id(25)).sourceIds).toEqual([id(25), id(31)]);
    });
  });

  it('rounds to the nearest 0.1 (ticket: 331.72 gives 331.7, 25.33 gives 25.3)', () => {
    expect(roundTenth(47_768 / 144)).toBe(331.7);
    expect(roundTenth(304 / 12)).toBe(25.3);
    expect(roundTenth(24_662.25 / 144)).toBe(171.3);
    expect(roundTenth(0.25)).toBe(0.3);
    expect(roundTenth(0.04)).toBe(0);
  });
});
