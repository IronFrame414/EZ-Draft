// EZD-803 (AC-EZD-803-1 "A rectangle drawn by typed lengths has exact size."; AC-EZD-803-2 "Each of the five tools
// draws its shape"; AC-EZD-803-3 "mirror ... work."; Q-0207 storage to 1/16"; vault/build/assumptions/EZD-803.md
// Settled "Numbers for AC-EZD-803-1": typed 10" × 1 3/4", the AC-EZD-813-1 profile). Expected values are worked by
// hand from those numbers.
import { describe, expect, it } from 'vitest';
import type { DetailShape } from '../schema';
import {
  arcThroughPoints,
  arcWithRadius,
  boxOfShapes,
  circleShape,
  circleThrough,
  detailShapeItems,
  lineShape,
  mirrorShape,
  moveShape,
  polylineShape,
  rectangleShape,
  shapeBox,
  shapesAt,
  toGrain,
  typedLineEnd,
  typedRectangle,
} from './detail-shapes';

const LAYER = '00000000-0000-4000-8000-0000000000aa';
const o = { id: '00000000-0000-4000-8000-000000000001', role: 'cut' as const, layer: LAYER };
const HALF_PI = Math.PI / 2;

describe('EZD-803 the 1/16" grain (Q-0207)', () => {
  it('rounds to the nearest 1/16", halves up', () => {
    // 1.03 × 16 = 16.48 → 16 → 1"; 1.04 × 16 = 16.64 → 17 → 1 1/16"; 1/32 is half a grain → up to 1/16.
    expect(toGrain(1.03)).toBe(1);
    expect(toGrain(1.04)).toBe(1.0625);
    expect(toGrain(1 / 32)).toBe(0.0625);
    expect(toGrain(-1 / 32)).toBe(0);
  });
});

describe('EZD-803 AC-EZD-803-1 a rectangle drawn by typed lengths has exact size', () => {
  it('typed 10" × 1 3/4" from a corner, cursor not moved: right and down, exactly 10 by 1.75', () => {
    const s = typedRectangle(o, { x: 2.5, y: 4 }, 10, 1.75, { x: 2.5, y: 4 });
    expect(s).toEqual({ ...o, kind: 'rectangle', a: { x: 2.5, y: 4 }, b: { x: 12.5, y: 2.25 } });
    const b = shapeBox(s);
    expect(b.maxX - b.minX).toBe(10);
    expect(b.maxY - b.minY).toBe(1.75);
  });

  it('grows toward the cursor: up and left when the cursor is up and left of the corner', () => {
    const s = typedRectangle(o, { x: 0, y: 0 }, 10, 1.75, { x: -3, y: 2 });
    expect(s).toMatchObject({ a: { x: 0, y: 0 }, b: { x: -10, y: 1.75 } });
  });

  it('a clicked corner off the grain is put on it first, so the size stays exact', () => {
    const s = typedRectangle(o, { x: 0.01, y: 0.04 }, 10, 1.75, { x: 5, y: -5 });
    // 0.01 → 0; 0.04 × 16 = 0.64 → 1 → 1/16.
    expect(s).toMatchObject({ a: { x: 0, y: 0.0625 }, b: { x: 10, y: -1.6875 } });
  });

  it('two clicked corners make a rectangle; a flat one makes nothing', () => {
    expect(rectangleShape(o, { x: 0, y: 0 }, { x: 3, y: 2 })).toMatchObject({
      kind: 'rectangle',
      b: { x: 3, y: 2 },
    });
    expect(rectangleShape(o, { x: 0, y: 0 }, { x: 3, y: 0.01 })).toBeNull();
  });
});

