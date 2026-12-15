// EZD-208a Build step 1 (vault/plans/EZD-208a.md section 3 G1-G6; section 1 R2, R7): the pick shape of a wall or an
// opening, its distance to a point, its bounds and the box tests. Model inches, +x east, +y north.
// EZD-218 (AC-EZD-218-5; Q-0630 row 8): a room picks by its boundary ring.
// EZD-2114 (AC-EZD-2114-1): a duct run picks by its drawn outline (ductRunPickShape).
import type { Point } from '../schema';
import type { Rect } from '../snap/spatial-index';
import { coordsEqual, pointsEqual } from '../tolerance';
import { pointInRing } from '../rooms/area';
import { wallFaceLines, wallFaceOffsets, type WallObject } from '../walls/wall';
import type { OpeningObject } from '../openings/opening';
import { UTILITY_MARK_IN } from '../fixtures/utility-symbol';
import { fixtureOutline, type UtilityPointObject } from '../fixtures/fixtures';
import type { TileShowerObject } from '../fixtures/tile-shower';
import { poolCoping, type PoolObject } from '../fixtures/pool-drawing';
import { stairOutline, type StairObject } from '../fixtures/stair-drawing';
import type { GuardObject } from '../fixtures/guard-drawing';
import type { RampObject } from '../fixtures/ramp-drawing';
import type { LoftObject } from '../fixtures/loft-drawing';
import { blockingOutline, type BlockingObject } from '../fixtures/blocking';
import type { RoomObject } from '../rooms/sync';
import { ductPlanWidth, type DuctSize } from '../schema/duct-run';

export type PickShape =
  | { kind: 'quad'; points: readonly [Point, Point, Point, Point]; area: number }
  | { kind: 'bar'; from: Point; to: Point; area: 0 }
  | { kind: 'ring'; points: readonly Point[]; area: number };

function shoelace(points: readonly Point[]): number {
  let twice = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const q = points[(i + 1) % points.length]!;
    twice += p.x * q.y - q.x * p.y;
  }
  return Math.abs(twice / 2);
}

export function wallPickShape(wall: WallObject): PickShape | null {
  const { start, end } = wall.data.geometry;
  if (pointsEqual(start, end)) return null;
  const { left, right } = wallFaceLines(wall.data);
  const points: [Point, Point, Point, Point] = [left.start, left.end, right.end, right.start];
  return { kind: 'quad', points, area: shoelace(points) };
}

const faceOffsets = wallFaceOffsets;

export function openingPickShape(o: OpeningObject, host: WallObject | null): PickShape | null {
  const { center, hostWallId, axis } = o.data.geometry;
  const w = o.data.attributes.width;
  if (hostWallId === null) {
    const d = axis ?? { x: 1, y: 0 };
    return {
      kind: 'bar',
      from: { x: center.x - (w / 2) * d.x, y: center.y - (w / 2) * d.y },
      to: { x: center.x + (w / 2) * d.x, y: center.y + (w / 2) * d.y },
      area: 0,
    };
  }
  if (host === null) return null;
  const { start, end } = host.data.geometry;
  if (pointsEqual(start, end)) return null;
  const L = Math.hypot(end.x - start.x, end.y - start.y);
  const d = { x: (end.x - start.x) / L, y: (end.y - start.y) / L };
  const n = { x: -d.y, y: d.x };
  const { oL, oR } = faceOffsets(host);
  const sc = (center.x - start.x) * d.x + (center.y - start.y) * d.y;
  const lo = Math.max(0, sc - w / 2);
  const hi = Math.min(L, sc + w / 2);
  if (lo > hi || coordsEqual(lo, hi)) return null;
  const at = (s: number, o: number): Point => ({
    x: start.x + s * d.x + o * n.x,
    y: start.y + s * d.y + o * n.y,
  });
  return {
    kind: 'quad',
    points: [at(lo, oL), at(hi, oL), at(hi, oR), at(lo, oR)],
    area: (hi - lo) * host.data.attributes.thickness,
  };
}

function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

function vertices(shape: PickShape): readonly Point[] {
  return shape.kind === 'bar' ? [shape.from, shape.to] : shape.points;
}

function edges(shape: PickShape): [Point, Point][] {
  if (shape.kind === 'bar') return [[shape.from, shape.to]];
  const p = shape.points;
  return p.map((a, i): [Point, Point] => [a, p[(i + 1) % p.length]!]);
}

