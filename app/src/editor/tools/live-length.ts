// EZD-3067 (2.5D build spec "Behavior"; AC-EZD-3067-2): the length of the wall segment being drawn, from the last
// corner to the snapped cursor, read from the drawing frame. Null with no corner placed, before the cursor is on the
// plan, and for a rectangle frame.
import type { LiveLength } from '../typed-entry/live-length';
import type { DrawingController, DrawingFrame } from './drawing-controller';

export function segmentLength(frame: DrawingFrame | null): number | null {
  if (frame === null || frame.rect || frame.from === null || frame.to === null) return null;
  return Math.hypot(frame.to.x - frame.from.x, frame.to.y - frame.from.y);
}

// The bar's subscription: the current frame at once, then every frame.
export function wallLiveLength(
  controller: Pick<DrawingController, 'getFrame' | 'onFrame'>,
): LiveLength {
  return (listener) => {
    listener(segmentLength(controller.getFrame()));
    return controller.onFrame((frame) => listener(segmentLength(frame)));
  };
}
