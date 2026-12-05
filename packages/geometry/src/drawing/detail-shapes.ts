// EZD-803 (S10 Controls Tool: Line, Tools: Polyline, Rectangle, Circle, Arc; "Mirror, copy, align ... Same as plan
// editor"; Q-0207 "Measurements are stored to 1/16""; vault/build/assumptions/EZD-803.md Settled "Shape tools",
// "Mirror, copy, align, select, undo"): the detail shape tools' geometry. Real inches, y up, angles in radians
// counter-clockwise from +x (the detail schema's arc). Every stored coordinate and length is on the 1/16" grain, so a
// typed 10" × 1 3/4" rectangle is exactly that size. Pure; no DOM.
import type { DetailData, DetailShape, LineRole, Point } from '../schema';
import { DRAWING_FONTS, measureTextPt } from './text';
import type { DrawingItem, LineWeightRole } from './types';
import type { Box } from '../dimensions/measure';

/** Q-0207: the storage grain, 1/16". */
export const DETAIL_GRAIN_IN = 1 / 16;

/** A length or coordinate on the 1/16" grain (halves go up, 03g). */
export const toGrain = (v: number): number => Math.floor(v * 16 + 0.5) / 16 + 0;
export const pointToGrain = (p: Point): Point => ({ x: toGrain(p.x), y: toGrain(p.y) });

const TAU = 2 * Math.PI;
/** An angle in [0, 2π). */
export const normalizeAngle = (a: number): number => {
  const r = a % TAU;
  return r < 0 ? r + TAU : r;
};

type Drawn = { id: string; role: LineRole; layer: string };

/** Line by two points. Null when both land on the same grain point. */
export function lineShape(o: Drawn, a: Point, b: Point): DetailShape | null {
  const p = pointToGrain(a);
  const q = pointToGrain(b);
  if (p.x === q.x && p.y === q.y) return null;
  return { ...o, kind: 'line', a: p, b: q };
}

/**
 * Line by a start, a typed length and an optional typed angle (degrees counter-clockwise from the page's horizontal).
 * Without an angle the line points at the cursor; with one, the side the cursor is on picks which way (Q-0560).
 */
export function typedLineEnd(
  start: Point,
  length: number,
  angleDeg: number | null,
  cursor: Point,
): Point {
  let dir: Point;
  if (angleDeg === null) {
    const dx = cursor.x - start.x;
    const dy = cursor.y - start.y;
    const d = Math.hypot(dx, dy);
    dir = d === 0 ? { x: 1, y: 0 } : { x: dx / d, y: dy / d };
  } else {
    const r = (angleDeg * Math.PI) / 180;
    dir = exactDirection(angleDeg) ?? { x: Math.cos(r), y: Math.sin(r) };
    if ((cursor.x - start.x) * dir.x + (cursor.y - start.y) * dir.y < 0)
      dir = { x: -dir.x, y: -dir.y };
  }
  return pointToGrain({ x: start.x + length * dir.x, y: start.y + length * dir.y });
}

// Exact directions for the square angles, so a typed 0 or 90 makes no float noise.
function exactDirection(deg: number): Point | null {
  if (deg === 0) return { x: 1, y: 0 };
  if (deg === 90) return { x: 0, y: 1 };
  return null;
}

/**
 * Rectangle from a corner and a typed width (across the page) and height (up and down). It grows from the corner
 * toward the cursor, right and down if the cursor has not moved (Q-0570 room rectangle rule).
 */
export function typedRectangle(
  o: Drawn,
  corner: Point,
  width: number,
  height: number,
  cursor: Point,
): DetailShape {
  const a = pointToGrain(corner);
  const w = toGrain(width);
  const h = toGrain(height);
  const sx = cursor.x < a.x ? -1 : 1;
  const sy = cursor.y > a.y ? 1 : -1;
  return { ...o, kind: 'rectangle', a, b: { x: a.x + sx * w, y: a.y + sy * h } };
}

/** Rectangle by two opposite corners; null when it has no width or no height. */
export function rectangleShape(o: Drawn, a: Point, b: Point): DetailShape | null {
  const p = pointToGrain(a);
  const q = pointToGrain(b);
  if (p.x === q.x || p.y === q.y) return null;
  return { ...o, kind: 'rectangle', a: p, b: q };
}

