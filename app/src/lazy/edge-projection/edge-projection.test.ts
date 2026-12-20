// EZD-3093 (AC-EZD-3093-2, -3, -4; spec additions 2026-12-19-model-2-5d-build-spec.md "Libraries": "Project model
// edges to 2D with hidden lines removed"). Expected values come from the AC text: a 24" x 24" x 34 1/2" box seen from
// above shows only the 24" square's outline (perimeter 4 x 24" = 96"); a box standing wholly behind a larger one
// shows nothing from the front; the sample kitchen (EZD-3001) projects from above without error.
import { describe, expect, it } from 'vitest';
import { sampleKitchenModel, SAMPLE_KITCHEN_WALL_HEIGHT } from '@ezdraft/geometry/fixtures';
import { quadBox } from '@ezdraft/geometry/scene3d';
import {
  boxGeometry,
  FRONT_VIEW,
  modelGeometries,
  projectVisibleEdges,
  TOP_VIEW,
  type SheetSegment,
} from '.';

const TOL = 1e-3;

// An axis-aligned box in model inches (x east, y north, z up) through scene3d's own box builder.
const box = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) =>
  boxGeometry(
    quadBox(
      [
        { x: x0, y: y0 },
        { x: x1, y: y0 },
        { x: x1, y: y1 },
        { x: x0, y: y1 },
      ],
      z0,
      z1,
    ),
  );

// True when the segment lies on one side of the rectangle [x0, x1] x [y0, y1] (sheet inches).
function onOutline(s: SheetSegment, x0: number, y0: number, x1: number, y1: number): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) <= TOL;
  const within = (v: number, lo: number, hi: number) => v >= lo - TOL && v <= hi + TOL;
  const both = (f: (p: { x: number; y: number }) => boolean) => f(s.a) && f(s.b);
  return (
    (both((p) => near(p.x, x0)) && both((p) => within(p.y, y0, y1))) ||
    (both((p) => near(p.x, x1)) && both((p) => within(p.y, y0, y1))) ||
    (both((p) => near(p.y, y0)) && both((p) => within(p.x, x0, x1))) ||
    (both((p) => near(p.y, y1)) && both((p) => within(p.x, x0, x1)))
  );
}

// The length of [lo, hi] the segments along one side cover (overlaps counted once): an edge seen exactly over
// another (a box's bottom edge under its top edge from above) comes back as two coincident segments.
function covered(
  segs: SheetSegment[],
  side: 'x' | 'y',
  at: number,
  lo: number,
  hi: number,
): number {
  const other = side === 'x' ? 'y' : 'x';
  const spans = segs
    .filter((s) => Math.abs(s.a[side] - at) <= TOL && Math.abs(s.b[side] - at) <= TOL)
    .map((s) => [Math.min(s.a[other], s.b[other]), Math.max(s.a[other], s.b[other])] as const)
    .sort((p, q) => p[0] - q[0]);
  let total = 0;
  let end = lo;
  for (const [a, b] of spans) {
    const from = Math.max(a, end);
    const to = Math.min(b, hi);
    if (to > from) total += to - from;
    end = Math.max(end, b);
  }
  return total;
}

// Each of the four sides of the rectangle is drawn its whole length.
function expectWholeOutline(segs: SheetSegment[], x0: number, y0: number, x1: number, y1: number) {
  expect(covered(segs, 'x', x0, y0, y1)).toBeCloseTo(y1 - y0, 3);
  expect(covered(segs, 'x', x1, y0, y1)).toBeCloseTo(y1 - y0, 3);
  expect(covered(segs, 'y', y0, x0, x1)).toBeCloseTo(x1 - x0, 3);
  expect(covered(segs, 'y', y1, x0, x1)).toBeCloseTo(x1 - x0, 3);
}

describe('EZD-3093 edge projection trial', () => {
  it('AC-EZD-3093-2 a 24" x 24" x 34 1/2" box from directly above shows only its 24" square outline', () => {
    const segs = projectVisibleEdges([box(0, 0, 0, 24, 24, 34.5)], TOP_VIEW);
    expect(segs.length).toBeGreaterThan(0);
    for (const s of segs) expect(onOutline(s, 0, 0, 24, 24), JSON.stringify(s)).toBe(true);
    // The whole outline is drawn: 4 sides of 24".
    expectWholeOutline(segs, 0, 0, 24, 24);
  });

  it('AC-EZD-3093-3 a small box wholly behind a larger box shows no segment from the front', () => {
    // Large box 36" wide, 24" deep, 36" high at the front; the small one 12" x 10" x 12" stands 6" behind it, lifted
    // 6" and inset 6" from each side, so it lies wholly inside the large box's front outline.
    const large = box(0, 0, 0, 36, 24, 36);
    const small = box(6, 30, 6, 18, 40, 18);
    // Control: on its own the small box does show, so an empty answer below is the hiding, not a blind projection.
    const alone = projectVisibleEdges([small], FRONT_VIEW);
    expect(alone.length).toBeGreaterThan(0);
    for (const s of alone) expect(onOutline(s, 6, 6, 18, 18), JSON.stringify(s)).toBe(true);

    const segs = projectVisibleEdges([large, small], FRONT_VIEW);
    expect(segs.length).toBeGreaterThan(0);
    // Every segment is the large box's 36" x 36" front outline; none is inside it, where the small box would show.
    for (const s of segs) expect(onOutline(s, 0, 0, 36, 36), JSON.stringify(s)).toBe(true);
    expectWholeOutline(segs, 0, 0, 36, 36);
  });

  it('AC-EZD-3093-4 the sample kitchen solids from above give a non-empty list of 2D segments', () => {
    const geometries = modelGeometries(sampleKitchenModel(), {
      ceilingAt: () => SAMPLE_KITCHEN_WALL_HEIGHT,
      heightOf: () => null,
    });
    // Five walls plus the cabinet boxes: the solids are there before the projection runs.
    expect(geometries.length).toBeGreaterThan(5);
    const segs = projectVisibleEdges(geometries, TOP_VIEW);
    expect(segs.length).toBeGreaterThan(0);
    for (const s of segs) {
      for (const v of [s.a.x, s.a.y, s.b.x, s.b.y]) expect(Number.isFinite(v)).toBe(true);
    }
  }, 60000);
});
