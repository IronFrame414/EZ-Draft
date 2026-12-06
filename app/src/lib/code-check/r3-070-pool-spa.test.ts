// EZD-660 (Q-0789; phase-57 EZD-660 "widens R3-070 to spas and pools"): R3-070 (R308.4.5) glass whose bottom edge is
// less than 60 in. above the floor and within 60 in. horizontally of the water's edge of a pool or spa needs safety
// glazing (catalog check text: "glass more than 60 in. horizontally from the water's edge of a tub/spa/pool" is the
// exception). Run through the app's own registry. Distances are worked by hand, never from running the code.
// The room is 20 ft x 20 ft (240" x 240"), outline corners (0,0), (240,0), (240,240), (0,240); the window is in wall 1
// (the south wall, y = 0), 36 in. wide at x 102 to 138. A wall is a few inches thick, so a pool edge 40 in. south of
// the room outline is within 60 in. of the window and one 100 in. south is not.
import { describe, expect, it } from 'vitest';
import { runCodeCheck, type CheckResult, type ModelObject, type Point } from '@ezdraft/geometry';
import {
  roomObj,
  uid,
  wallObj,
  F1,
} from '../../../../packages/geometry/src/rooms/test-utils/fixtures';
import { appRuleRegistry } from './registry';

const FBC9 = 'fbc9_nec2023';
const registry = appRuleRegistry();
type RoomObject = Extract<ModelObject, { type: 'room' }>;

const RING: Point[] = [
  { x: 0, y: 0 },
  { x: 240, y: 0 },
  { x: 240, y: 240 },
  { x: 0, y: 240 },
];
const WINDOW = uid(200);

const wall = (n: number): ModelObject => {
  const w = wallObj(uid(n), RING[n - 1] as Point, RING[n % 4] as Point, 'right');
  return { ...w, data: { ...w.data, status: 'existing' } } as ModelObject;
};
function room(): RoomObject {
  const r = roomObj(uid(100), RING, 'Room');
  return {
    ...r,
    data: { ...r.data, status: 'new', attributes: { ...r.data.attributes, roomType: 'living' } },
  } as RoomObject;
}
const windowAt = (sill: number, glazing?: string): ModelObject =>
  ({
    id: WINDOW,
    type: 'opening',
    data: {
      geometry: { center: { x: 120, y: -2 }, hostWallId: uid(1), axis: null },
      status: 'new',
      level: F1,
      attributes: {
        kind: 'window',
        width: 36,
        height: 48,
        roughOpening: { width: 38, height: 50 },
        sillHeight: sill,
        swing: null,
        hand: null,
        impactRating: 'not_rated',
        shutterType: null,
        roughOpeningMode: 'auto',
      },
      ...(glazing ? { code: { glazing_type: glazing } } : {}),
    },
  }) as unknown as ModelObject;
function pool(
  kind: 'pool' | 'spa',
  y0: number,
  y1: number,
  o: { status?: string; indoor?: boolean } = {},
): ModelObject {
  return {
    id: uid(300),
    type: 'pool',
    data: {
      geometry: {
        boundary: [
          { x: 60, y: y0 },
          { x: 180, y: y0 },
          { x: 180, y: y1 },
          { x: 60, y: y1 },
        ],
      },
      status: o.status ?? 'existing',
      level: F1,
      attributes: {
        kind,
        indoor: o.indoor ?? false,
        selfContained: false,
        integralGfci: null,
        rimHeight: null,
      },
    },
  } as ModelObject;
}

const r3070 = (...objects: ModelObject[]): CheckResult[] =>
  runCodeCheck({
    model: { objects: [wall(1), wall(2), wall(3), wall(4), room(), ...objects] },
    edition: FBC9,
    registry,
    verifiedRuleIds: new Set(),
    project: {},
  }).filter((r) => r.ruleId === 'R3-070');

describe('EZD-660 R3-070 widened to pools and spas', () => {
  it('a New window 40 in. from an outdoor pool with its bottom under 60 in. needs safety glazing', () => {
    const near = pool('pool', -160, -40);
    expect(r3070(near, windowAt(36, 'annealed'))).toEqual([
      expect.objectContaining({ status: 'fail', objectId: WINDOW }),
    ]);
    expect(r3070(near, windowAt(36, 'tempered'))).toEqual([]);
    expect(r3070(near, windowAt(36))).toEqual([
      expect.objectContaining({ status: 'cannot_check', need: 'Glazing type' }),
    ]);
    // 60 in. above the floor is not "less than 60 in.".
    expect(r3070(near, windowAt(60, 'annealed'))).toEqual([]);
  });

  it('a pool 100 in. away, a demolished pool, or no pool is not a wet location', () => {
    expect(r3070(pool('pool', -260, -100), windowAt(36, 'annealed'))).toEqual([]);
    expect(r3070(pool('pool', -160, -40, { status: 'demo' }), windowAt(36, 'annealed'))).toEqual(
      [],
    );
    expect(r3070(windowAt(36, 'annealed'))).toEqual([]);
  });

  it('an indoor spa 30 in. from the window in the room needs it too', () => {
    const spa = pool('spa', 30, 90, { indoor: true, status: 'new' });
    expect(r3070(spa, windowAt(36, 'annealed'))).toEqual([
      expect.objectContaining({ status: 'fail', objectId: WINDOW }),
    ]);
  });
});
