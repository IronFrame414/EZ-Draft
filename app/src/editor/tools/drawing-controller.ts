// Drawing controller (EZD-210b; vault/plans/EZD-210b.md section 3 C5-C12, Decided "Enabled", "Caches", "Snap
// index", "Snap call", "Tool context", "Pointer to input", "Apply a step", "Typed", "selectTool(id)", "Keys",
// "Pick", "Keep", "Boxes", "Frame", "Messages", "lastValues", "Rail mode"; Q-0564; Q-0568; Q-0570; Q-0589 (a);
// 11 rule 4). A plain module over the plan canvas handle: it owns the tool state, the snap index and the pointer
// receiver outside React. `getUi()` changes on tool, pick, gap and last-length changes, never per pointer move.
// EZD-208a Build step 6 (vault/plans/EZD-208a.md section 1 R13; Q-0570): the hover mode is 'select' unless a tool
// is on ('off') or a gap pick is on ('wall'), and follows every ui change.
// EZD-219 Build step 11 (vault/plans/EZD-219.md Decided "Every snap call"; AC-EZD-219-1): every snap call takes the
// status bar's snap settings.
// EZD-211b (vault/plans/EZD-211b.md): door and window branch, Space tap, Select seam
// EZD-212b (vault/plans/EZD-212b.md D7): the Move tool branch and every object drag.
// EZD-212c (vault/plans/EZD-212c.md D9-D14): the selection frame, handle presses and drags, typed handle and chip
// entries.
// EZD-234 Fixtures, EZD-223 Sketch, EZD-231 Measure, EZD-404 Cabinets, EZD-412 Countertops, EZD-216 Dimension and
// Text, EZD-232 Revision cloud and EZD-743 Duct run: see each tool's file under controller/.
// EZD-6001 (vault/plans/EZD-6001.md D-Wire, D-Draw-switch): new objects go on the chosen floor; a switch ends what is half
// drawn as Escape does and keeps the tool.
// EZD-505, EZD-216, EZD-743: beam sets, dimensions, notes, equipment, registers and duct runs move with Move and
// Select drags (controller/move.ts).
// EZD-1919 (AC-EZD-1919-1; editor plan 5.1): each tool's state and steps live in its own file under controller/ and
// run through one driver (controller/driver.ts, listed in controller/registry.ts); the state every tool shares is
// one object (controller/core.ts). This file wires them: the ui store, the pointer receiver, the frame, the keys.
import { createWallSnapIndex } from '@ezdraft/geometry';
import { commandForKey } from '../../lib/defaults/shortcut-keys';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import type { HoverMode } from '../plan/hover';
import { isTypingTarget, type TypedValues } from '../typed-entry/typed-entry';
import { sameIds } from '../shared/ids';
import { createListeners } from '../shared/value-store';
import {
  keepGap,
  pickWall,
  reducePick,
  toModelObjects,
  type DrawingToolId,
  type GapBox,
} from './index';
import { VIEW_TOOL_IDS } from './tool-defs';
import {
  EMPTY_FRAME,
  NO_CONTEXT,
  computeBoxes,
  createCore,
  currentDrawingIds,
  levelOf,
  newStatus,
  readLevel,
  snapShown,
  snapWalls,
} from './controller/core';
import type { ToolState } from './controller/driver';
import { driverFor, driverOf } from './controller/registry';
import { dragPointer, startDrag } from './controller/move';
import { isOpeningTool, openingSpace, openingWidthNow } from './controller/opening';
import { loadSavedSketches, sketchFrame } from './controller/sketch';
import { closeBox } from './controller/text-box';
import { cancelText, commitText, openTextEdit } from './controller/text';
import { setDimensionMode } from './controller/dimension';
import { dismissUtilities, setFixtureChoice } from './controller/fixtures';
import { setCabinetChoice } from './controller/cabinet';
import {
  attachSelection,
  cancelEntry,
  claimSelectPointer,
  flipSelectedDoor,
  selectFrame,
  startChipEntry,
  typedEntry,
} from './controller/select';
import type {
  DrawingController,
  DrawingDeps,
  DrawingFrame,
  DrawingUi,
  ToolKeyEvent,
} from './controller/types';