/** Circle by its centre and a radius (typed, or the distance to a second click); null when the radius is 0. */
export function circleShape(o: Drawn, center: Point, radius: number): DetailShape | null {
  const r = toGrain(radius);
  if (!(r > 0)) return null;
  return { ...o, kind: 'circle', center: pointToGrain(center), radius: r };
}

/** The circle through three points; null when they are on one line. */
export function circleThrough(
  a: Point,
  b: Point,
  c: Point,
): { center: Point; radius: number } | null {
  const d = 2 * (a.x * (b.y - c.y) + b.x * (c.y - a.y) + c.x * (a.y - b.y));
  if (Math.abs(d) < 1e-12) return null;
  const a2 = a.x * a.x + a.y * a.y;
  const b2 = b.x * b.x + b.y * b.y;
  const c2 = c.x * c.x + c.y * c.y;
  const center = {
    x: (a2 * (b.y - c.y) + b2 * (c.y - a.y) + c2 * (a.y - b.y)) / d,
    y: (a2 * (c.x - b.x) + b2 * (a.x - c.x) + c2 * (b.x - a.x)) / d,
  };
  return { center, radius: Math.hypot(a.x - center.x, a.y - center.y) };
}

// Which side of the line a→b the point p is on: > 0 left, < 0 right.
const side = (a: Point, b: Point, p: Point) =>
  (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);

// The arc of a circle from `start` to `end` passing on the `through` side; stored counter-clockwise.
function arcOn(
  o: Drawn,
  center: Point,
  radius: number,
  start: Point,
  end: Point,
  through: Point,
): DetailShape | null {
  const c = pointToGrain(center);
  const r = toGrain(radius);
  if (!(r > 0)) return null;
  const s = normalizeAngle(Math.atan2(start.y - c.y, start.x - c.x));
  const e = normalizeAngle(Math.atan2(end.y - c.y, end.x - c.x));
  if (s === e) return null;
  const t = normalizeAngle(Math.atan2(through.y - c.y, through.x - c.x));
  // Counter-clockwise from s to e passes t? Then s→e; else e→s.
  const ccw = normalizeAngle(t - s) < normalizeAngle(e - s);
  return ccw
    ? { ...o, kind: 'arc', center: c, radius: r, start: s, end: e }
    : { ...o, kind: 'arc', center: c, radius: r, start: e, end: s };
}

/** Arc through three clicked points (start, end, then a point on the arc); null when they are on one line. */
export function arcThroughPoints(
  o: Drawn,
  start: Point,
  end: Point,
  through: Point,
): DetailShape | null {
  const p = pointToGrain(start);
  const q = pointToGrain(end);
  const m = pointToGrain(through);
  const circle = circleThrough(p, q, m);
  if (circle === null) return null;
  return arcOn(o, circle.center, circle.radius, p, q, m);
}

/**
 * Arc from a start and end and a typed radius: the shorter arc, bulging to the side of the cursor. Null when the
 * radius is under half the chord (no such arc) or the ends meet.
 */
export function arcWithRadius(
  o: Drawn,
  start: Point,
  end: Point,
  radius: number,
  cursor: Point,
): DetailShape | null {
  const p = pointToGrain(start);
  const q = pointToGrain(end);
  const r = toGrain(radius);
  const chord = Math.hypot(q.x - p.x, q.y - p.y);
  if (chord === 0 || !(r > 0) || r < chord / 2) return null;
  const mid = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
  const ux = (q.x - p.x) / chord;
  const uy = (q.y - p.y) / chord;
  const left = { x: -uy, y: ux };
  const bulge = side(p, q, cursor) >= 0 ? 1 : -1;
  const h = Math.sqrt(Math.max(0, r * r - (chord / 2) * (chord / 2)));
  // The centre sits opposite the bulge, so the arc on the cursor's side is the shorter one.
  const center = { x: mid.x - bulge * h * left.x, y: mid.y - bulge * h * left.y };
  const sagittaPoint = { x: mid.x + bulge * (r - h) * left.x, y: mid.y + bulge * (r - h) * left.y };
  return arcOn(o, center, r, p, q, sagittaPoint);
}

