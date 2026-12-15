// EZD-1919: what the drawing controller does under Select, with no tool on (EZD-212c D9-D14; EZD-211b Select
// seam): the frame of one selected wall or opening, its resize handles and their drags, the door's arc and dot,
// typed handle and chip entries, and the link to the selection controller.
// EZD-2114 (AC-EZD-2114-2, -3): one selected duct run shows its point handles (with Edit model and the lock), and a
// handle drag moves that point as one edit; it has no chips and no typed entry.
import {
  DOOR_TARGET_PX,
  PRESS_MOVE_PX,
  doorTargetAt,
  flipHand,
  flipSwing,
  formatChipDistance,
  selectionChips,
  wallChips,
  type ChipSide,
  type OpeningObject,
} from '@ezdraft/geometry';
import type { PlanPointerEvent } from '../../plan/input';
import type { TypedValues } from '../../typed-entry/typed-entry';
import { idKey } from '../../shared/ids';
import {
  chipEntryOutcome,
  entryValue,
  fixedPoint,
  handleAt,
  hingeHandle,
  openingChange,
  previewShapes,
  resizeByPoint,
  resizeBySize,
  resizeHandles,
  sizeChipNormal,
  snapMarker,
  type ResizeHandle,
  type ResizeOutcome,
  type SelectionFrame,
} from '../index';
import {
  EMPTY_FRAME,
  NO_CONTEXT,
  findOpening,
  findWall,
  labelBoxes,
  markerWallDirection,
  moveModels,
  type DrawingCore,
} from './core';
import { afterOf, applyMove, moveFrame, moveSnap } from './move';
import { isOpeningTool, selectedOpeningFrame } from './opening';
import { openTextEdit } from './text';
import type { DrawingFrame, SelectionLink } from './types';

// The one selected door under Select (D:Select seam).
function selectedDoor(c: DrawingCore): OpeningObject | null {
  if (c.link === null) return null;
  const ids = c.link.getUi().ids;
  if (ids.length !== 1) return null;
  const o = findOpening(c, ids[0]!);
  return o !== null && o.data.attributes.kind === 'door' ? o : null;
}

// EZD-2114: the objects with resize handles: walls, openings and duct runs.
const handled = (type: string) => type === 'wall' || type === 'opening' || type === 'duct_run';

// EZD-212c D9: one selected wall or opening at rest.
function restFrame(c: DrawingCore): DrawingFrame | null {
  if (c.link === null || c.level === null) return null;
  const ids = c.link.getUi().ids;
  if (ids.length !== 1) return null;
  const id = ids[0]!;
  const from = moveModels(c);
  const o = from.find((x) => handled(x.type) && idKey(x.id) === idKey(id));
  if (o === undefined) return null;
  const selection: SelectionFrame = {
    handles: c.enabled ? resizeHandles(from, ids).map((h) => h.at) : [],
    active: null,
    wallChips: o.type === 'wall' ? wallChips(from, o.id) : [],
    size: null,
    labels: o.type === 'wall' ? labelBoxes(c) : [],
  };
  const opening =
    o.type === 'opening'
      ? selectedOpeningFrame(c, o, from, o.data.attributes.kind === 'door' && c.enabled)
      : null;
  return { ...EMPTY_FRAME, preview: [], opening, selection };
}

// EZD-212c D12: a handle drag.
function handleFrame(c: DrawingCore, outcome: ResizeOutcome | null, h: ResizeHandle): DrawingFrame {
  const marker = c.lastSnap === null ? null : snapMarker(c.lastSnap, c.lastContext);
  const changed = outcome !== null && outcome.ok ? outcome.changed : null;
  const after = afterOf(c, changed ?? []);
  let size: SelectionFrame['size'] = null;
  if (h.kind === 'opening' && changed !== null && outcome !== null) {
    const o = changed.find((x) => x.type === 'opening' && idKey(x.id) === idKey(h.id));
    const normal = sizeChipNormal(after, h.id);
    if (o !== undefined && o.type === 'opening' && normal !== null)
      size = { at: o.data.geometry.center, normal, text: formatChipDistance(outcome.size) };
  }
  const handles = resizeHandles(after, [h.id]);
  const active =
    h.kind === 'wall'
      ? h.end === 'start'
        ? 0
        : 1
      : h.kind === 'duct'
        ? handles.findIndex((x) => x.kind === 'duct' && x.index === h.index)
        : h.jamb === 'lo'
          ? 0
          : 1;
  return {
    rect: false,
    from: null,
    to: null,
    marker,
    anchor: fixedPoint(moveModels(c), h),
    referenceDirection: null,
    wallDirection: markerWallDirection(c, marker?.wallId),
    preview:
      changed !== null && c.level !== null ? previewShapes(moveModels(c), c.level, changed) : [],
    opening: null,
    selection: {
      handles: handles.map((x) => x.at),
      active,
      wallChips: h.kind === 'wall' ? wallChips(after, h.id) : [],
      size,
      labels: h.kind === 'wall' ? labelBoxes(c) : [],
    },
  };
}

