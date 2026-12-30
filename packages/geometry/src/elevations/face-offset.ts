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