/** Polyline by its clicked points (2 or more; 3 or more to close); null when too few distinct points. */
export function polylineShape(
  o: Drawn,
  points: readonly Point[],
  closed: boolean,
): DetailShape | null {
  const pts: Point[] = [];
  for (const p of points.map(pointToGrain)) {
    const last = pts[pts.length - 1];
    if (last === undefined || last.x !== p.x || last.y !== p.y) pts.push(p);
  }
  if (closed && pts.length > 1) {
    const first = pts[0]!;
    const last = pts[pts.length - 1]!;
    if (first.x === last.x && first.y === last.y) pts.pop();
  }
  if (pts.length < (closed ? 3 : 2)) return null;
  return { ...o, kind: 'polyline', points: pts, closed };
}

// ---- Outline, box, hit test ----

const ARC_STEP = Math.PI / 36;

/** The points along an arc from `start` to `end` counter-clockwise, ends included. */
export function arcOutline(center: Point, radius: number, start: number, end: number): Point[] {
  const sweep = normalizeAngle(end - start) || TAU;
  const n = Math.max(1, Math.ceil(sweep / ARC_STEP));
  const out: Point[] = [];
  for (let i = 0; i <= n; i++) {
    const a = start + (sweep * i) / n;
    out.push({ x: center.x + radius * Math.cos(a), y: center.y + radius * Math.sin(a) });
  }
  return out;
}

/** A shape's outline as segments. */
export function shapeSegments(s: DetailShape): [Point, Point][] {
  const chain = (pts: readonly Point[], close: boolean): [Point, Point][] => {
    const out: [Point, Point][] = [];
    for (let i = 1; i < pts.length; i++) out.push([pts[i - 1]!, pts[i]!]);
    if (close && pts.length > 2) out.push([pts[pts.length - 1]!, pts[0]!]);
    return out;
  };
  switch (s.kind) {
    case 'line':
      return [[s.a, s.b]];
    case 'rectangle':
      return chain(rectCorners(s.a, s.b), true);
    case 'polyline':
      return chain(s.points, s.closed);
    case 'stroke':
      return chain(s.points, false);
    case 'circle':
      return chain(arcOutline(s.center, s.radius, 0, TAU), false);
    case 'arc':
      return chain(arcOutline(s.center, s.radius, s.start, s.end), false);
  }
}

const rectCorners = (a: Point, b: Point): Point[] => [a, { x: b.x, y: a.y }, b, { x: a.x, y: b.y }];

const boxOfPoints = (pts: readonly Point[]): Box => ({
  minX: Math.min(...pts.map((p) => p.x)),
  minY: Math.min(...pts.map((p) => p.y)),
  maxX: Math.max(...pts.map((p) => p.x)),
  maxY: Math.max(...pts.map((p) => p.y)),
});

// Does the counter-clockwise sweep start→end include angle a?
const sweeps = (start: number, end: number, a: number) =>
  normalizeAngle(a - start) <= (normalizeAngle(end - start) || TAU);

/** A shape's bounding box (an arc's exact extremes). */
export function shapeBox(s: DetailShape): Box {
  switch (s.kind) {
    case 'line':
    case 'rectangle':
      return boxOfPoints([s.a, s.b]);
    case 'polyline':
    case 'stroke':
      return boxOfPoints(s.points);
    case 'circle':
      return {
        minX: s.center.x - s.radius,
        minY: s.center.y - s.radius,
        maxX: s.center.x + s.radius,
        maxY: s.center.y + s.radius,
      };
    case 'arc': {
      const at = (a: number): Point => ({
        x: s.center.x + s.radius * Math.cos(a),
        y: s.center.y + s.radius * Math.sin(a),
      });
      const pts = [at(s.start), at(s.end)];
      for (const q of [0, Math.PI / 2, Math.PI, (3 * Math.PI) / 2])
        if (sweeps(s.start, s.end, q)) pts.push(at(q));
      return boxOfPoints(pts);
    }
  }
}

