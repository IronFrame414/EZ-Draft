// EZD-3020 (2.5D build spec "Geometry and height rules > Cabinet placement on a wall", bullets 2 and 3; AC-EZD-3020-1
// to -4). Expected values are the ACs': the click is the cabinet's centre, so a 24" cabinet clicked at 35 is first 23 to
// 47; edges within 8" of a neighbour's edge or the wall's inside end meet it; an overlap moves to the nearest free side.
// The sample kitchen's north wall is 145 1/2" inside; its floor zone is 0 to 144 (EZD-3019) and its upper row is W1830
// 0-18, W1830 48-66, W2430 66-90, W1830 126-144, so the upper zone is free 18 to 48 over RNG30 (18-48).
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel } from '../fixtures/sample-kitchen';
import { parseStoredObject, type CabinetGroup, type ModelObject } from '../schema';
import { createWallData, type WallObject } from '../walls/wall';
import { CABINET_PLACEMENT_MESSAGE_KEYS, placeCabinetOnWall } from './placement';
import type { CabinetRunMember } from './run';

const LEVEL = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
const WALL = 'aaf876ba-3f51-4bdc-a79b-74af4fe95f45';
let n = 0;
const nextId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const wall = (length = 145.5): WallObject => {
  const made = createWallData({
    start: { x: 0, y: 0 },
    end: { x: length, y: 0 },
    level: LEVEL,
    thicknessSide: 'right',
  });
  if (!made.ok) throw new Error('wall');
  return { id: WALL, type: 'wall', data: made.data };
};

const box = (
  code: string,
  width: number,
  height: number,
  group: CabinetGroup,
  offset: number,
): CabinetRunMember => ({
  id: nextId(),
  type: 'cabinet_box',
  data: {
    geometry: { host: { kind: 'wall', wallId: WALL, side: 'left' }, offset },
    status: 'new',
    level: LEVEL,
    attributes: {
      code,
      boxType: group === 'wall' ? 'wall' : group === 'tall' ? 'tall' : 'base',
      width,
      depth: group === 'wall' ? 12 : 24,
      height,
      faceLayout: 'door_1',
      hingeSide: 'left',
      finishedEnds: 'none',
      catalogItemId: null,
      finish: null,
      group,
      counter: group === 'base',
    },
  },
});

const B18 = (offset: number) => box('B18', 18, 34.5, 'base', offset);

const place = (
  objects: ModelObject[],
  clickOffset: number,
  width = 24,
  group: CabinetGroup = 'base',
  boxHeight = 34.5,
) =>
  placeCabinetOnWall({ objects, wallId: WALL, side: 'left', group, width, boxHeight, clickOffset });

describe('EZD-3020 placeCabinetOnWall: snap within 8"', () => {
  it('AC-EZD-3020-1: clicked at 35 (23 to 47, 5" from the B18) it lands at 18 to 42', () => {
    expect(place([wall(), B18(0)], 35)).toEqual({ ok: true, offset: 18, snapped: true });
  });

  it('AC-EZD-3020-1: clicked at 60 (48 to 72, 30" away) it stays at 48 to 72', () => {
    expect(place([wall(), B18(0)], 60)).toEqual({ ok: true, offset: 48, snapped: false });
  });

  it('AC-EZD-3020-2: on an empty wall, clicked at 130 (118 to 142, 3 1/2" from the end) it lands at 121 1/2 to 145 1/2', () => {
    expect(place([wall()], 130)).toEqual({ ok: true, offset: 121.5, snapped: true });
  });

  it("a click past the wall's end is clamped to its inside length", () => {
    expect(place([wall()], 150)).toEqual({ ok: true, offset: 121.5, snapped: false });
    expect(place([wall()], 2)).toEqual({ ok: true, offset: 0, snapped: false });
  });

  it('a cabinet in the other zone is not a snap target: a wall cabinet near a B18 stays put', () => {
    expect(place([wall(), B18(0)], 35, 24, 'wall', 30)).toEqual({
      ok: true,
      offset: 23,
      snapped: false,
    });
  });
});

