// EZD-624 (vault/build/assumptions/EZD-624.md Settled row 1): the plan geometry of M-004 and M-005. Numbers from the
// catalog's check text: M-004 30 x 30 in. working space; M-005 3 in. at sides and back; M-050 the 4 in. duct against a
// 2x4's 3.5 in. stud (catalog note). Model inches, y up.
import { describe, expect, it } from 'vitest';
import type { ModelObject, Point } from '../../../schema';
import { F1, roomObj, uid, wallObj } from '../../../rooms/test-utils/fixtures';
import { roomClearances, studDepth, wallPieces, workingSpace, workingSpaceBlockers } from '.';

const AH = uid(1);
// An air handler 24 x 24 at (60, 60), width along x; its back is +y, so it faces -y: its front face is y = 48 and the
// working space x 45 to 75, y 18 to 48.
const unit = (o: { status?: string; at?: Point } = {}) =>
  ({
    id: AH,
    type: 'hvac',
    data: {
      geometry: { center: o.at ?? { x: 60, y: 60 }, axis: { x: 1, y: 0 } },
      status: o.status ?? 'new',
      level: F1,
      attributes: { kind: 'air_handler', width: 24, depth: 24 },
    },
  }) as unknown as Extract<ModelObject, { type: 'hvac' }>;
type UnitObject = ReturnType<typeof unit>;
const fixture = (n: number, kind: string, at: Point, status = 'new') =>
  ({
    id: uid(n),
    type: 'fixture',
    data: { geometry: { center: at, axis: { x: 1, y: 0 } }, status, level: F1, attributes: { kind, width: 20, depth: 20 } },
  }) as unknown as ModelObject;
const door = (n: number, wallId: string, at: Point, width: number) =>
  ({
    id: uid(n),
    type: 'opening',
    data: {
      geometry: { center: at, hostWallId: wallId, axis: null },
      status: 'existing',
      level: F1,
      attributes: { kind: 'door', width, height: 80 },
    },
  }) as unknown as ModelObject;
const baseRun = (start: Point): ModelObject[] => [
  {
    id: uid(60),
    type: 'cabinet_run',
    data: {
      geometry: { hostWallId: null, start, axis: { x: 1, y: 0 } },
      level: F1,
      attributes: { name: 'Run', base: [uid(61)], upper: [] },
    },
  } as unknown as ModelObject,
  {
    id: uid(61),
    type: 'cabinet_box',
    data: {
      status: 'new',
      level: F1,
      attributes: {
        code: 'B30', boxType: 'base', width: 30, depth: 24, height: 34.5, faceLayout: 'door_1',
        hingeSide: 'left', finishedEnds: 'none', catalogItemId: null, finish: null,
      },
    },
  } as unknown as ModelObject,
];

