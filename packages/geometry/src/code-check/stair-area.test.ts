// EZD-646 (vault/build/assumptions/EZD-646.md Settled "Glazing beside and below a stair (R3-071, R3-072)", "R3-045 and
// NE2-124 switches at top and bottom"): the stair readings the code rules share.
import { describe, expect, it } from 'vitest';
import type { StairObject } from '../fixtures/stair-drawing';
import { F1, F2, uid } from '../rooms/test-utils/fixtures';
import type { ModelObject, Point } from '../schema';
import { alongStair, inStairArea, isInteriorStair, isNewStair, stairRooms, stairWalkingHeight } from './stair-area';

const p = (x: number, y: number): Point => ({ x, y });
// 14 risers of 7 3/4 in. on 10 in. treads going up +y from (0, 0): 13 nosings at y = 0, 10, ..., 120; the top riser at
// y = 130.
function stair(status = 'new', location = 'interior'): StairObject {
  return {
    id: uid(1),
    type: 'stair',
    data: {
      geometry: { point: p(0, 0), axis: p(0, 1) },
      status,
      level: F1,
      attributes: {
        shape: 'straight',
        width: 36,
        riserCount: 14,
        riserHeight: 7.75,
        treadDepth: 10,
        solidRisers: true,
        handrails: 'none',
        headroom: 80,
        topLanding: 36,
        bottomLanding: 36,
        location,
        nosingProjection: null,
        handrailHeight: null,
        handrailProfile: null,
        underStairEnclosed: null,
        existingHandrailSound: null,
      },
    },
  } as StairObject;
}
const room = (ring: Point[], level = F1): ModelObject =>
  ({
    id: uid(2),
    type: 'room',
    data: { geometry: { boundary: ring }, status: 'existing', level, attributes: { roomType: 'living' } },
  }) as unknown as ModelObject;
const device = (at: Point, level = F1): ModelObject =>
  ({ id: uid(3), type: 'device', data: { geometry: { point: at }, status: 'new', level, attributes: { kind: 'switch_single' } } }) as unknown as ModelObject;
const RING = [p(-100, -50), p(100, -50), p(100, 200), p(-100, 200)];

describe('EZD-646 stair readings', () => {
  it('the walking surface: the floor below the bottom nosing, k risers on the k-th tread, the upper floor past the run', () => {
    const s = stair();
    expect(stairWalkingHeight(s, p(0, -5))).toBe(0);
    expect(stairWalkingHeight(s, p(30, 5))).toBe(7.75);
    expect(stairWalkingHeight(s, p(0, 125))).toBe(13 * 7.75);
    expect(stairWalkingHeight(s, p(0, 135))).toBe(14 * 7.75);
    expect(alongStair(s, p(12, 40))).toBe(40);
  });

  it('a device in the outline or the stair\'s room is in its area; on another floor it is not', () => {
    const s = stair();
    const model = { objects: [room(RING), s] } as never;
    expect(stairRooms(model, s)).toHaveLength(1);
    expect(inStairArea(model, s, device(p(-90, 100)))).toBe(true);
    expect(inStairArea(model, s, device(p(-90, 100), F2))).toBe(false);
    expect(inStairArea({ objects: [s] } as never, s, device(p(0, 60)))).toBe(true);
    expect(inStairArea({ objects: [s] } as never, s, device(p(-90, 100)))).toBe(false);
  });

  it('kinds: New, and interior when not demolished', () => {
    expect(isNewStair(stair())).toBe(true);
    expect(isNewStair(stair('existing'))).toBe(false);
    expect(isInteriorStair(stair('existing'))).toBe(true);
    expect(isInteriorStair(stair('demo'))).toBe(false);
    expect(isInteriorStair(stair('new', 'exterior'))).toBe(false);
  });
});