describe("EZD-3020 placeCabinetOnWall: the face's own inside end", () => {
  it('a corner wall on the far face stops it 4 1/2" short, so a 24" clicked at 125 snaps to 117 to 141', () => {
    // The wall's right face (its thickness side, y 0 to -4 1/2) meets a 4 1/2" wall running south from its end with
    // its thickness to the west (x 141 to 145 1/2), so that face ends at 145 1/2 - 4 1/2 = 141 (walls/frame.ts).
    const made = createWallData({
      start: { x: 145.5, y: 0 },
      end: { x: 145.5, y: -100 },
      level: LEVEL,
      thicknessSide: 'right',
    });
    if (!made.ok) throw new Error('wall');
    const corner: WallObject = { id: nextId(), type: 'wall', data: made.data };
    const objects = [wall(), corner];
    const right = (clickOffset: number) =>
      placeCabinetOnWall({
        objects,
        wallId: WALL,
        side: 'right',
        group: 'base',
        width: 24,
        boxHeight: 34.5,
        clickOffset,
      });
    expect(right(125)).toEqual({ ok: true, offset: 117, snapped: true });
    // The room face (the wall's line) still runs to 145 1/2.
    expect(place(objects, 130)).toEqual({ ok: true, offset: 121.5, snapped: true });
  });
});

describe('EZD-3020 placeCabinetOnWall: nearest free side', () => {
  it('AC-EZD-3020-3: clicked at 20 (8 to 32, overlapping the B18) it lands on the free side at 18 to 42', () => {
    expect(place([wall(), B18(0)], 20)).toEqual({ ok: true, offset: 18, snapped: true });
  });

  it('an overlap moves to whichever side of the cabinet is nearer', () => {
    // B18 at 60 to 78; a 24" clicked at 70 is 58 to 82: its left side (36) is 22 away, its right (78) 20, so it goes
    // right, to 78 to 102.
    expect(place([wall(), B18(60)], 70)).toEqual({ ok: true, offset: 78, snapped: true });
    // Clicked at 64 (52 to 76): left 36 is 16 away, right 78 is 26 away, so it goes left, to 36 to 60.
    expect(place([wall(), B18(60)], 64)).toEqual({ ok: true, offset: 36, snapped: true });
  });

  it('a gap too narrow is passed over for the next one wide enough', () => {
    // B18s at 0 and 38 leave 18 to 38 (20" wide); a 24" clicked at 28 goes to the next gap, 56 to 80.
    expect(place([wall(), B18(0), B18(38)], 28)).toEqual({ ok: true, offset: 56, snapped: true });
  });

  it("is refused with 'no_room' when the wall is shorter than the cabinet", () => {
    expect(place([wall(20)], 10)).toEqual({ ok: false, reason: 'no_room' });
  });

  it("is refused with 'no_wall' when the wall is not in the model", () => {
    expect(place([B18(0)], 35)).toEqual({ ok: false, reason: 'no_wall' });
  });

  it('a tall cabinet keeps clear of a wall cabinet it reaches, and a wall cabinet of a tall one', () => {
    const w = box('W1830', 18, 30, 'wall', 0); // 54 to 84
    expect(place([wall(), w], 10, 24, 'tall', 84)).toEqual({ ok: true, offset: 18, snapped: true });
    expect(place([wall(), w], 10, 24, 'tall', 48)).toEqual({ ok: true, offset: 0, snapped: false });
    const t = box('T2484', 24, 84, 'tall', 0);
    expect(place([wall(), t], 10, 18, 'wall', 30)).toEqual({ ok: true, offset: 24, snapped: true });
  });
});

describe('EZD-3020 the sample kitchen north wall', () => {
  const objects = sampleKitchenModel().map((o) => {
    const r = parseStoredObject(o);
    if (!r.ok) throw new Error(`${o.id} ${o.type}`);
    return r.object;
  });
  const north = (objects.find(
    (o) => o.type === 'cabinet_run' && o.data.attributes.name === 'North wall',
  ) as Extract<ModelObject, { type: 'cabinet_run' }>)!.data.geometry.hostWallId!;
  const at = (group: CabinetGroup, width: number, boxHeight: number, clickOffset: number) =>
    placeCabinetOnWall({
      objects,
      wallId: north,
      side: 'right',
      group,
      width,
      boxHeight,
      clickOffset,
    });

  it('AC-EZD-3020-4: a 24" base cabinet is refused with \'no_room\' (floor zone 0 to 144, 1 1/2" free)', () => {
    expect(at('base', 24, 34.5, 100)).toEqual({ ok: false, reason: 'no_room' });
  });

  it('AC-EZD-3020-4: a 30" wall cabinet clicked over RNG30 (18 to 48) is placed there', () => {
    expect(at('wall', 30, 30, 33)).toEqual({ ok: true, offset: 18, snapped: false });
  });
});

describe('EZD-3020 refusal message keys', () => {
  it('names an office.cabinets.placement key for each refusal', () => {
    expect(CABINET_PLACEMENT_MESSAGE_KEYS).toEqual({
      no_room: 'office.cabinets.placement.no_room',
      no_wall: 'office.cabinets.placement.no_wall',
    });
  });
});