describe('EZD-624 M-004 working space', () => {
  it('is 30 in. wide, centered on the unit, and 30 in. deep from its front face', () => {
    expect(workingSpace(unit())).toEqual([
      { x: 45, y: 48 },
      { x: 75, y: 48 },
      { x: 75, y: 18 },
      { x: 45, y: 18 },
    ]);
  });

  it('a wall across it blocks it; the same wall with a doorway wider than the space leaves it open', () => {
    // Wall along y = 20 from x 0 to 120, thickness to its right (y 15.5 to 20): inside the space.
    const wall = wallObj(uid(10), { x: 0, y: 20 }, { x: 120, y: 20 });
    expect(workingSpaceBlockers(unit(), [wall])).toEqual([uid(10)]);
    // A 36 in. door at x = 60 opens x 42 to 78, wider than the space's 45 to 75.
    expect(workingSpaceBlockers(unit(), [wall, door(11, uid(10), { x: 60, y: 20 }, 36)])).toEqual([]);
    // A 24 in. door (x 48 to 72) leaves wall on both sides inside the space.
    expect(workingSpaceBlockers(unit(), [wall, door(11, uid(10), { x: 60, y: 20 }, 24)])).toEqual([uid(10)]);
    // A door at x = 40 (x 22 to 58) cannot hold a 30 in. space that spans the unit's front (x 48 to 72).
    expect(workingSpaceBlockers(unit(), [wall, door(11, uid(10), { x: 40, y: 20 }, 36)])).toEqual([uid(10)]);
    expect(wallPieces(wall, [door(11, uid(10), { x: 60, y: 20 }, 24)])).toHaveLength(2);
  });

  it('a wall that only touches its edge (y = 18) does not block it', () => {
    // Thickness to the right of walking +x is -y: the body is y 13.5 to 18.
    expect(workingSpaceBlockers(unit(), [wallObj(uid(10), { x: 0, y: 18 }, { x: 120, y: 18 })])).toEqual([]);
  });

  it('it slides along the front face: an obstacle on one side leaves room on the other', () => {
    // The 24 in. unit spans x 48 to 72, so its 30 in. space starts anywhere from x 42 to 48. A washer x 66 to 86, y 20
    // to 40 stands in every such place.
    expect(workingSpaceBlockers(unit(), [fixture(20, 'washer', { x: 76, y: 30 })])).toEqual([uid(20)]);
    // A washer x 75 to 95 is clear of the space x 42 to 72.
    expect(workingSpaceBlockers(unit(), [fixture(20, 'washer', { x: 85, y: 30 })])).toEqual([]);
    // A 20 in. unit (x 50 to 70) starts its space anywhere from x 40 to 50: a washer x 72 to 92 leaves x 40 to 70 clear.
    const narrow = { ...unit(), data: { ...unit().data, attributes: { kind: 'air_handler', width: 20, depth: 24 } } } as UnitObject;
    expect(workingSpaceBlockers(narrow, [fixture(20, 'washer', { x: 82, y: 30 })])).toEqual([]);
    // A washer x 66 to 86 stands in every place from x 40 to 70 to x 50 to 80.
    expect(workingSpaceBlockers(narrow, [fixture(20, 'washer', { x: 76, y: 30 })])).toEqual([uid(20)]);
  });

  it('a base cabinet in it blocks it; one clear of it does not', () => {
    // A run off every wall places its boxes to the left of its axis: x 40 to 70, y 10 to 34.
    expect(workingSpaceBlockers(unit(), baseRun({ x: 40, y: 10 }))).toEqual([uid(61)]);
    expect(workingSpaceBlockers(unit(), baseRun({ x: 40, y: -20 }))).toEqual([]);
  });

  it('a floor fixture in it blocks it; a hood, a demolished fixture or the unit itself does not', () => {
    expect(workingSpaceBlockers(unit(), [unit(), fixture(20, 'washer', { x: 60, y: 30 })])).toEqual([uid(20)]);
    expect(workingSpaceBlockers(unit(), [fixture(20, 'hood', { x: 60, y: 30 })])).toEqual([]);
    expect(workingSpaceBlockers(unit(), [fixture(20, 'washer', { x: 60, y: 30 }, 'demo')])).toEqual([]);
  });
});

describe('EZD-624 M-005 closet clearances and M-050 stud depth', () => {
  it('measures the side and back gaps to the room outline and the room width along the unit', () => {
    // Closet x 40 to 80 (40 wide), y 20 to 75: sides 8 in., back 75 - 72 = 3 in.
    const closet = roomObj(uid(30), [
      { x: 40, y: 20 },
      { x: 80, y: 20 },
      { x: 80, y: 75 },
      { x: 40, y: 75 },
    ], 'Closet');
    expect(roomClearances(unit(), closet)).toEqual({ side: 8, back: 3, roomWidth: 40 });
  });

  it('a default wall has a 3.5 in. stud', () => {
    expect(studDepth(wallObj(uid(10), { x: 0, y: 0 }, { x: 100, y: 0 }))).toBe(3.5);
  });
});
