// EZD-3015 (2.5D build spec "Geometry and height rules > Walls", read with audit decision row 1 "Keep inside-face"):
// a wall's frame, the one module every view and the takeoff use. Direction u runs start to end; the inside normal
// points into the room a face bounds; the inside length runs along that face between the corners where the joined
// walls meet it; an offset is measured from the wall's start along its line. Model inches, +x east, +y north.
// Rules the spec leaves open are in vault/build/assumptions/EZD-3015.md.
import type { Point } from '../schema';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { findWallJoins, type WallEnd } from './joins';
import { wallFaceLines, wallLength, type WallLine, type WallObject } from './wall';

const tol = COMPARISON_TOLERANCE_IN;

export type WallFaceSide = 'left' | 'right';

const sameId = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** The unit vector from the wall's start to its end; null for a zero-length wall (1/64"). */
export function wallDirection(wall: WallObject): Point | null {
  const { start, end } = wall.data.geometry;
  const L = wallLength(wall.data.geometry);
  if (L <= tol) return null;
  return { x: (end.x - start.x) / L, y: (end.y - start.y) / L };
}

/**
 * The face that bounds the wall's own room: the side away from the thickness ('right' thickness -> 'left' face,
 * 'left' -> 'right'). A 'center' wall faces a room on each side; its default is 'left'.
 */
export function wallInsideSide(wall: WallObject): WallFaceSide {
  return wall.data.attributes.thicknessSide === 'left' ? 'right' : 'left';
}

/**
 * The unit normal of a face, pointing away from the wall into the room that face bounds: the left normal (-uy, ux)
 * for the 'left' face, its negative for the 'right'. With no side, the wall's inside face (wallInsideSide). Null
 * for a zero-length wall.
 */
export function wallInsideNormal(wall: WallObject, side?: WallFaceSide): Point | null {
  const u = wallDirection(wall);
  if (u === null) return null;
  const s = side ?? wallInsideSide(wall);
  return s === 'left' ? { x: -u.y, y: u.x } : { x: u.y, y: -u.x };
}

// Where line `b` crosses the line through `a`, as a distance along `a` from its start (unit `u`); null when parallel.
function crossingAlong(a: WallLine, u: Point, b: WallLine): number | null {
  const ex = b.end.x - b.start.x;
  const ey = b.end.y - b.start.y;
  const denom = u.x * ey - u.y * ex;
  if (Math.abs(denom) <= 1e-12) return null;
  return ((b.start.x - a.start.x) * ey - (b.start.y - a.start.y) * ex) / denom;
}

/**
 * The length of one face between the corners at its two ends, measured along the face. At each end, a wall joined
 * there (corner or tee-into) that lies on this face's side meets the face at its near face line, so the face stops
 * short (thickness/2 past a 'center' corner); a corner wall on the other side wraps it, so the face runs to that
 * wall's far face line. A tee-into wall runs across both sides and meets both faces. A collinear wall or a free end
 * leaves the face ending at the wall's own endpoint. Walls teed onto the middle of the face do not shorten it.
 * Zero for a zero-length wall.
 */
export function wallInsideLength(
  wall: WallObject,
  side: WallFaceSide | undefined,
  walls: readonly WallObject[],
): number {
  const range = wallInsideRange(wall, side, walls);
  return range === null ? 0 : Math.max(0, range[1] - range[0]);
}

/**
 * EZD-3020: the same face's ends as offsets from the wall's start (wallInsideLength is their difference), so a
 * placement along the face can be clamped to it. Null for a zero-length wall.
 */
export function wallInsideRange(
  wall: WallObject,
  side: WallFaceSide | undefined,
  walls: readonly WallObject[],
): readonly [start: number, end: number] | null {
  const u = wallDirection(wall);
  if (u === null) return null;
  const s = side ?? wallInsideSide(wall);
  const n = wallInsideNormal(wall, s)!;
  const L = wallLength(wall.data.geometry);
  const face = wallFaceLines(wall.data)[s];
  const joins = findWallJoins(walls, wall.id);
  const bound = (end: WallEnd): number => {
    const sign = end === 'start' ? 1 : -1; // +1: larger along is further into the wall
    const met: number[] = [];
    const wrapped: number[] = [];
    for (const j of joins) {
      if ((j.kind !== 'corner' && j.kind !== 'tee-into') || j.end !== end) continue;
      const other = walls.find((w) => sameId(w.id, j.otherId));
      if (other === undefined) continue;
      const faces = wallFaceLines(other.data);
      const a = crossingAlong(face, u, faces.left);
      const b = crossingAlong(face, u, faces.right);
      if (a === null || b === null) continue;
      const inner = sign > 0 ? Math.max(a, b) : Math.min(a, b);
      const outer = sign > 0 ? Math.min(a, b) : Math.max(a, b);
      if (j.kind === 'tee-into') {
        met.push(inner);
        continue;
      }
      // The other wall's far end: on this face's side when it lies along the face's normal from the joint.
      const g = other.data.geometry;
      const far = j.otherEnd === 'start' ? g.end : g.start;
      const joint = wall.data.geometry[end];
      const toward = (far.x - joint.x) * n.x + (far.y - joint.y) * n.y;
      if (toward > tol) met.push(inner);
      else if (toward < -tol) wrapped.push(outer);
    }
    const pick = (xs: number[], inward: boolean) =>
      sign > 0 === inward ? Math.max(...xs) : Math.min(...xs);
    if (met.length > 0) return pick(met, true);
    if (wrapped.length > 0) return pick(wrapped, false);
    return end === 'start' ? 0 : L;
  };
  return [bound('start'), bound('end')];
}

/** The offset of `point`: inches from the wall's start to the point's foot along the wall; 0 on a zero-length wall. */
export function offsetOfPoint(wall: WallObject, point: Point): number {
  const u = wallDirection(wall);
  if (u === null) return 0;
  const start = wall.data.geometry.start;
  return (point.x - start.x) * u.x + (point.y - start.y) * u.y;
}

/**
 * The point `offset` inches from the wall's start: on the wall's stored line with no side (the inside face of a
 * 'left' or 'right' wall), or on the given face line. A zero-length wall gives its start.
 */
export function pointAtOffset(wall: WallObject, offset: number, side?: WallFaceSide): Point {
  const u = wallDirection(wall) ?? { x: 0, y: 0 };
  const from = side === undefined ? wall.data.geometry.start : wallFaceLines(wall.data)[side].start;
  return { x: from.x + u.x * offset, y: from.y + u.y * offset };
}