describe('EZD-803 AC-EZD-803-2 each of the five tools draws its shape', () => {
  it('Line: two clicks; typed length and angle', () => {
    expect(lineShape(o, { x: 0, y: 0 }, { x: 4, y: 3 })).toEqual({
      ...o,
      kind: 'line',
      a: { x: 0, y: 0 },
      b: { x: 4, y: 3 },
    });
    expect(lineShape(o, { x: 0, y: 0 }, { x: 0.01, y: 0 })).toBeNull();
    // 24" at 90° up, cursor above: (0, 24).
    expect(typedLineEnd({ x: 0, y: 0 }, 24, 90, { x: 0, y: 5 })).toEqual({ x: 0, y: 24 });
    // Same angle, cursor below: the other way.
    expect(typedLineEnd({ x: 0, y: 0 }, 24, 90, { x: 1, y: -5 })).toEqual({ x: 0, y: -24 });
    // No angle: toward the cursor; 5" toward (3, 4) is (3, 4).
    expect(typedLineEnd({ x: 0, y: 0 }, 5, null, { x: 30, y: 40 })).toEqual({ x: 3, y: 4 });
    // 10" at 45°: 7.0710… → 113.137/16 → 7 1/16 (113/16 = 7.0625).
    expect(typedLineEnd({ x: 0, y: 0 }, 10, 45, { x: 1, y: 1 })).toEqual({ x: 7.0625, y: 7.0625 });
  });

  it('Polyline: open from two points, closed from three, repeats dropped', () => {
    const pts = [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 5 },
    ];
    expect(polylineShape(o, pts, false)).toMatchObject({
      kind: 'polyline',
      closed: false,
      points: [pts[0], pts[1], pts[3]],
    });
    // Closing on the first point does not repeat it.
    expect(polylineShape(o, [...pts, { x: 0, y: 0 }], true)).toMatchObject({
      closed: true,
      points: [pts[0], pts[1], pts[3]],
    });
    expect(polylineShape(o, [{ x: 0, y: 0 }], false)).toBeNull();
    expect(polylineShape(o, pts.slice(0, 2), true)).toBeNull();
  });

  it('Circle: centre and radius on the grain; 0 makes nothing', () => {
    expect(circleShape(o, { x: 1, y: 1 }, 3.5)).toEqual({
      ...o,
      kind: 'circle',
      center: { x: 1, y: 1 },
      radius: 3.5,
    });
    // Radius 5 from a click at (3, 4).
    expect(circleShape(o, { x: 0, y: 0 }, Math.hypot(3, 4))).toMatchObject({ radius: 5 });
    expect(circleShape(o, { x: 0, y: 0 }, 0.01)).toBeNull();
  });

  it('Arc: three points (start, end, a point on it) give the circle through them', () => {
    // (4, 0), (-4, 0) and (0, 4) are on the circle of radius 4 about the origin; the arc goes over the top, 0 → π.
    const c = circleThrough({ x: 4, y: 0 }, { x: -4, y: 0 }, { x: 0, y: 4 });
    expect(c?.center.x).toBeCloseTo(0, 12);
    expect(c?.center.y).toBeCloseTo(0, 12);
    expect(c?.radius).toBeCloseTo(4, 12);
    const top = arcThroughPoints(o, { x: 4, y: 0 }, { x: -4, y: 0 }, { x: 0, y: 4 });
    expect(top).toMatchObject({ kind: 'arc', center: { x: 0, y: 0 }, radius: 4, start: 0 });
    expect((top as { end: number }).end).toBeCloseTo(Math.PI, 12);
    // Through the bottom: π → 0 counter-clockwise (start π, end 0).
    const bottom = arcThroughPoints(o, { x: 4, y: 0 }, { x: -4, y: 0 }, { x: 0, y: -4 });
    expect((bottom as { start: number }).start).toBeCloseTo(Math.PI, 12);
    expect((bottom as { end: number }).end).toBe(0);
    expect(arcThroughPoints(o, { x: 0, y: 0 }, { x: 2, y: 0 }, { x: 1, y: 0 })).toBeNull();
  });

  it('Arc: start, end and a typed radius bulge to the cursor side; too small a radius makes nothing', () => {
    // Ends (4, 0) and (-4, 0), radius 4: a half circle about the origin, on the cursor's side.
    const up = arcWithRadius(o, { x: 4, y: 0 }, { x: -4, y: 0 }, 4, { x: 0, y: 9 });
    expect(up).toMatchObject({ center: { x: 0, y: 0 }, radius: 4, start: 0 });
    expect((up as { end: number }).end).toBeCloseTo(Math.PI, 12);
    // Ends (0, 0) and (6, 0), radius 5: the centre is 4 from the chord's middle (3-4-5), opposite the bulge.
    const down = arcWithRadius(o, { x: 0, y: 0 }, { x: 6, y: 0 }, 5, { x: 3, y: -1 });
    expect(down).toMatchObject({ center: { x: 3, y: 4 }, radius: 5 });
    expect(arcWithRadius(o, { x: 0, y: 0 }, { x: 6, y: 0 }, 2.5, { x: 3, y: -1 })).toBeNull();
  });

  it('every shape becomes drawing items on a shown layer only, by line role', () => {
    const shapes: DetailShape[] = [
      { ...o, kind: 'rectangle', a: { x: 0, y: 0 }, b: { x: 10, y: 1.75 } },
      {
        ...o,
        id: '00000000-0000-4000-8000-000000000002',
        role: 'center',
        kind: 'circle',
        center: { x: 0, y: 0 },
        radius: 2,
      },
      {
        ...o,
        id: '00000000-0000-4000-8000-000000000003',
        layer: '00000000-0000-4000-8000-0000000000bb',
        kind: 'line',
        a: { x: 0, y: 0 },
        b: { x: 1, y: 0 },
      },
    ];
    const items = detailShapeItems(shapes, new Set([LAYER]));
    expect(items.filter((i) => i.kind === 'line')).toHaveLength(4);
    // EZD-804 Settled "Pen widths": the drawing list has its own center role.
    expect(items.find((i) => i.kind === 'arc')).toMatchObject({
      role: 'center',
      radius: 2,
      startAngle: 0,
      endAngle: 360,
    });
    expect(items.every((i) => i.objectId !== shapes[2]!.id)).toBe(true);
  });
});