export function boxOfShapes(shapes: readonly DetailShape[]): Box | null {
  if (shapes.length === 0) return null;
  const boxes = shapes.map(shapeBox);
  return {
    minX: Math.min(...boxes.map((b) => b.minX)),
    minY: Math.min(...boxes.map((b) => b.minY)),
    maxX: Math.max(...boxes.map((b) => b.maxX)),
    maxY: Math.max(...boxes.map((b) => b.maxY)),
  };
}

function distToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** Distance from p to the shape's outline. */
export function distanceToShape(s: DetailShape, p: Point): number {
  if (s.kind === 'circle')
    return Math.abs(Math.hypot(p.x - s.center.x, p.y - s.center.y) - s.radius);
  let best = Infinity;
  for (const [a, b] of shapeSegments(s)) best = Math.min(best, distToSegment(p, a, b));
  return best;
}

/** Is p inside the closed shape (a rectangle, circle or closed polyline)? Open shapes have no inside. */
export function insideShape(s: DetailShape, p: Point): boolean {
  if (s.kind === 'circle') return Math.hypot(p.x - s.center.x, p.y - s.center.y) < s.radius;
  if (s.kind === 'rectangle') {
    const b = shapeBox(s);
    return p.x > b.minX && p.x < b.maxX && p.y > b.minY && p.y < b.maxY;
  }
  if (s.kind !== 'polyline' || !s.closed) return false;
  let inside = false;
  const pts = s.points;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]!;
    const b = pts[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      inside = !inside;
  }
  return inside;
}

/**
 * The shapes under p, smallest first (box area), for the plan's click rule: a click selects the smallest object and
 * repeat clicks cycle outward. A shape is under p when its outline is within `tolerance` or p is inside it.
 */
export function shapesAt(shapes: readonly DetailShape[], p: Point, tolerance: number): string[] {
  const area = (s: DetailShape) => {
    const b = shapeBox(s);
    return (b.maxX - b.minX) * (b.maxY - b.minY);
  };
  return shapes
    .filter((s) => distanceToShape(s, p) <= tolerance || insideShape(s, p))
    .map((s) => ({ id: s.id, a: area(s) }))
    .sort((x, y) => x.a - y.a)
    .map((x) => x.id);
}

/** Endpoints (and a closed polyline's corners) and segment midpoints a cursor snaps to. */
export function shapeSnapPoints(s: DetailShape): { ends: Point[]; mids: Point[] } {
  const mid = (a: Point, b: Point): Point => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
  switch (s.kind) {
    case 'line':
      return { ends: [s.a, s.b], mids: [mid(s.a, s.b)] };
    case 'rectangle': {
      const c = rectCorners(s.a, s.b);
      return { ends: c, mids: c.map((p, i) => mid(p, c[(i + 1) % 4]!)) };
    }
    case 'polyline':
    case 'stroke': {
      const segs = shapeSegments(s);
      return { ends: [...s.points], mids: segs.map(([a, b]) => mid(a, b)) };
    }
    case 'circle':
      return { ends: [s.center], mids: [] };
    case 'arc': {
      const at = (a: number): Point => ({
        x: s.center.x + s.radius * Math.cos(a),
        y: s.center.y + s.radius * Math.sin(a),
      });
      return {
        ends: [at(s.start), at(s.end), s.center],
        mids: [at(s.start + normalizeAngle(s.end - s.start) / 2)],
      };
    }
  }
}

// ---- Mirror, move ----

/** The shape flipped left to right about the vertical line x = axisX (the plan's Mirror), on the grain. */
export function mirrorShape(s: DetailShape, axisX: number): DetailShape {
  const f = (p: Point): Point => pointToGrain({ x: 2 * axisX - p.x, y: p.y });
  switch (s.kind) {
    case 'line':
    case 'rectangle':
      return { ...s, a: f(s.a), b: f(s.b) };
    case 'polyline':
    case 'stroke':
      return { ...s, points: s.points.map(f) };
    case 'circle':
      return { ...s, center: f(s.center) };
    case 'arc':
      // A left-right flip turns a counter-clockwise sweep clockwise; swapping the ends keeps it counter-clockwise.
      return {
        ...s,
        center: f(s.center),
        start: normalizeAngle(Math.PI - s.end),
        end: normalizeAngle(Math.PI - s.start),
      };
  }
}