export type {
  DrawingController,
  DrawingDeps,
  DrawingFrame,
  DrawingHandle,
  DrawingUi,
  OpeningFrame,
  SelectionLink,
  SketchFrame,
  TextBoxUi,
  ToolKeyEvent,
  UtilitiesMoved,
} from './controller/types';

// EZD-423: the rail mode lives in rail-mode.ts so the editor entry reads it without this engine.
export { railMode } from './rail-mode';

const sameBoxes = (a: readonly GapBox[], b: readonly GapBox[]) =>
  a.length === b.length && JSON.stringify(a) === JSON.stringify(b);

export function createDrawingController(deps: DrawingDeps): DrawingController {
  const { handle, store, viewer } = deps;
  const c = createCore(deps);
  const phase = c.phase;
  let hoverMode: HoverMode = 'select';
  let receiverSet = false;
  const selection: { unsubscribe: (() => void) | null } = { unsubscribe: null };

  const uiListeners = createListeners();
  const frameListeners = createListeners<[DrawingFrame | null]>();

  c.setUi = (patch: Partial<DrawingUi>) => {
    const ui = c.ui;
    let next: DrawingUi = { ...ui, ...patch };
    const has = (ids: readonly string[]) => next.boxes.some((b) => sameIds(b.wallIds, ids));
    if (next.pick !== null && !has(next.pick.gapWallIds)) next = { ...next, pick: null };
    if (next.gapMessage !== null && !has(next.gapMessage.wallIds))
      next = { ...next, gapMessage: null };
    const changed =
      next.tool !== ui.tool ||
      next.pick !== ui.pick ||
      next.gapMessage !== ui.gapMessage ||
      next.lastLength !== ui.lastLength ||
      next.doorTarget !== ui.doorTarget ||
      next.openingWidth !== ui.openingWidth ||
      next.entry !== ui.entry ||
      next.fixtureChoice !== ui.fixtureChoice ||
      next.utilities !== ui.utilities ||
      next.dimensionMode !== ui.dimensionMode ||
      next.textBox !== ui.textBox ||
      (next.cabinetChoice ?? null) !== (ui.cabinetChoice ?? null) ||
      !sameBoxes(next.boxes, ui.boxes);
    if (!changed) return;
    if (sameBoxes(next.boxes, ui.boxes)) next = { ...next, boxes: ui.boxes };
    c.ui = next;
    syncReceiver();
    syncHover();
    uiListeners.notify();
  };

  const receiver: PlanPointerReceiver = (event) => onPointer(event);

  function syncReceiver(): void {
    if (c.disposed) return;
    const { tool, pick } = c.ui;
    const d = tool === null ? null : driverFor(tool);
    // EZD-601: electrical mode leaves the plan's presses to selection; Measure takes them without Edit model.
    const want = c.enabled
      ? (d !== null && d.leavesPresses !== true) || pick !== null
      : d?.pointerWithoutEdit === true;
    if (want === receiverSet) return;
    receiverSet = want;
    handle.setPointerReceiver(want ? receiver : null);
  }

  function syncHover(): void {
    const { tool, pick } = c.ui;
    const d = tool === null ? null : driverFor(tool);
    const mode: HoverMode =
      d?.hoverSelect === true ? 'select' : d !== null ? 'off' : pick !== null ? 'wall' : 'select';
    if (mode === hoverMode) return;
    hoverMode = mode;
    handle.setHoverMode(mode);
  }

  // EZD-214: a View or eye change rebuilds the snap index from the shown walls.
  const unsubscribePhase =
    phase === null
      ? () => {}
      : phase.subscribe(() => {
          if (c.disposed) return;
          c.index = createWallSnapIndex(snapWalls(c, c.models));
        });

  // EZD-6001 D-Wire: a switch to another floor reads that floor's objects and snaps to its walls.
  const unsubscribeFloors =
    deps.floors === undefined
      ? () => {}
      : deps.floors.subscribe(() => {
          if (c.disposed) return;
          const next = levelOf(c, c.objects);
          if (next === c.level) return;
          endForFloorSwitch();
          c.level = next;
          readLevel(c);
          c.index = createWallSnapIndex(snapWalls(c, c.models));
          c.drawingIds = currentDrawingIds(c);
          c.setUi({ boxes: computeBoxes(c) });
          c.emitFrame();
        });

  const unsubscribeStore = store.subscribe((state) => {
    if (c.disposed || state.objects === c.objects) return;
    const prevLevel = c.level;
    c.objects = state.objects;
    const level = levelOf(c, c.objects);
    c.level = level;
    readLevel(c);
    if (level !== prevLevel || level === null) {
      c.index = createWallSnapIndex(snapWalls(c, c.models));
    } else {
      for (const id of state.lastChangedIds) {
        const value = c.objects.get(id);
        const one = value === undefined ? [] : toModelObjects(new Map([[id, value]]), level);
        const first = one[0];
        if (first !== undefined && first.type === 'wall' && snapShown(phase, first))
          c.index.upsertWall(first);
        else c.index.removeWall(id);
      }
    }
    c.drawingIds = currentDrawingIds(c);
    c.setUi({ boxes: computeBoxes(c) });
    const t = c.tool;
    if (
      (t !== null && driverOf(t).followsModel === true) ||
      (t === null && c.link !== null) ||
      c.drag !== null
    )
      c.emitFrame();
  });

  // EZD-223: every frame carries the sketch strokes once there are any. EZD-2037: the open floor's.
  function buildFrame(): DrawingFrame | null {
    const t = c.tool;
    const base = t === null ? selectFrame(c) : (driverOf(t).frame?.(c, t) ?? null);
    const sketch = sketchFrame(c);
    if (sketch === null) return base;
    return { ...(base ?? { ...EMPTY_FRAME, opening: null }), sketch };
  }

  c.emitFrame = () => {
    c.frame = buildFrame();
    frameListeners.notify(c.frame);
  };

  function onPick(event: PlanPointerEvent): void {
    const pick = c.ui.pick;
    const level = c.level;
    if (pick === null || level === null || event.kind !== 'down') return;
    const wall =
      event.pointerType === 'touch' ? handle.wallAt(event.screen) : handle.getHoveredWallId();
    if (wall === null) return;
    const ids = pick.gapWallIds;
    const r = pickWall(store.getState().objects, level, ids, wall, c.newId, newStatus(c));
    if (r.ok) {
      store.applyEdit(r.changes);
      c.setUi({ pick: reducePick(c.ui.pick, { type: 'done' }).state });
    } else {
      c.setUi({ gapMessage: { wallIds: ids, key: r.messageKey } });
    }
  }

  // The one driver: the tool on takes the pointer (Measure without Edit model), else a gap pick does.
  function onPointer(event: PlanPointerEvent): void {
    if (c.disposed || c.level === null) return;
    const t = c.tool;
    const d = t === null ? null : driverOf(t);
    if (t !== null && d !== null && d.pointerWithoutEdit === true) {
      d.pointer?.(c, t, event);
      return;
    }
    if (!c.enabled) return;
    if (c.ui.pick !== null) {
      onPick(event);
      return;
    }
    if (t === null || d === null) return;
    d.pointer?.(c, t, event);
  }

  function selectTool(id: DrawingToolId | null): void {
    if (c.disposed || !(c.enabled || id === null || VIEW_TOOL_IDS.includes(id))) return;
    cancelEntry(c);
    if (c.textTarget !== null && id !== (c.tool?.id ?? null)) closeBox(c);
    const hadDrag = c.drag !== null;
    c.drag = null;
    c.movePress = null;
    if (id === (c.tool?.id ?? null)) {
      if (hadDrag) {
        c.lastSnap = null;
        c.lastContext = NO_CONTEXT;
        c.emitFrame();
      }
      return;
    }
    const d = id === null ? null : driverFor(id);
    c.tool = id === null || d === null ? null : ({ id, state: d.init(c, id) } as ToolState);
    d?.activate?.(c);
    c.touchPoint = null;
    c.lastSnap = null;
    c.lastContext = NO_CONTEXT;
    c.lastPoint = null;
    c.drawingIds = currentDrawingIds(c);
    const t = c.tool;
    c.setUi({
      tool: id,
      pick: null,
      gapMessage: null,
      boxes: computeBoxes(c),
      doorTarget: null,
      openingWidth: openingWidthNow(c),
      dimensionMode: t !== null && t.id === 'dimension' ? t.state.mode : null,
    });
    syncHover();
    syncReceiver();
    c.emitFrame();
  }
  c.selectTool = selectTool;

  function typed(values: TypedValues): void {
    if (c.disposed || !c.enabled) return;
    const t = c.tool;
    if (t === null) {
      typedEntry(c, values);
      return;
    }
    const d = driverOf(t);
    if (d.typed !== undefined) d.typed(c, t, values);
    else c.emitFrame();
  }

  // EZD-6001 D-Draw-switch: a switch to another floor ends what is half drawn as Escape does; the tool stays on.
  function endForFloorSwitch(): void {
    if (c.ui.entry !== null || c.claim !== null) cancelEntry(c);
    if (c.ui.pick !== null)
      c.setUi({ pick: reducePick(c.ui.pick, { type: 'escape' }).state, gapMessage: null });
    if (c.textTarget !== null) closeBox(c);
    const t = c.tool;
    if (t !== null) driverOf(t).floorSwitch?.(c, t);
  }

  function keyDown(e: ToolKeyEvent): boolean {
    if (c.disposed || e.defaultPrevented || isTypingTarget(e.target)) return false;
    // EZD-222: the tool keys come from the company key map (S15d Keyboard shortcuts).
    const command = commandForKey(c.keys(), e);
    // EZD-216: the text box takes its own keys; the Dimension tool takes Tab and what opens its override box.
    if (c.textTarget !== null) return false;
    const t = c.tool;
    const d = t === null ? null : driverOf(t);
    if (c.enabled && t !== null && d?.key?.(c, t, e) === true) return true;
    // EZD-231 Measure, EZD-404 Cabinets, EZD-412 Countertops and EZD-601 Electrical keys work without Edit model, and
    // so does Esc while one of them is on.
    if (
      command === 'measure' ||
      command === 'cabinets' ||
      command === 'countertops' ||
      command === 'electrical'
    ) {
      selectTool(command);
      return true;
    }
    if (t !== null && d !== null && d.viewOnly === true && e.key === 'Escape') {
      d.escape?.(c, t);
      return true;
    }
    if (!c.enabled) return false;
    if (e.key === 'Escape') {
      // With a tool on there is no entry, handle press or gap pick: turning a tool on ends them.
      if (t !== null && d !== null) {
        if (d.escape !== undefined) d.escape(c, t);
        else c.emitFrame();
        return true;
      }
      if (c.ui.entry !== null || c.claim !== null) {
        cancelEntry(c);
        return true;
      }
      if (c.ui.pick !== null) {
        c.setUi({ pick: reducePick(c.ui.pick, { type: 'escape' }).state, gapMessage: null });
        return true;
      }
      return false;
    }
    if (e.key === 'Enter') {
      if (t === null || d === null || d.enter === undefined) return false;
      d.enter(c, t);
      return true;
    }
    if (
      command === 'wall' ||
      command === 'room-rect' ||
      command === 'door' ||
      command === 'window' ||
      // EZD-1708: Garage door's key (Shift+D), as Door and Window.
      command === 'garage-door' ||
      // EZD-3062: Cased opening's key (Shift+O).
      command === 'cased-opening' ||
      command === 'move' ||
      command === 'fixtures' ||
      command === 'dimension' ||
      command === 'text' ||
      command === 'sketch' ||
      command === 'revision-cloud' ||
      command === 'cabinet' || // EZD-3057: the Cabinet tool's key (C).
      // EZD-3040b: Devices (E); EZD-3060: Room line (I); EZD-3061: Ceiling light, Floor and ceiling items.
      command === 'devices' || command === 'room-line' || command === 'ceiling-light' || command === 'floor-ceiling-items'
    ) {
      selectTool(command);
      return true;
    }
    return false;
  }

  // D:spaceTap.
  function spaceTap(): boolean {
    if (c.disposed || !c.enabled) return false;
    const t = c.tool;
    if (isOpeningTool(t)) return openingSpace(c, t);
    if (t !== null) return false;
    return flipSelectedDoor(c);
  }

  function startPick(wallIds: readonly string[]): void {
    if (c.disposed || !c.enabled) return;
    selectTool(null);
    c.setUi({
      pick: reducePick(c.ui.pick, { type: 'start', gapWallIds: wallIds }).state,
      gapMessage: null,
    });
    syncHover();
    syncReceiver();
  }

  function keep(wallIds: readonly string[]): void {
    const level = c.level;
    if (c.disposed || !c.enabled || level === null) return;
    const r = keepGap(store.getState().objects, level, wallIds, viewer.appUserId, c.now(), c.newId);
    if (r.ok) {
      store.applyEdit(r.changes);
      c.setUi({ gapMessage: null });
    } else {
      c.setUi({ gapMessage: { wallIds, key: r.messageKey } });
    }
  }

  // EZD-213c D-Show: selects the gap's last wall so the inspector shows the section; no `enabled` check (view-only too).
  function showGap(wallIds: readonly string[]): void {
    if (c.disposed) return;
    const last = wallIds[wallIds.length - 1];
    if (last !== undefined) c.link?.select([last]);
  }

  // EZD-2037: the saved sketch strokes, for viewers too (AC-EZD-2037-3).
  loadSavedSketches(c);

  return {
    getUi: () => c.ui,
    subscribe(listener) {
      if (c.disposed) return () => {};
      return uiListeners.add(listener);
    },
    getFrame: () => c.frame,
    onFrame(listener) {
      if (c.disposed) return () => {};
      return frameListeners.add(listener);
    },
    selectTool,
    typed,
    keyDown,
    startPick,
    keep,
    showGap,
    spaceTap,
    attachSelection: (next) => attachSelection(c, next, selection),
    claimSelectPointer: (event) => claimSelectPointer(c, event),
    startDrag: (ids, press) => startDrag(c, ids, press),
    dragPointer: (event) => dragPointer(c, event),
    startChipEntry: (side) => startChipEntry(c, side),
    cancelEntry: () => cancelEntry(c),
    setFixtureChoice: (choice) => setFixtureChoice(c, choice),
    setCabinetChoice: (choice) => setCabinetChoice(c, choice),
    dismissUtilities: () => dismissUtilities(c),
    setDimensionMode: (mode) => setDimensionMode(c, mode),
    openTextEdit: (id, initial) => openTextEdit(c, id, initial),
    commitText: (value) => commitText(c, value),
    cancelText: () => cancelText(c),
    pause() {
      if (c.disposed || !c.enabled) return;
      // Measure is allowed in view only (S06 States), so it stays on; any other tool ends as Escape ends it.
      const t = c.tool;
      if (t !== null && driverOf(t).viewOnly === true) cancelEntry(c);
      else selectTool(null);
      c.enabled = false;
      c.textTarget = null;
      c.setUi({ pick: null, gapMessage: null, boxes: computeBoxes(c), textBox: null });
      c.ui = { ...c.ui, enabled: c.enabled };
      syncReceiver();
      uiListeners.notify();
    },
    dispose() {
      if (c.disposed) return;
      c.disposed = true;
      handle.setPointerReceiver(null);
      unsubscribeStore();
      unsubscribePhase();
      unsubscribeFloors();
      uiListeners.clear();
      frameListeners.clear();
    },
  };
}