export function shapeDistance(shape: PickShape, p: Point): number {
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return Infinity;
  if (shape.kind !== 'bar' && pointInRing(p, shape.points)) return 0;
  let best = Infinity;
  for (const [a, b] of edges(shape)) best = Math.min(best, segmentDistance(p, a, b));
  return best;
}

export function shapeBounds(shape: PickShape): Rect {
  const pts = vertices(shape);
  return {
    minX: Math.min(...pts.map((q) => q.x)),
    minY: Math.min(...pts.map((q) => q.y)),
    maxX: Math.max(...pts.map((q) => q.x)),
    maxY: Math.max(...pts.map((q) => q.y)),
  };
}

function validRect(r: Rect): boolean {
  return (
    Number.isFinite(r.minX) &&
    Number.isFinite(r.minY) &&
    Number.isFinite(r.maxX) &&
    Number.isFinite(r.maxY) &&
    r.minX <= r.maxX &&
    r.minY <= r.maxY
  );
}

const within = (p: Point, r: Rect) =>
  p.x >= r.minX && p.x <= r.maxX && p.y >= r.minY && p.y <= r.maxY;

export function shapeInRect(shape: PickShape, rect: Rect): boolean {
  if (!validRect(rect)) return false;
  return vertices(shape).every((p) => within(p, rect));
}

const orient = (a: Point, b: Point, c: Point) =>
  Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));

const onSegment = (a: Point, b: Point, c: Point) =>
  Math.min(a.x, b.x) <= c.x &&
  c.x <= Math.max(a.x, b.x) &&
  Math.min(a.y, b.y) <= c.y &&
  c.y <= Math.max(a.y, b.y);

function segmentsMeet(a: Point, b: Point, c: Point, d: Point): boolean {
  const o1 = orient(a, b, c);
  const o2 = orient(a, b, d);
  const o3 = orient(c, d, a);
  const o4 = orient(c, d, b);
  if (o1 !== o2 && o3 !== o4) return true;
  if (o1 === 0 && onSegment(a, b, c)) return true;
  if (o2 === 0 && onSegment(a, b, d)) return true;
  if (o3 === 0 && onSegment(c, d, a)) return true;
  if (o4 === 0 && onSegment(c, d, b)) return true;
  return false;
}

export function shapeTouchesRect(shape: PickShape, rect: Rect): boolean {
  if (!validRect(rect)) return false;
  if (vertices(shape).some((p) => within(p, rect))) return true;
  const corners: Point[] = [
    { x: rect.minX, y: rect.minY },
    { x: rect.maxX, y: rect.minY },
    { x: rect.maxX, y: rect.maxY },
    { x: rect.minX, y: rect.maxY },
  ];
  if (shape.kind !== 'bar' && corners.some((c) => shapeDistance(shape, c) === 0)) return true;
  const rectEdges: [Point, Point][] = corners.map((c, i) => [c, corners[(i + 1) % 4]!]);
  return edges(shape).some(([a, b]) => rectEdges.some(([c, d]) => segmentsMeet(a, b, c, d)));
}

// EZD-234 Build (S03 Select "smallest object under the cursor"): a fixture picks by its outline, a utility point by
// the diamond it draws.
// EZD-649: and a skylight, which has a fixture's centre, axis, width and depth.
export function fixturePickShape(o: { data: Parameters<typeof fixtureOutline>[0] }): PickShape {
  const points = fixtureOutline(o.data);
  return { kind: 'quad', points, area: shoelace(points) };
}

// EZD-226 Build: a tile shower picks by its footprint.
export function tileShowerPickShape(o: TileShowerObject): PickShape {
  const [a, b, c, d] = o.data.geometry.footprint as [Point, Point, Point, Point];
  const points: [Point, Point, Point, Point] = [{ ...a }, { ...b }, { ...c }, { ...d }];
  return { kind: 'quad', points, area: shoelace(points) };
}

// EZD-659 (AC-EZD-659-3): a pool or spa picks by its coping ring, the outside of what it draws.
export function poolPickShape(o: PoolObject): PickShape | null {
  const points = poolCoping(o);
  if (points.length < 3) return null;
  const area = shoelace(points);
  return area > 0 ? { kind: 'ring', points, area } : null;
}

// EZD-645 (AC-EZD-645-3): a stair picks by its outline, bottom nosing to top riser.
export function stairPickShape(o: StairObject): PickShape {
  const points = stairOutline(o);
  return { kind: 'quad', points, area: shoelace(points) };
}