/** The shape moved by (dx, dy), on the grain. */
export function moveShape(s: DetailShape, dx: number, dy: number): DetailShape {
  const m = (p: Point): Point => pointToGrain({ x: p.x + dx, y: p.y + dy });
  switch (s.kind) {
    case 'line':
    case 'rectangle':
      return { ...s, a: m(s.a), b: m(s.b) };
    case 'polyline':
    case 'stroke':
      return { ...s, points: s.points.map(m) };
    case 'circle':
    case 'arc':
      return { ...s, center: m(s.center) };
  }
}

// ---- Drawing list ----

/**
 * S10 Line role row: Cut heavy, Beyond light, Hidden dashed, Center light. EZD-804 (Settled "Pen widths"): the drawing
 * list's own `center` role, so Center prints its long-short dashes.
 */
const WEIGHT: Readonly<Record<LineRole, LineWeightRole>> = {
  cut: 'cut',
  beyond: 'beyond',
  hidden: 'hidden',
  center: 'center',
};

/** EZD-912: the shown layers less the architect reference copy's (whose shapes draw through detailReferenceItems). */
export function detailModelLayers(
  d: Pick<DetailData, 'layers'>,
  shownLayers: ReadonlySet<string>,
): Set<string> {
  const out = new Set(shownLayers);
  for (const l of d.layers) if (l.reference === true) out.delete(l.id);
  return out;
}

/**
 * EZD-912 (Q-0786; vault/build/assumptions/EZD-912.md Settled "The gray copy"): the shapes and text on a shown
 * architect reference layer, on the `reference` drawing layer, so they print light gray: the lines at the lightest pen
 * (`dimension`, 0.13 mm), the text at its own size and turn (`modelInPerPt`: model inches per text point, the
 * annotation scale's; without it no text). Drawn first, under the model cut.
 */
export function detailReferenceItems(
  d: Pick<DetailData, 'layers' | 'shapes'> & Partial<Pick<DetailData, 'texts'>>,
  shownLayers: ReadonlySet<string>,
  modelInPerPt?: number,
): DrawingItem[] {
  const ref = new Set(d.layers.filter((l) => l.reference === true && shownLayers.has(l.id)).map((l) => l.id));
  if (ref.size === 0) return [];
  const items: DrawingItem[] = detailShapeItems(
    d.shapes.filter((s) => ref.has(s.layer)),
    ref,
  ).map((item) => ({ ...item, layer: 'reference' as const, role: 'dimension' as const }));
  if (modelInPerPt === undefined || !(modelInPerPt > 0)) return items;
  for (const t of d.texts ?? []) {
    if (!ref.has(t.layer) || t.heightIn === undefined) continue;
    const sizePt = t.heightIn / modelInPerPt;
    items.push({
      kind: 'text',
      layer: 'reference',
      objectId: t.id,
      text: t.text,
      font: 'dm-mono-400',
      sizePt,
      widthPt: measureTextPt(DRAWING_FONTS['dm-mono-400'], t.text, sizePt),
      at: { x: t.position.x, y: t.position.y },
      rotationDeg: t.rotationDeg ?? 0,
      align: 'center',
    });
  }
  return items;
}

/** A detail's shapes as EZD-238 drawing items (real inches), only those on a shown layer. */
export function detailShapeItems(
  shapes: readonly DetailShape[],
  shownLayers: ReadonlySet<string>,
): DrawingItem[] {
  const items: DrawingItem[] = [];
  for (const s of shapes) {
    if (!shownLayers.has(s.layer)) continue;
    const base = { layer: 'new' as const, objectId: s.id, role: WEIGHT[s.role] };
    if (s.kind === 'circle') {
      items.push({
        ...base,
        kind: 'arc',
        center: s.center,
        radius: s.radius,
        startAngle: 0,
        endAngle: 360,
      });
    } else if (s.kind === 'arc') {
      const deg = (a: number) => (a * 180) / Math.PI;
      items.push({
        ...base,
        kind: 'arc',
        center: s.center,
        radius: s.radius,
        startAngle: deg(s.start),
        endAngle: deg(s.end),
      });
    } else {
      for (const [from, to] of shapeSegments(s)) items.push({ ...base, kind: 'line', from, to });
    }
  }
  return items;
}
