// EZD-816 (S10 Tool: Freehand pen "Strokes auto-clean to lines, arcs, circles, rectangles. Hold, or toggle, to keep the
// raw stroke."; AC-EZD-816-1, -2; vault/build/assumptions/EZD-816.md Settled rows): the detail Pen's stroke as a
// detail shape. The stroke is read by the plan Sketch's pointer steps (EZD-223 `reduceSketch`, its hold rule and
// Pencil only) and cleaned by EZD-223's `cleanStroke` with its fixed shares; this file only turns the result into a
// detail shape on the active line role, every point on the 1/16" grain (Q-0207). A cleaned rectangle becomes a
// closed polyline of its four corners (four straight lines at right angles; the drawn turn is kept); a raw stroke is
// a `stroke` shape, which stays 2D and is never a closed profile. Pure; no React, no DOM.
import {
  circleShape,
  lineShape,
  normalizeAngle,
  pointToGrain,
  polylineShape,
  toGrain,
  type DetailShape,
  type LineRole,
  type Point,
  type SketchShape,
} from '@ezdraft/geometry';

/** The detail schema's cap on a shape's points (schema/detail.ts POINTS_MAX). */
export const PEN_POINTS_MAX = 5000;

type Drawn = { id: string; role: LineRole; layer: string };

/** The stroke kept as drawn: on the grain, repeats dropped, thinned evenly to the cap. Null under two points. */
export function rawStrokeShape(o: Drawn, points: readonly Point[]): DetailShape | null {
  const pts: Point[] = [];
  for (const p of points.map(pointToGrain)) {
    const last = pts[pts.length - 1];
    if (last === undefined || last.x !== p.x || last.y !== p.y) pts.push(p);
  }
  if (pts.length < 2) return null;
  if (pts.length > PEN_POINTS_MAX) {
    const n = pts.length;
    const kept: Point[] = [];
    for (let i = 0; i < PEN_POINTS_MAX; i++)
      kept.push(pts[Math.round((i * (n - 1)) / (PEN_POINTS_MAX - 1))]!);
    return { ...o, kind: 'stroke', points: kept };
  }
  return { ...o, kind: 'stroke', points: pts };
}

/** A cleaned sketch shape as a detail shape; a shape that rounds away on the grain gives null. */
export function cleanedShape(o: Drawn, s: SketchShape): DetailShape | null {
  switch (s.kind) {
    case 'line':
      return lineShape(o, s.from, s.to);
    case 'circle':
      return circleShape(o, s.center, s.radius);
    case 'rectangle':
      return polylineShape(o, s.corners, true);
    case 'arc': {
      const r = toGrain(s.radius);
      if (!(r > 0) || s.sweep === 0) return null;
      // The detail arc runs counter-clockwise from start to end; a clockwise sweep swaps its ends.
      const from = s.sweep > 0 ? s.start : s.start + s.sweep;
      const to = s.sweep > 0 ? s.start + s.sweep : s.start;
      const start = normalizeAngle(from);
      const end = normalizeAngle(to);
      if (start === end) return circleShape(o, s.center, s.radius);
      return { ...o, kind: 'arc', center: pointToGrain(s.center), radius: r, start, end };
    }
    case 'raw':
      return rawStrokeShape(o, s.points);
  }
}

/**
 * The shape one finished Pen stroke makes: raw when the Keep raw switch is on or the pen was held (EZD-223 hold),
 * else the cleaned shape (`clean` is EZD-223's `cleanStroke`, loaded with the tool).
 */
export function penShape(
  o: Drawn,
  points: readonly Point[],
  raw: boolean,
  clean: (points: readonly Point[]) => SketchShape,
): DetailShape | null {
  return raw ? rawStrokeShape(o, points) : cleanedShape(o, clean(points));
}
