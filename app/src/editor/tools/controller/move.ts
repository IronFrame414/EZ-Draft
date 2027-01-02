// EZD-1919: the Move tool and every object drag (EZD-212b D7): a snapped base and target, or a press dragged past
// MOVE_DRAG_PX; a Select drag handed over by the selection controller; one move as one edit.
// EZD-3070 (AC-EZD-3070-2): a drag writes nothing until release, then the whole drag as one edit (one undo step).
import {
  CURRENT_SCHEMA_VERSION,
  deviceChips,
  isCabinetRunMember,
  snap,
  wallChips,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import type { PlanPointerEvent } from '../../plan/input';
import { spaceFollowChanges } from '../../cabinets/appliance-space';
import { idKey } from '../../shared/ids';
import {
  MOVE_DRAG_PX,
  clickOutcome,
  dragOutcome,
  dragTo,
  initialMoveToolState,
  moveEditChanges,
  previewShapes,
  reduceMoveTool,
  snapMarker,
  startMoveDrag,
  type MoveDrag,
  type MoveInput,
  type MoveOutcome,
  type MoveToolState,
} from '../index';
import { fixturesModule } from '../fixtures-module';
import {
  NO_CONTEXT,
  captureIn,
  labelBoxes,
  markerWallDirection,
  moveModels,
  newStatus,
  referenceSnap,
  type DrawingCore,
} from './core';
import type { ToolDriver } from './driver';
import { selectedOpeningFrame } from './opening';
import type { DrawingFrame } from './types';

export type MoveTool = { id: 'move'; state: MoveToolState };

// D7 (d): snap under Move or a drag; sets the marker's snap and context.
export function moveSnap(
  c: DrawingCore,
  cursor: Point,
  anchor: Point | null,
  excludeIds: readonly string[],
): Point {
  const result = snap(c.index, {
    cursor,
    pixelsPerInch: c.handle.getPixelsPerInch(),
    anchor,
    referenceDirection: null,
    excludeIds,
    settings: c.snapSettings(),
    // EZD-902: the shown architect reference joins the snap.
    reference: referenceSnap(c),
  });
  c.lastSnap = result;
  c.lastContext = { anchor, referenceDirection: null };
  return result.point;
}

// EZD-212c D10: the move models with an outcome's changed objects swapped in by id.
export function afterOf(c: DrawingCore, changed: readonly ModelObject[]): ModelObject[] {
  const from = moveModels(c);
  if (changed.length === 0) return from;
  const byId = new Map(changed.map((o) => [idKey(o.id), o]));
  return from.map((o) => byId.get(idKey(o.id)) ?? o);
}

// D7 (i): the Move tool or Select drag frame.
export function moveFrame(
  c: DrawingCore,
  base: Point | null,
  ids: readonly string[],
): DrawingFrame {
  const { lastSnap, level, drag } = c;
  const marker = lastSnap === null ? null : snapMarker(lastSnap, c.lastContext);
  const to = lastSnap === null ? null : lastSnap.point;
  let outcome: MoveOutcome | null = null;
  if (base !== null && to !== null && level !== null) {
    outcome =
      drag !== null
        ? dragOutcome(drag, { objects: moveModels(c), at: to })
        : clickOutcome(moveModels(c), ids, { x: to.x - base.x, y: to.y - base.y });
  }
  const result: DrawingFrame = {
    rect: false,
    from: base,
    to,
    marker,
    anchor: base,
    referenceDirection: null,
    wallDirection: markerWallDirection(c, marker?.wallId),
    opening: null,
    preview:
      outcome !== null && outcome.ok && level !== null
        ? previewShapes(moveModels(c), level, outcome.changed)
        : [],
  };
  // EZD-212c D10: one moved object shows its chips where the move puts it.
  if (ids.length !== 1) return result;
  const id = ids[0]!;
  const after = afterOf(c, outcome !== null && outcome.ok ? outcome.changed : []);
  const o = after.find((x) => idKey(x.id) === idKey(id));
  if (o?.type === 'wall') {
    return {
      ...result,
      opening: null,
      selection: {
        handles: [],
        active: null,
        wallChips: wallChips(after, o.id),
        size: null,
        labels: labelBoxes(c),
      },
    };
  }
  if (o?.type === 'opening') {
    return { ...result, opening: selectedOpeningFrame(c, o, after, false), selection: null };
  }
  // EZD-602 (S06 "Canvas drag device: Moves device; live distances"): a dragged device shows its distances.
  if (o?.type === 'device') {
    return {
      ...result,
      opening: null,
      selection: {
        handles: [],
        active: null,
        wallChips: deviceChips(after, o.id),
        size: null,
        labels: labelBoxes(c),
      },
    };
  }
  return result;
}

// D7 (e): one move as one edit; a refusal is shown.
export function applyMove(c: DrawingCore, outcome: MoveOutcome): void {
  const level = c.level;
  if (level === null) return;
  if (!outcome.ok) {
    c.deps.onMessage(outcome.message);
    return;
  }
  if (outcome.changed.length === 0) return;
  const before = moveModels(c);
  const swapped = new Map(outcome.changed.map((o) => [idKey(o.id), o]));
  const after = before.map((o) => swapped.get(idKey(o.id)) ?? o);
  // EZD-655: a fuel-burning appliance (hvac) a gas point serves lists its utilities to move too.
  const fixtureMoved = outcome.changed.some((o) => o.type === 'fixture' || o.type === 'hvac');
  // EZD-3070: a moved cabinet is written as it is, in the same edit, so the whole drag is one undo step.
  // EZD-3059: and a moved island or peninsula run.
  const isCabinet = (o: ModelObject) => isCabinetRunMember(o) || o.type === 'cabinet_run';
  const cabinets = outcome.changed.filter(isCabinet);
  const rest = outcome.changed.filter((o) => !isCabinet(o));
  c.store.applyEdit([
    ...moveEditChanges(
      c.store.getState().objects,
      level,
      rest,
      c.newId,
      c.store.getState().numberHighs,
      newStatus(c),
    ),
    ...cabinets.map((o) => ({
      id: o.id,
      value: {
        type: o.type,
        schemaVersion: CURRENT_SCHEMA_VERSION,
        data: o.data as unknown as Record<string, unknown>,
      },
    })),
    // EZD-2241 (AC-EZD-2241-3): an appliance space's created devices and points move with it.
    ...spaceFollowChanges(c.store.getState().objects, cabinets),
  ]);
  c.setUi({ utilities: null });
  if (fixtureMoved) {
    const seq = ++c.utilitiesSeq;
    fixturesModule.load().then(
      (m) => {
        if (c.disposed || seq !== c.utilitiesSeq) return;
        const moved = m.utilitiesToMove(before, after);
        c.setUi({ utilities: moved.length > 0 ? moved : null });
      },
      () => {},
    );
  }
}

function finishDrag(c: DrawingCore, d: MoveDrag, at: Point): void {
  const level = c.level;
  if (level === null) return;
  const done = dragTo(d, { objects: moveModels(c), level, at, captureIn: captureIn(c) });
  c.drag = null;
  applyMove(c, dragOutcome(done, { objects: moveModels(c), at }));
}

// D7 (e): apply a Move step.
export function moveInput(c: DrawingCore, i: MoveInput, at: Point | null = null): void {
  const t = c.tool;
  if (t === null || t.id !== 'move') return;
  const step = reduceMoveTool(t.state, i);
  c.tool = { id: 'move', state: step.state };
  if (step.select !== null) c.link?.select(step.select);
  if (step.commit !== null) {
    const commit = step.commit;
    const d = c.drag;
    if (commit.drag && d !== null && at !== null) finishDrag(c, d, at);
    else {
      c.drag = null;
      applyMove(c, clickOutcome(moveModels(c), commit.ids, commit.delta));
    }
  }
  if (i.type === 'escape' || i.type === 'cancel') c.drag = null;
  if (step.message !== null) c.deps.onMessage(step.message);
  if (step.exit) c.selectTool(null);
  c.emitFrame();
}

function onMovePointer(c: DrawingCore, event: PlanPointerEvent, state: MoveToolState): void {
  const kind = event.kind;
  if (kind === 'click' || kind === 'dblclick') return;
  const at = moveSnap(c, event.model, state.base, state.base === null ? [] : state.ids);
  if (kind === 'down') {
    c.movePress = { screen: { x: event.screen.x, y: event.screen.y }, dragged: false };
    moveInput(c, {
      type: 'press',
      at,
      selected: c.link?.getUi().ids ?? [],
      picked: c.link?.pickAt?.(event.model) ?? [],
    });
  } else if (kind === 'move') {
    let started = false;
    const press = c.movePress;
    if (press !== null && !press.dragged) {
      const d = Math.hypot(event.screen.x - press.screen.x, event.screen.y - press.screen.y);
      if (d > MOVE_DRAG_PX) {
        press.dragged = true;
        started = true;
      }
    }
    const held = state.held === 'select' || state.held === 'base';
    const level = c.level;
    if (held && state.base !== null && level !== null) {
      if (started) c.drag = startMoveDrag(moveModels(c), state.ids, state.base);
      else if (c.drag !== null)
        c.drag = dragTo(c.drag, { objects: moveModels(c), level, at, captureIn: captureIn(c) });
    }
    moveInput(c, { type: 'move', at });
  } else if (kind === 'up') {
    const dragged = c.movePress?.dragged ?? false;
    c.movePress = null;
    moveInput(c, { type: 'release', at, dragged }, at);
  } else if (kind === 'cancel') {
    c.movePress = null;
    moveInput(c, { type: 'cancel' });
  }
}

// D7 (h): a Select drag handed over by the selection controller.
const LEAVES_PRESSES: ReadonlySet<string> = new Set([
  'electrical',
  'devices',
  'ceiling-light',
  'floor-ceiling-items',
]);

export function startDrag(c: DrawingCore, ids: readonly string[], press: Point): void {
  // EZD-602: electrical mode leaves the plan's presses to selection, so its drags move as under Select.
  if (c.disposed || !c.enabled || c.level === null || ids.length === 0) return;
  // EZD-3040b: and so does the Plan's Devices tool.
  // EZD-3061: and so do the Ceiling light and Floor and ceiling items tools.
  if (c.tool !== null && !LEAVES_PRESSES.has(c.tool.id)) return;
  const base = moveSnap(c, press, null, []);
  c.drag = startMoveDrag(moveModels(c), ids, base);
  c.emitFrame();
}

export function dragPointer(c: DrawingCore, event: PlanPointerEvent): void {
  const d = c.drag;
  const level = c.level;
  if (c.disposed || d === null || level === null) return;
  const at = moveSnap(c, event.model, d.base, d.ids);
  if (event.kind === 'move') {
    c.drag = dragTo(d, { objects: moveModels(c), level, at, captureIn: captureIn(c) });
  } else if (event.kind === 'up') {
    finishDrag(c, d, at);
    c.lastSnap = null;
    c.lastContext = NO_CONTEXT;
  } else if (event.kind === 'cancel') {
    c.drag = null;
    c.lastSnap = null;
    c.lastContext = NO_CONTEXT;
  }
  c.emitFrame();
}

export const moveDriver: ToolDriver<MoveTool> = {
  hoverSelect: true,
  followsModel: true,
  init: () => initialMoveToolState(),
  pointer: (c, t, event) => onMovePointer(c, event, t.state),
  frame: (c, t) => moveFrame(c, t.state.base, t.state.ids),
  typed(c, _t, values) {
    moveInput(c, { type: 'typed', distance: values.distance ?? null });
  },
  escape(c) {
    moveInput(c, { type: 'escape' });
  },
  floorSwitch(c) {
    moveInput(c, { type: 'escape' });
  },
};
