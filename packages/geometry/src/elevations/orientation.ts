// EZD-3016 (2.5D build spec "Geometry and height rules > Elevation orientation": "An elevation is viewed from inside
// the room, facing the wall. Elevation x runs left to right for that viewer. If the wall's direction points to the
// viewer's left, offsets are mirrored"; AC-EZD-3016-1 to -4): the one rule every elevation of a wall face reads, built
// on the wall frame (walls/frame.ts, EZD-3015). The viewer stands on the face's side (its inside normal points at
// them) and looks back at the wall, against that normal. x = offset when the wall's direction points to the viewer's
// right; x = inside length - offset when it points to their left. Cabinet runs on the face do not change it.
import type { Point } from '../schema';
import {
  wallDirection,
  wallInsideLength,
  wallInsideNormal,
  type WallFaceSide,
} from '../walls/frame';
import type { WallObject } from '../walls/wall';

// The elevation's x for an offset s (inches from the wall's start along its line): x = offset + along * s.
export type Frame = { offset: number; along: 1 | -1 };

/**
 * Whether the wall's direction points to the viewer's left on this face: the viewer faces -n, so their right is
 * (-n.y, n.x). That is the 'left' face (normal left of the direction); false for a zero-length wall.
 */
export function elevationMirrored(wall: WallObject, side: WallFaceSide): boolean {
  const u = wallDirection(wall);
  const n = wallInsideNormal(wall, side);
  if (u === null || n === null) return false;
  const right: Point = { x: -n.y, y: n.x };
  return u.x * right.x + u.y * right.y < 0;
}

/** The face's frame: {0, 1} when not mirrored, {inside length, -1} when mirrored. */
export function elevationFrameOf(
  wall: WallObject,
  side: WallFaceSide,
  walls: readonly WallObject[],
): Frame {
  return elevationMirrored(wall, side)
    ? { offset: wallInsideLength(wall, side, walls), along: -1 }
    : { offset: 0, along: 1 };
}

/** The elevation x of an offset on a wall face, viewed from the room on that face's side. */
export function elevationX(
  wall: WallObject,
  side: WallFaceSide,
  offset: number,
  walls: readonly WallObject[],
): number {
  const f = elevationFrameOf(wall, side, walls);
  return f.offset + f.along * offset;
}