// The frame with no tool on: a Select drag, a handle drag, or the selection at rest.
export function selectFrame(c: DrawingCore): DrawingFrame | null {
  if (c.drag !== null) return moveFrame(c, c.drag.base, c.drag.ids);
  const claim = c.claim;
  if (claim !== null && claim.handle !== null && claim.moved && !claim.done)
    return handleFrame(c, claim.outcome, claim.handle);
  return restFrame(c);
}

// EZD-212c D13: a size typed during a handle drag, or a chip's typed distance.
export function typedEntry(c: DrawingCore, values: TypedValues): void {
  const entry = c.ui.entry;
  if (entry === null) return;
  const v = entryValue(entry, values);
  if (entry.kind === 'handle') {
    const claim = c.claim;
    if (v === null || claim === null || claim.handle === null) return;
    const r = resizeBySize(moveModels(c), claim.handle, v);
    claim.done = true;
    c.setUi({ entry: null });
    applyMove(c, r);
    c.emitFrame();
    return;
  }
  const r = chipEntryOutcome(moveModels(c), entry, v);
  c.setUi({ entry: null });
  if (r !== null) applyMove(c, r);
  c.emitFrame();
}

export function startChipEntry(c: DrawingCore, side: ChipSide): void {
  if (c.disposed || !c.enabled || c.tool !== null || c.ui.pick !== null || c.claim !== null) return;
  if (c.link === null) return;
  const ids = c.link.getUi().ids;
  if (ids.length !== 1) return;
  const from = moveModels(c);
  if (!selectionChips(from, ids).some((x) => x.side === side)) return;
  const o = from.find((x) => idKey(x.id) === idKey(ids[0]!));
  if (o === undefined) return;
  const objectKind =
    o.type === 'wall' ? 'wall' : o.type === 'opening' ? openingUiKind(o.data.attributes.kind) : null;
  if (objectKind === null) return;
  c.setUi({ entry: { kind: 'chip', id: o.id, objectKind, side } });
}

export function cancelEntry(c: DrawingCore): void {
  if (c.disposed) return;
  c.claim = null;
  c.setUi({ entry: null });
  c.emitFrame();
}

// D:spaceTap with no tool on: Space flips the one selected door's swing.
export function flipSelectedDoor(c: DrawingCore): boolean {
  const door = selectedDoor(c);
  if (door === null) return false;
  const flipped = flipSwing(door);
  if (flipped === null) return false;
  c.store.applyEdit([openingChange(flipped)]);
  c.emitFrame();
  return true;
}

// D:Select seam.
export function attachSelection(
  c: DrawingCore,
  next: SelectionLink | null,
  state: { unsubscribe: (() => void) | null },
): void {
  state.unsubscribe?.();
  state.unsubscribe = null;
  c.link = next;
  if (next === null || c.disposed) return;
  // EZD-216 (S03 canvas "Double-click | Edits the object in place"; AC-EZD-216-3): a double-click on a dimension or
  // a note opens the text box on it.
  const offDouble = next.onDoubleClick?.((id) => {
    if (c.tool === null) openTextEdit(c, id);
  });
  const offChange = next.subscribe(() => {
    if (c.disposed) return;
    c.claim = null;
    c.setUi({ doorTarget: null });
    // EZD-212c D14: an entry ends when the selection is no longer its one object, and a handle entry always.
    const entry = c.ui.entry;
    if (entry !== null) {
      const ids = next.getUi().ids;
      const same = ids.length === 1 && idKey(ids[0]!) === idKey(entry.id);
      if (!same || entry.kind === 'handle') cancelEntry(c);
    }
    if (isOpeningTool(c.tool) || c.tool === null) c.emitFrame();
  });
  state.unsubscribe = () => {
    offChange();
    offDouble?.();
  };
  // EZD-423: the editor attaches the selection when this engine loads, which may be after the first selection;
  // what is already selected draws its frame at once.
  if (next.getUi().ids.length > 0 && c.tool === null) c.emitFrame();
}