// EZD-647: a guard picks by its line. A pick shape has no open line, so the ring runs out along the points and back,
// every segment an edge and no inside (area 0, as a bar).
export function guardPickShape(o: GuardObject): PickShape {
  const pts = o.data.geometry.points.map((p) => ({ x: p.x, y: p.y }));
  const back = pts.slice(1, -1).reverse();
  return { kind: 'ring', points: [...pts, ...back], area: 0 };
}

// EZD-647: a ramp picks by its outline.
export function rampPickShape(o: RampObject): PickShape {
  const [a, b, c, d] = o.data.geometry.boundary as [Point, Point, Point, Point];
  const points: [Point, Point, Point, Point] = [{ ...a }, { ...b }, { ...c }, { ...d }];
  return { kind: 'quad', points, area: shoelace(points) };
}

// EZD-647: a loft picks by its outline; null when it has no area.
export function loftPickShape(o: LoftObject): PickShape | null {
  const points = o.data.geometry.boundary.map((p) => ({ x: p.x, y: p.y }));
  const area = shoelace(points);
  return area > 0 ? { kind: 'ring', points, area } : null;
}

// EZD-227 Build: blocking picks by its plan outline; null when its host is missing.
export function blockingPickShape(o: BlockingObject, host: WallObject | null): PickShape | null {
  const ring = blockingOutline(o, host);
  if (ring === null) return null;
  return { kind: 'quad', points: ring, area: shoelace(ring) };
}

// EZD-2043 (Q-0920): a utility point draws a circle UTILITY_MARK_IN across, so it picks by the square around it.
export function utilityPointPickShape(o: UtilityPointObject): PickShape {
  const { x, y } = o.data.geometry.point;
  const h = UTILITY_MARK_IN / 2;
  const points: [Point, Point, Point, Point] = [
    { x: x + h, y: y + h },
    { x: x - h, y: y + h },
    { x: x - h, y: y - h },
    { x: x + h, y: y - h },
  ];
  return { kind: 'quad', points, area: shoelace(points) };
}

// EZD-218: a room picks by its boundary; null for fewer than 3 points or no area.
export function roomPickShape(room: RoomObject): PickShape | null {
  const points = room.data.geometry.boundary.map((p) => ({ x: p.x, y: p.y }));
  if (points.length < 3) return null;
  const area = shoelace(points);
  if (!(area > 0)) return null;
  return { kind: 'ring', points, area };
}

// EZD-2114 (AC-EZD-2114-1): one side of a polyline, offset by `off` (left of its direction when positive). Each corner
// is mitred: the two offset lines meet on the corner's bisector; a corner that doubles back falls back to the plain
// offset. Moved here from the app's duct drawing (EZD-743), so the plan, the M1.0 sheet and the pick shape share it.
export function offsetPolyline(pts: readonly Point[], off: number): Point[] {
  const normals: Point[] = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[i + 1]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    normals.push(len === 0 ? { x: 0, y: 0 } : { x: -(b.y - a.y) / len, y: (b.x - a.x) / len });
  }
  return pts.map((p, i) => {
    const n1 = normals[Math.max(0, i - 1)]!;
    const n2 = normals[Math.min(normals.length - 1, i)]!;
    const sum = { x: n1.x + n2.x, y: n1.y + n2.y };
    const sl = Math.hypot(sum.x, sum.y);
    if (sl < 1e-9) return { x: p.x + n2.x * off, y: p.y + n2.y * off };
    const m = { x: sum.x / sl, y: sum.y / sl };
    const k = off / (m.x * n2.x + m.y * n2.y);
    return { x: p.x + m.x * k, y: p.y + m.y * k };
  });
}

// EZD-2114 (AC-EZD-2114-1): a duct run picks by the outline it draws, its two sides at the duct's plan width (a round
// duct's diameter, a rectangular duct's width), so a register or equipment at its end, being smaller, still picks
// first. Null for a run of no length.
export function ductRunPickShape(o: {
  data: { geometry: { points: readonly Point[] }; attributes: { size: DuctSize } };
}): PickShape | null {
  const pts = o.data.geometry.points.map((p) => ({ x: p.x, y: p.y }));
  if (pts.length < 2) return null;
  const half = ductPlanWidth(o.data.attributes.size) / 2;
  const left = offsetPolyline(pts, half);
  const right = offsetPolyline(pts, -half).reverse();
  const points = [...left, ...right];
  const area = shoelace(points);
  return area > 0 ? { kind: 'ring', points, area } : null;
}
