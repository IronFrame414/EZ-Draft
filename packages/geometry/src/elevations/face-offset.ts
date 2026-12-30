// EZD-3049 (2.5D build spec "Input and editing > Placement behavior": "Device in elevation: clicking the wall places the
// item at the click's offset and its default height, not the click's height"; AC-EZD-3049-3): the offset along the
// wall that an elevation x stands for, the inverse of the face frame (EZD-3016) faceDevices draws with. On a face that
// is not mirrored the offset is x; on a mirrored one it is inside length - x. An x outside the face's inside length
// (0 to insideLength, ends included) is on no part of the wall face and gives null. The click's y is not read.
import type { ElevationFace } from './faces';

/** The offset (inches from the wall's start along its line) under elevation x on `face`; null outside the face. */
export function faceOffsetAt(
  face: Pick<ElevationFace, 'frame' | 'insideLength'>,
  x: number,
): number | null {
  if (!Number.isFinite(x) || x < 0 || x > face.insideLength) return null;
  // x = frame.offset + frame.along * offset, with along 1 or -1 (+ 0 stores 0, never -0).
  return (x - face.frame.offset) * face.frame.along + 0;
}

// EZD-3051 (2.5D build spec "Input and editing > Placement behavior": "It is then dragged to adjust offset and height
// in 1" steps"; "Editing": "Dragging moves ... devices on the wall face"; AC-EZD-3051-1, -3): where a drag on `face`
// puts a wall device that started at (offset, height) when the pointer has moved (dx, dy) elevation inches (x left to
// right for the viewer, y up). The offset moves with dx through the face's frame (against it on a mirrored face) and
// the height with dy; each is rounded to the nearest 1" and then held inside the face: the offset from 0 to the inside
// length (ends included, so a drag past the end stops at the inside length even when it is not a whole inch), the
// height from 1" up to the last whole inch below the wall's height (vault/build/assumptions/EZD-3051.md).

/** A wall device's place on its face: inches along the wall's line from its start, and height to centre. */
export type FacePlace = { readonly offset: number; readonly height: number };

/** The place a drag of (dx, dy) elevation inches gives a device that started at `start` on `face`. */
export function faceDragPlace(
  face: Pick<ElevationFace, 'frame' | 'insideLength' | 'height'>,
  start: FacePlace,
  dx: number,
  dy: number,
): FacePlace {
  const offset = Math.round(start.offset + dx * face.frame.along);
  const height = Math.round(start.height + dy);
  const top = Math.max(1, Math.ceil(face.height) - 1);
  return {
    offset: Math.min(face.insideLength, Math.max(0, offset)) + 0,
    height: Math.min(top, Math.max(1, height)),
  };
}
