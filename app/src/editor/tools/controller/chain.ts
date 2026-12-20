// EZD-1919: the snapped press, release and touch steps the wall, room rectangle and duct run tools share
// (EZD-210b "Pointer to input", "Apply a step"), and their frame.
import { snap, wallLength, type WallObject } from '@ezdraft/geometry';
import type { MessageKey } from '../../../server/messages/catalog';
import type { PlanPointerEvent } from '../../plan/input';
import { idKey } from '../../shared/ids';
import {
  gapLastWallId,
  snapMarker,
  wallEditChanges,
  type ToolContext,
  type ToolInput,
} from '../index';
import {
  markerWallDirection,
  newStatus,
  referenceSnap,
  refreshDrawingIds,
  type DrawingCore,
  type SnapContext,
} from './core';
import type { DrawingFrame } from './types';
import type { Point } from '@ezdraft/geometry';

export const toolContext = (c: DrawingCore, level: string): ToolContext => ({
  level,
  newId: c.newId,
  objects: c.models,
  status: newStatus(c),
  // EZD-3003: new walls stand at the project's wall height.
  ...wallHeightOf(c),
});

const wallHeightOf = (c: DrawingCore): { wallHeight?: number } => {
  const h = c.wallHeight();
  return typeof h === 'number' && Number.isFinite(h) && h > 0 ? { wallHeight: h } : {};
};

// One pointer event as tool input: a touch presses and releases on the lift, mouse and pen on press and release.
export function chainPointer(
  c: DrawingCore,
  event: PlanPointerEvent,
  context: SnapContext,
  input: (i: ToolInput) => void,
): void {
  const result = snap(c.index, {
    cursor: event.model,
    pixelsPerInch: c.handle.getPixelsPerInch(),
    anchor: context.anchor,
    referenceDirection: context.referenceDirection,
    settings: c.snapSettings(),
    // EZD-902: the shown architect reference joins the snap.
    reference: referenceSnap(c),
  });
  c.lastSnap = result;
  c.lastContext = context;
  const at = result.point;
  if (event.pointerType === 'touch') {
    if (event.kind === 'down') c.touchPoint = at;
    else if (event.kind === 'move') input({ type: 'move', at });
    else if (event.kind === 'up' && c.touchPoint !== null) {
      const pressed = c.touchPoint;
      c.touchPoint = null;
      input({ type: 'press', at: pressed });
      input({ type: 'release', at });
    } else if (event.kind === 'cancel') c.touchPoint = null;
  } else if (event.kind === 'down') input({ type: 'press', at });
  else if (event.kind === 'up') input({ type: 'release', at });
  else if (event.kind === 'move') input({ type: 'move', at });
  else if (event.kind === 'dblclick') input({ type: 'double' });
  c.emitFrame();
}

export function chainFrame(c: DrawingCore, from: Point | null, rect: boolean): DrawingFrame {
  const marker = c.lastSnap === null ? null : snapMarker(c.lastSnap, c.lastContext);
  return {
    rect,
    from,
    to: c.lastSnap === null ? null : c.lastSnap.point,
    marker,
    anchor: c.lastContext.anchor,
    referenceDirection: c.lastContext.referenceDirection,
    wallDirection: markerWallDirection(c, marker?.wallId),
    opening: null,
  };
}

// A wall or room rectangle step: its walls as one edit, the chain's gap selected when it ends, its message, its exit.
export function finishStep(
  c: DrawingCore,
  step: { walls: WallObject[]; message: MessageKey | null; exit: boolean },
): void {
  const before = c.drawingIds; // EZD-213c D-Finish
  if (step.walls.length > 0 && c.level !== null) {
    const last = step.walls[step.walls.length - 1]!;
    // EZD-294 Build step 15: new walls are numbered from the store's highs.
    c.store.applyEdit(
      wallEditChanges(
        c.store.getState().objects,
        c.level,
        step.walls,
        c.newId,
        c.store.getState().numberHighs,
        newStatus(c),
      ),
    );
    c.setUi({ lastLength: wallLength(last.data.geometry) });
  }
  refreshDrawingIds(c);
  // EZD-213c D-Finish: a chain that ended and left a gap selects the gap's last wall.
  const lastDrawn = before[before.length - 1];
  if (lastDrawn !== undefined && !c.drawingIds.some((id) => idKey(id) === idKey(lastDrawn))) {
    const box = c.ui.boxes.find((b) => b.wallIds.some((id) => idKey(id) === idKey(lastDrawn)));
    const id = box === undefined ? null : gapLastWallId(box);
    if (id !== null) c.link?.select([id]);
  }
  if (step.message !== null) c.deps.onMessage(step.message);
  if (step.exit) c.selectTool(null);
}
