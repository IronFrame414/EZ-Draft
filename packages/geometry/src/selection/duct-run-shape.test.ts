// EZD-2114 (AC-EZD-2114-1): a duct run picks by the outline it draws, its sides half the plan width each side of its
// centreline, corners mitred (vault/build/assumptions/EZD-743.md Settled "Duct run data, drawing and wording": drawn
// as a double line at the duct width, round ducts at their diameter).
// Worked by hand:
// - Straight 8" round run (0,0) -> (100,0): sides at y = +4 and y = -4, so the ring is (0,4), (100,4), (100,-4),
//   (0,-4); area 100 x 8 = 800.
// - L run 14" x 8" rectangular (plan width 14", half 7) (0,0) -> (100,0) -> (100,60): the left side (+7) runs
//   (0,7) -> (93,7) -> (93,60); the right side (-7) runs (0,-7) -> (107,-7) -> (107,60). The ring is the left side then
//   the right side back: (0,7), (93,7), (93,60), (107,60), (107,-7), (0,-7). Area = centreline length 160 x 14 = 2240
//   (100 x 14 + 60 x 14 = 1400 + 840).
import { describe, expect, it } from 'vitest';
import type { Point } from '../schema';
import { ductRunPickShape, offsetPolyline, shapeDistance } from './shapes';

type Size =
  | { shape: 'round'; diameter: number }
  | { shape: 'rectangular'; width: number; height: number };
const run = (points: Point[], size: Size) => ({
  data: { geometry: { points }, attributes: { size } },
});

const close = (a: readonly Point[], b: readonly Point[]) => {
  expect(a).toHaveLength(b.length);
  a.forEach((p, i) => {
    expect(p.x).toBeCloseTo(b[i]!.x, 9);
    expect(p.y).toBeCloseTo(b[i]!.y, 9);
  });
};

describe('EZD-2114 duct run pick shape', () => {
  it('AC-EZD-2114-1 a straight round run picks by the band its diameter wide', () => {
    const shape = ductRunPickShape(run([{ x: 0, y: 0 }, { x: 100, y: 0 }], { shape: 'round', diameter: 8 }));
    expect(shape?.kind).toBe('ring');
    if (shape?.kind !== 'ring') return;
    close(shape.points, [
      { x: 0, y: 4 },
      { x: 100, y: 4 },
      { x: 100, y: -4 },
      { x: 0, y: -4 },
    ]);
    expect(shape.area).toBeCloseTo(800, 9);
    // Inside the band (3" off the centreline) is under the cursor; 10" off is 6" from its side.
    expect(shapeDistance(shape, { x: 50, y: 3 })).toBe(0);
    expect(shapeDistance(shape, { x: 50, y: 10 })).toBeCloseTo(6, 9);
  });

  it('AC-EZD-2114-1 a rectangular run with a corner picks by its mitred outline at its width', () => {
    const shape = ductRunPickShape(
      run(
        [
          { x: 0, y: 0 },
          { x: 100, y: 0 },
          { x: 100, y: 60 },
        ],
        { shape: 'rectangular', width: 14, height: 8 },
      ),
    );
    expect(shape?.kind).toBe('ring');
    if (shape?.kind !== 'ring') return;
    close(shape.points, [
      { x: 0, y: 7 },
      { x: 93, y: 7 },
      { x: 93, y: 60 },
      { x: 107, y: 60 },
      { x: 107, y: -7 },
      { x: 0, y: -7 },
    ]);
    expect(shape.area).toBeCloseTo(2240, 9);
  });

  it('a run of no length has no pick shape', () => {
    expect(
      ductRunPickShape(run([{ x: 5, y: 5 }, { x: 5, y: 5 }], { shape: 'round', diameter: 8 })),
    ).toBeNull();
  });

  it('offsetPolyline puts a side left of the direction for a positive offset', () => {
    close(offsetPolyline([{ x: 0, y: 0 }, { x: 0, y: 10 }], 2), [
      { x: -2, y: 0 },
      { x: -2, y: 10 },
    ]);
  });
});
