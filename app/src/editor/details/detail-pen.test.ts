// EZD-816 (AC-EZD-816-1 "A roughly drawn rectangle stroke becomes four straight lines at right angles"; AC-EZD-816-2
// "with the toggle on, the raw stroke is kept."; S10 Tool: Freehand pen; vault/build/assumptions/EZD-816.md Settled
// "Numbers for AC-EZD-816-1": a rough rectangle inside the EZD-223 thresholds, four lines at 90°). The rough strokes
// are EZD-223's worked example (packages/geometry/src/sketch/clean.test.ts): an ideal shape plus a fixed hand wobble.
import { describe, expect, test } from 'vitest';
import { cleanStroke, type DetailShape, type Point } from '@ezdraft/geometry';
import { PEN_POINTS_MAX, cleanedShape, penShape, rawStrokeShape } from './detail-pen';

const WOBBLE = [0.6, -0.4, 0.9, -0.8, 0.2, -0.5, 1, -0.3, 0.1, -0.9, 0.7, -0.6, 0.4, -1, 0.8, -0.2];
const wobble = (i: number) => WOBBLE[i % WOBBLE.length]!;

function rough(path: readonly Point[], step: number, amp: number): Point[] {
  const out: Point[] = [];
  let k = 0;
  for (let s = 1; s < path.length; s++) {
    const a = path[s - 1]!;
    const b = path[s]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    const n = Math.max(1, Math.round(len / step));
    const nx = -(b.y - a.y) / len;
    const ny = (b.x - a.x) / len;
    for (let i = 0; i < n; i++) {
      const t = i / n;
      const w = wobble(k++) * amp;
      out.push({ x: a.x + (b.x - a.x) * t + nx * w, y: a.y + (b.y - a.y) * t + ny * w });
    }
  }
  const end = path[path.length - 1]!;
  out.push({ x: end.x + wobble(k) * amp * 0.5, y: end.y - wobble(k + 1) * amp * 0.5 });
  return out;
}

const DRAWN = {
  id: '00000000-0000-4000-8000-000000000001',
  role: 'cut' as const,
  layer: '00000000-0000-4000-8000-000000000002',
};
const onGrain = (v: number) => Number.isInteger(v * 16);

// The rough 48" x 36" rectangle: starts part way along the bottom and overshoots its start, as a hand does.
const RECT_STROKE = rough(
  [
    { x: 20, y: 0 },
    { x: 48, y: 0 },
    { x: 48, y: 36 },
    { x: 0, y: 36 },
    { x: 0, y: 0 },
    { x: 22, y: 0.5 },
  ],
  2,
  1,
);

const degBetween = (u: Point, v: Point) =>
  (Math.acos((u.x * v.x + u.y * v.y) / (Math.hypot(u.x, u.y) * Math.hypot(v.x, v.y))) * 180) /
  Math.PI;

describe('EZD-816 Freehand pen', () => {
  test('AC-EZD-816-1 a rough rectangle stroke becomes four straight lines at right angles', () => {
    const shape = penShape(DRAWN, RECT_STROKE, false, cleanStroke);
    expect(shape).not.toBeNull();
    if (shape === null) return;
    // Four straight lines: a closed polyline of four corners, on the active role and layer.
    expect(shape.kind).toBe('polyline');
    if (shape.kind !== 'polyline') return;
    expect(shape.closed).toBe(true);
    expect(shape.role).toBe('cut');
    expect(shape.layer).toBe(DRAWN.layer);
    expect(shape.points).toHaveLength(4);
    for (const p of shape.points) expect(onGrain(p.x) && onGrain(p.y)).toBe(true);
    // The corners of the ideal rectangle, within the 1" wobble.
    for (const w of [
      { x: 0, y: 0 },
      { x: 48, y: 0 },
      { x: 48, y: 36 },
      { x: 0, y: 36 },
    ]) {
      const near = shape.points.some((p) => Math.abs(p.x - w.x) <= 1 && Math.abs(p.y - w.y) <= 1);
      expect(near).toBe(true);
    }
    // Right angles: the 1/16" grain moves each coordinate at most 1/32", which on a 36" side turns it at most
    // atan(2 × √2/32 / 36); a corner's two sides together at most twice that.
    const grainTurn = 2 * ((Math.atan((2 * Math.SQRT2) / 32 / 36) * 180) / Math.PI);
    for (let i = 0; i < 4; i++) {
      const a = shape.points[i]!;
      const b = shape.points[(i + 1) % 4]!;
      const c = shape.points[(i + 2) % 4]!;
      const angle = degBetween({ x: a.x - b.x, y: a.y - b.y }, { x: c.x - b.x, y: c.y - b.y });
      expect(Math.abs(angle - 90)).toBeLessThanOrEqual(grainTurn);
    }
  });

  test('AC-EZD-816-2 with the toggle on, the raw stroke is kept', () => {
    const shape = penShape(DRAWN, RECT_STROKE, true, cleanStroke);
    expect(shape?.kind).toBe('stroke');
    if (shape?.kind !== 'stroke') return;
    // Every drawn point, on the grain, in order (the wobbled points are all more than 1/16" apart).
    expect(shape.points).toEqual(
      RECT_STROKE.map((p) => ({
        x: Math.floor(p.x * 16 + 0.5) / 16 + 0,
        y: Math.floor(p.y * 16 + 0.5) / 16 + 0,
      })),
    );
  });

  test('S10 Pen a stroke none of the rules fit stays raw', () => {
    // A zig-zag: open, not straight, not round.
    const zig = [
      { x: 0, y: 0 },
      { x: 10, y: 10 },
      { x: 20, y: 0 },
      { x: 30, y: 10 },
      { x: 40, y: 0 },
    ];
    expect(penShape(DRAWN, zig, false, cleanStroke)?.kind).toBe('stroke');
  });

  test('S10 Pen a rough line becomes a line between its ends', () => {
    const shape = penShape(
      DRAWN,
      rough(
        [
          { x: 0, y: 0 },
          { x: 60, y: 0 },
        ],
        2,
        0.5,
      ),
      false,
      cleanStroke,
    );
    expect(shape?.kind).toBe('line');
  });

  test('S10 Pen a sketch arc drawn clockwise is stored counter-clockwise with the same ends', () => {
    // A half circle of radius 10 about (0, 0), drawn from the top (90°) clockwise to the bottom (-90°).
    const arc = cleanedShape(DRAWN, {
      kind: 'arc',
      center: { x: 0, y: 0 },
      radius: 10,
      start: Math.PI / 2,
      sweep: -Math.PI,
    });
    expect(arc).toMatchObject({ kind: 'arc', center: { x: 0, y: 0 }, radius: 10 });
    if (arc?.kind !== 'arc') return;
    expect(arc.start).toBeCloseTo((3 * Math.PI) / 2, 12);
    expect(arc.end).toBeCloseTo(Math.PI / 2, 12);
  });

  test('S10 Pen a raw stroke drops repeats and is thinned to the schema cap', () => {
    expect(
      rawStrokeShape(DRAWN, [
        { x: 1, y: 1 },
        { x: 1.01, y: 1 },
      ]),
    ).toBeNull();
    const long: Point[] = [];
    for (let i = 0; i < PEN_POINTS_MAX * 2; i++) long.push({ x: i / 8, y: (i % 2) / 8 });
    const s = rawStrokeShape(DRAWN, long) as Extract<DetailShape, { kind: 'stroke' }>;
    expect(s.points).toHaveLength(PEN_POINTS_MAX);
    expect(s.points[0]).toEqual(long[0]);
    expect(s.points.at(-1)).toEqual(long.at(-1));
  });
});