describe('EZD-803 AC-EZD-803-3 mirror (the plan rule: left to right about a vertical line)', () => {
  it('a rectangle flips about the middle of its box and keeps its size', () => {
    const r: DetailShape = { ...o, kind: 'rectangle', a: { x: 2, y: 0 }, b: { x: 12, y: 1.75 } };
    expect(mirrorShape(r, 0)).toMatchObject({ a: { x: -2, y: 0 }, b: { x: -12, y: 1.75 } });
    const box = shapeBox(r);
    const m = shapeBox(mirrorShape(r, (box.minX + box.maxX) / 2));
    expect(m).toEqual(box);
  });

  it('an arc mirrors counter-clockwise: start π − end, end π − start', () => {
    // A quarter arc 0 → π/2 about (5, 0), mirrored about x = 0: centre (-5, 0), π/2 → π.
    const a: DetailShape = {
      ...o,
      kind: 'arc',
      center: { x: 5, y: 0 },
      radius: 2,
      start: 0,
      end: HALF_PI,
    };
    const m = mirrorShape(a, 0) as Extract<DetailShape, { kind: 'arc' }>;
    expect(m.center).toEqual({ x: -5, y: 0 });
    expect(m.start).toBeCloseTo(HALF_PI, 12);
    expect(m.end).toBeCloseTo(Math.PI, 12);
  });

  it('a line, polyline and circle mirror point by point', () => {
    expect(
      mirrorShape({ ...o, kind: 'line', a: { x: 1, y: 2 }, b: { x: 3, y: 4 } }, 2),
    ).toMatchObject({ a: { x: 3, y: 2 }, b: { x: 1, y: 4 } });
    expect(
      mirrorShape({ ...o, kind: 'circle', center: { x: 1, y: 2 }, radius: 1 }, 0),
    ).toMatchObject({ center: { x: -1, y: 2 } });
    expect(
      mirrorShape(
        {
          ...o,
          kind: 'polyline',
          closed: false,
          points: [
            { x: 1, y: 0 },
            { x: 2, y: 1 },
          ],
        },
        0,
      ),
    ).toMatchObject({
      points: [
        { x: -1, y: 0 },
        { x: -2, y: 1 },
      ],
    });
  });

  it('move keeps the grain; the box of shapes spans them all', () => {
    const r: DetailShape = { ...o, kind: 'rectangle', a: { x: 0, y: 0 }, b: { x: 10, y: 1.75 } };
    expect(moveShape(r, 1.5, -2)).toMatchObject({ a: { x: 1.5, y: -2 }, b: { x: 11.5, y: -0.25 } });
    const c: DetailShape = { ...o, kind: 'circle', center: { x: 20, y: 0 }, radius: 3 };
    expect(boxOfShapes([r, c])).toEqual({ minX: 0, minY: -3, maxX: 23, maxY: 3 });
    // A quarter arc 0 → π/2 of radius 2: box from (0, 0)… to (2, 2) about the origin.
    expect(
      shapeBox({ ...o, kind: 'arc', center: { x: 0, y: 0 }, radius: 2, start: 0, end: HALF_PI }),
    ).toMatchObject({ maxX: 2, maxY: 2 });
  });
});

describe('EZD-803 select: the smallest shape under the click first (plan rule)', () => {
  it('a point inside a small rectangle inside a big one lists the small one first', () => {
    const small: DetailShape = {
      ...o,
      id: '00000000-0000-4000-8000-000000000011',
      kind: 'rectangle',
      a: { x: 1, y: 1 },
      b: { x: 3, y: 3 },
    };
    const big: DetailShape = {
      ...o,
      id: '00000000-0000-4000-8000-000000000012',
      kind: 'rectangle',
      a: { x: 0, y: 0 },
      b: { x: 10, y: 10 },
    };
    const far: DetailShape = {
      ...o,
      id: '00000000-0000-4000-8000-000000000013',
      kind: 'line',
      a: { x: 20, y: 0 },
      b: { x: 30, y: 0 },
    };
    expect(shapesAt([big, small, far], { x: 2, y: 2 }, 0.25)).toEqual([small.id, big.id]);
    expect(shapesAt([big, small, far], { x: 25, y: 0.1 }, 0.25)).toEqual([far.id]);
  });
});
