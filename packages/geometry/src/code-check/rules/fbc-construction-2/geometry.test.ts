// EZD-622: the plan geometry RC-062, RC-064 and RC-081 read. Expected values are hand counts of the rectangles below.
import { describe, expect, it } from 'vitest';
import type { ModelObject, Point } from '../../../schema';
import { chain, F1, uid } from '../../../rooms/test-utils/fixtures';
import { convexOverlap, objectsUnderHatch, tubsAndShowersAgainst } from './index';


const sq = (x: number, y: number, s: number): Point[] => [
  { x, y },
  { x: x + s, y },
  { x: x + s, y: y + s },
  { x, y: y + s },
];
const fixture = (n: number, kind: string, center: Point, width: number, depth: number, status = 'new') =>
  ({
    id: uid(n),
    type: 'fixture',
    data: { geometry: { center, axis: { x: 1, y: 0 } }, status, level: F1, attributes: { kind, width, depth } },
  }) as unknown as ModelObject;
const hatch = (center: Point) =>
  ({
    id: uid(50),
    type: 'access',
    data: { geometry: { center, axis: { x: 1, y: 0 } }, status: 'new', level: F1, attributes: { kind: 'attic_hatch', width: 22, depth: 30 } },
  }) as unknown as Extract<ModelObject, { type: 'access' }>;

describe('EZD-622 construction chapters (2 of 2) geometry', () => {
  it('two squares overlap when they share area, not when they only touch or lie apart', () => {
    expect(convexOverlap(sq(0, 0, 10), sq(5, 5, 10))).toBe(true);
    expect(convexOverlap(sq(0, 0, 10), sq(10, 0, 10))).toBe(false);
    expect(convexOverlap(sq(0, 0, 10), sq(20, 20, 10))).toBe(false);
  });

  it('a tub along a wall is against it; one off the wall, or demolished, is not', () => {
    // Room 120" x 120"; wall 1 runs along y = 0. A 60" x 30" tub centered at (40, 15) spans y 0 to 30.
    const [w1, w2] = chain(1, sq(0, 0, 120), 'right', F1);
    const tub = fixture(10, 'tub', { x: 40, y: 15 }, 60, 30);
    expect(tubsAndShowersAgainst(w1!, [tub]).map((o) => o.id)).toEqual([uid(10)]);
    expect(tubsAndShowersAgainst(w2!, [tub])).toEqual([]);
    expect(tubsAndShowersAgainst(w1!, [fixture(11, 'tub', { x: 40, y: 45 }, 60, 30)])).toEqual([]);
    expect(tubsAndShowersAgainst(w1!, [fixture(12, 'tub', { x: 40, y: 15 }, 60, 30, 'demo')])).toEqual([]);
    expect(tubsAndShowersAgainst(w1!, [fixture(13, 'toilet', { x: 40, y: 15 }, 20, 30)])).toEqual([]);
  });

  it('a fixture under a 22" x 30" hatch is found; one beside it is not', () => {
    // The hatch at (60, 60) spans x 49 to 71, y 45 to 75; the lavatory at (60, 60) sits inside it.
    expect(objectsUnderHatch(hatch({ x: 60, y: 60 }), [fixture(20, 'lavatory', { x: 60, y: 60 }, 20, 18)])).toEqual([uid(20)]);
    // At (90, 60) the lavatory spans x 80 to 100: clear of x 71.
    expect(objectsUnderHatch(hatch({ x: 60, y: 60 }), [fixture(21, 'lavatory', { x: 90, y: 60 }, 20, 18)])).toEqual([]);
  });

  it('a wall cabinet box or an open shelf in a run\'s upper row under the hatch is found', () => {
    // A run off every wall from (40, 40) along +x: its front is +y. Upper row: a 30" wall box 12" deep (x 40 to 70,
    // y 40 to 52), then a 24" open shelf 12" deep (x 70 to 94, y 40 to 52). No base row.
    const run = {
      id: uid(60),
      type: 'cabinet_run',
      data: {
        geometry: { hostWallId: null, start: { x: 40, y: 40 }, axis: { x: 1, y: 0 } },
        level: F1,
        attributes: { name: 'Run', base: [], upper: [uid(61), uid(62)] },
      },
    } as unknown as ModelObject;
    const wallBox = {
      id: uid(61),
      type: 'cabinet_box',
      data: {
        status: 'new',
        level: F1,
        attributes: {
          code: 'W3030', boxType: 'wall', width: 30, depth: 12, height: 30, faceLayout: 'door_1',
          hingeSide: 'left', finishedEnds: 'none', catalogItemId: null, finish: null,
        },
      },
    } as unknown as ModelObject;
    const shelf = {
      id: uid(62),
      type: 'cabinet_shelf',
      data: {
        status: 'new',
        level: F1,
        attributes: { code: 'OS24', width: 24, depth: 12, height: 30, shelfCount: 3, catalogItemId: null, finish: null },
      },
    } as unknown as ModelObject;
    const model = [run, wallBox, shelf];
    // Hatch at (55, 46) spans x 44 to 66, y 31 to 61: over the wall box only.
    expect(objectsUnderHatch(hatch({ x: 55, y: 46 }), model)).toEqual([uid(61)]);
    // Hatch at (85, 46) spans x 74 to 96: over the shelf only.
    expect(objectsUnderHatch(hatch({ x: 85, y: 46 }), model)).toEqual([uid(62)]);
    // Hatch at (55, 80) spans y 65 to 95: clear of both (y 40 to 52).
    expect(objectsUnderHatch(hatch({ x: 55, y: 80 }), model)).toEqual([]);
  });
});