export function claimSelectPointer(c: DrawingCore, event: PlanPointerEvent): boolean {
  if (c.disposed || !c.enabled || c.tool !== null || c.ui.pick !== null || c.link === null) {
    c.claim = null;
    return false;
  }
  // D11: one selected wall or opening.
  const ids = c.link.getUi().ids;
  const from = moveModels(c);
  const one =
    ids.length === 1
      ? from.find((x) => handled(x.type) && idKey(x.id) === idKey(ids[0]!))
      : undefined;
  if (one === undefined) {
    c.claim = null;
    return false;
  }
  const door = selectedDoor(c);
  const host = door === null ? null : findWall(c, door.data.geometry.hostWallId);
  const tol = DOOR_TARGET_PX / c.handle.getPixelsPerInch();
  const touch = event.pointerType === 'touch';
  if (touch) c.setUi({ doorTarget: null });
  if (c.claim === null) {
    if (event.kind === 'move' && !touch) {
      if (door !== null) c.setUi({ doorTarget: doorTargetAt(door, host, event.model, tol) });
      return false;
    }
    if (event.kind === 'down') {
      const screen = { x: event.screen.x, y: event.screen.y };
      const t = door === null ? null : doorTargetAt(door, host, event.model, tol);
      const press = { screen, moved: false, done: false, outcome: null };
      if (t === 'dot' && door !== null) {
        c.claim = { ...press, target: 'dot', handle: hingeHandle(from, door.id) };
        return true;
      }
      const h = handleAt(resizeHandles(from, ids), event.screen, c.handle.modelToScreen);
      if (h !== null) {
        c.claim = { ...press, target: t, handle: h };
        return true;
      }
      if (t === 'arc') {
        c.claim = { ...press, target: 'arc', handle: null };
        return true;
      }
      return false;
    }
    return false;
  }
  const pressed = c.claim;
  if (event.kind === 'move') {
    if (pressed.done) return true;
    const d = Math.hypot(event.screen.x - pressed.screen.x, event.screen.y - pressed.screen.y);
    const h = pressed.handle;
    if (!pressed.moved && d > PRESS_MOVE_PX) {
      pressed.moved = true;
      if (h !== null) {
        // EZD-2114: a duct point has no typed entry (objectKind null).
        const objectKind =
          one.type === 'wall' ? 'wall' : one.type === 'opening' ? openingUiKind(one.data.attributes.kind) : null;
        if (objectKind !== null) c.setUi({ entry: { kind: 'handle', id: h.id, objectKind } });
      }
    }
    if (pressed.moved && h !== null) {
      const fixed = fixedPoint(from, h);
      const exclude =
        h.kind === 'wall'
          ? [h.id]
          : one.type === 'opening' && one.data.geometry.hostWallId !== null
            ? [one.data.geometry.hostWallId]
            : [];
      const p = moveSnap(c, event.model, fixed, exclude);
      pressed.outcome = resizeByPoint(from, h, p);
      c.emitFrame();
    }
    return true;
  }
  if (event.kind === 'up') {
    c.claim = null;
    c.setUi({ doorTarget: null, entry: null });
    if (!pressed.moved) {
      if (door !== null && pressed.target !== null) {
        const f = pressed.target === 'arc' ? flipSwing(door) : flipHand(door);
        if (f !== null) c.store.applyEdit([openingChange(f)]);
      }
    } else if (!pressed.done && pressed.handle !== null && pressed.outcome !== null) {
      applyMove(c, pressed.outcome);
    }
    c.lastSnap = null;
    c.lastContext = NO_CONTEXT;
    c.emitFrame();
    return true;
  }
  if (event.kind === 'cancel') {
    c.claim = null;
    c.setUi({ doorTarget: null, entry: null });
    c.lastSnap = null;
    c.lastContext = NO_CONTEXT;
    c.emitFrame();
    return true;
  }
  return true;
}

// EZD-644, EZD-650: a garage door has no swing, so its chips and handles are a window's (resize along the wall).
function openingUiKind(kind: string): 'door' | 'window' {
  return kind === 'door' ? 'door' : 'window';
}
