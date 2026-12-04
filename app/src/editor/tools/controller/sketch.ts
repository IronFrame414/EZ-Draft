// EZD-1919: the Sketch tool (EZD-223; S03 Sketch; S15d iPad input mode; Q-0392): freehand strokes that clean up on
// lift (`reduceSketch`), kept on the page's markup layer and sent in every frame. Under Pencil only
// (`ipadDrawing`) a touch never draws. No snapping: a sketch is freehand.
// EZD-2037 (Q-0916 "916 A"; S03 Sketch "on a markup layer"; AC-EZD-2037-1..3; vault/build/assumptions/EZD-2037.md):
// strokes are saved with the project as markup rows (target plan, kind sketch, the floor drawn on) when the
// controller has `deps.sketchSave`. The saved strokes of every floor are read when the controller is made; the frame
// shows the open floor's. A lift shows the stroke at once and saves it; a refused save (no Add markup, the lock
// elsewhere, offline) takes it away with "Changes not saved". With Sketch on, a tap on a saved stroke selects it,
// Delete removes its row, and Undo takes back the last stroke drawn or deleted (a deleted stroke is saved again).
// Sketches are never model objects: nothing here touches the model store or its undo.
import { sketchPoints, type Point, type SketchShape } from '@ezdraft/geometry';
import { commandForKey } from '../../../lib/defaults/shortcut-keys';
import type { PlanPointerEvent } from '../../plan/input';
import { sketchModule } from '../sketch-module';
import { deleteSketch, loadSketches, saveSketch, shapeForSave } from '../sketch-save';
import { SKETCH_HOLD_PX, initialSketchState, reduceSketch, type SketchState } from '../sketch-tool';
import { captureIn, type DrawingCore, type SketchRow } from './core';
import type { ToolDriver } from './driver';
import type { SketchFrame, ToolKeyEvent } from './types';

export type SketchTool = { id: 'sketch'; state: SketchState };

const FAILED = 'office.editor.save_failed' as const;

const newKey = (c: DrawingCore) => `sketch-${++c.sketchSeq}`;

/** The open floor's strokes. */
export const openSketches = (c: DrawingCore): SketchRow[] =>
  c.sketches.filter((r) => r.floor === c.level);

const replaceRow = (c: DrawingCore, key: string, patch: Partial<SketchRow>) => {
  c.sketches = c.sketches.map((r) => (r.key === key ? { ...r, ...patch } : r));
};

const dropRow = (c: DrawingCore, key: string) => {
  c.sketches = c.sketches.filter((r) => r.key !== key);
  if (c.sketchSelected === key) c.sketchSelected = null;
};

// Saves a stroke just shown; a refused save takes it away (and the Undo steps that name it).
function persist(c: DrawingCore, row: SketchRow): void {
  const save = c.deps.sketchSave;
  if (save === undefined || row.floor === null) return;
  void saveSketch(save, row.floor, row.shape).then((r) => {
    if (c.disposed) return;
    // Saved: drawn from then on as stored (to 1/100 inch), as a reload and other members draw it.
    if (r.ok) replaceRow(c, row.key, { id: r.id, shape: shapeForSave(row.shape) });
    else {
      dropRow(c, row.key);
      c.sketchUndo = c.sketchUndo.filter((s) => s.row.key !== row.key);
      c.deps.onMessage(FAILED);
    }
    c.emitFrame();
  });
}

/** Adds a stroke on the open floor, shows it and saves it; `undoable` false when Undo itself puts it back. */
export function addSketch(c: DrawingCore, shape: SketchShape, undoable = true): SketchRow {
  const row: SketchRow = { key: newKey(c), id: null, floor: c.level, shape };
  c.sketches = [...c.sketches, row];
  if (undoable) c.sketchUndo = [...c.sketchUndo, { kind: 'add', row }];
  persist(c, row);
  return row;
}

/**
 * Removes a stroke and its row. A stroke whose save is still on its way is not removed (false). A refused delete puts
 * the stroke back with "Changes not saved".
 */
export function deleteSketchRow(c: DrawingCore, key: string, undoable = true): boolean {
  const row = c.sketches.find((r) => r.key === key);
  const save = c.deps.sketchSave;
  if (row === undefined || (save !== undefined && row.id === null)) return false;
  const at = c.sketches.indexOf(row);
  dropRow(c, key);
  if (undoable) c.sketchUndo = [...c.sketchUndo, { kind: 'delete', row }];
  if (save !== undefined && row.id !== null) {
    void deleteSketch(save, row.id).then((ok) => {
      if (c.disposed || ok) return;
      const list = [...c.sketches];
      list.splice(Math.min(at, list.length), 0, row);
      c.sketches = list;
      c.sketchUndo = c.sketchUndo.filter((s) => !(s.kind === 'delete' && s.row.key === key));
      c.deps.onMessage(FAILED);
      c.emitFrame();
    });
  }
  return true;
}

/** Takes back the last stroke drawn or deleted with Sketch; false when there is none. */
export function undoSketch(c: DrawingCore): boolean {
  const step = c.sketchUndo[c.sketchUndo.length - 1];
  if (step === undefined) return false;
  if (step.kind === 'add') {
    // A stroke whose save is still on its way stays until it is saved.
    if (!deleteSketchRow(c, step.row.key, false)) return false;
  } else {
    // The deleted stroke is saved again, on the floor it was on, as a new row.
    const row: SketchRow = {
      key: newKey(c),
      id: null,
      floor: step.row.floor,
      shape: step.row.shape,
    };
    c.sketches = [...c.sketches, row];
    persist(c, row);
  }
  c.sketchUndo = c.sketchUndo.slice(0, -1);
  return true;
}

// Distance from a point to a segment.
function segmentDistance(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** The open floor's stroke under a model point, within the snap capture; the newest wins. Null for none. */
export function sketchAt(c: DrawingCore, at: Point): SketchRow | null {
  const reach = captureIn(c);
  const rows = openSketches(c);
  for (let i = rows.length - 1; i >= 0; i--) {
    const pts = sketchPoints(rows[i]!.shape);
    for (let k = 1; k < pts.length; k++)
      if (segmentDistance(at, pts[k - 1]!, pts[k]!) <= reach) return rows[i]!;
  }
  return null;
}

// A lift that moved no more than the hold's few pixels is a tap, not a stroke.
function isTap(c: DrawingCore, points: readonly Point[]): boolean {
  const screen = points.map((p) => c.handle.modelToScreen(p));
  const xs = screen.map((p) => p.x);
  const ys = screen.map((p) => p.y);
  return (
    Math.max(...xs) - Math.min(...xs) <= SKETCH_HOLD_PX &&
    Math.max(...ys) - Math.min(...ys) <= SKETCH_HOLD_PX
  );
}

// One pointer step of the stroke; a lift adds the cleaned (or held raw) shape to the page's strokes.
function onSketchPointer(c: DrawingCore, event: PlanPointerEvent, state: SketchState): void {
  const kind = event.kind;
  if (kind === 'click' || kind === 'dblclick') return;
  const step = reduceSketch(
    state,
    {
      kind,
      model: event.model,
      screen: event.screen,
      pointerType: event.pointerType,
      time: c.clock(),
    },
    c.ipadDrawing(),
  );
  if (step.state === state && step.done === null) return;
  c.tool = { id: 'sketch', state: step.state };
  const lifted = kind === 'up' && state.stroke !== null && step.state.stroke === null;
  if (lifted && isTap(c, [...state.stroke!.points, event.model])) {
    // EZD-2037: a tap selects the stroke under it (or nothing).
    c.sketchSelected = sketchAt(c, event.model)?.key ?? null;
    c.emitFrame();
    return;
  }
  const done = step.done;
  if (done !== null) {
    c.sketchSelected = null;
    // A held stroke stays raw; otherwise it is cleaned once the clean-up code is there.
    const mod = sketchModule.peek();
    if (done.held) addSketch(c, { kind: 'raw', points: [...done.points] });
    else if (mod !== undefined) addSketch(c, mod.cleanStroke(done.points));
    else
      sketchModule.load().then(
        (m) => {
          if (c.disposed) return;
          addSketch(c, m.cleanStroke(done.points));
          c.emitFrame();
        },
        () => {
          if (c.disposed) return;
          addSketch(c, { kind: 'raw', points: [...done.points] });
          c.emitFrame();
        },
      );
  }
  c.emitFrame();
}

// The stroke being drawn, for every frame.
export const liveStroke = (c: DrawingCore): readonly Point[] | null =>
  c.tool !== null && c.tool.id === 'sketch' ? (c.tool.state.stroke?.points ?? null) : null;

/** The frame's sketch part: the open floor's strokes, the stroke being drawn and the selected one; null for none. */
export function sketchFrame(c: DrawingCore): SketchFrame | null {
  const rows = openSketches(c);
  const live = liveStroke(c);
  if (rows.length === 0 && live === null) return null;
  const on = c.tool !== null && c.tool.id === 'sketch';
  const selected = on ? (rows.find((r) => r.key === c.sketchSelected)?.shape ?? null) : null;
  return { shapes: rows.map((r) => r.shape), live, selected };
}

/** EZD-2037: reads the saved strokes of every floor, before the strokes drawn since. */
export function loadSavedSketches(c: DrawingCore): void {
  const save = c.deps.sketchSave;
  if (save === undefined) return;
  void loadSketches(save).then((r) => {
    if (c.disposed || r === null) return;
    const rows: SketchRow[] = r.sketches.map((s) => ({
      key: newKey(c),
      id: s.id,
      floor: s.floorId,
      shape: s.shape,
    }));
    c.sketches = [...rows, ...c.sketches];
    c.emitFrame();
  });
}

function onSketchKey(c: DrawingCore, e: ToolKeyEvent): boolean {
  if (e.altKey) return false;
  if (!e.ctrlKey && !e.metaKey && (e.key === 'Delete' || e.key === 'Backspace')) {
    const key = c.sketchSelected;
    if (key === null) return false;
    if (deleteSketchRow(c, key)) c.emitFrame();
    return true;
  }
  if (commandForKey(c.keys(), e) === 'undo' && c.sketchUndo.length > 0) {
    if (undoSketch(c)) c.emitFrame();
    return true;
  }
  return false;
}

export const sketchDriver: ToolDriver<SketchTool> = {
  init: () => initialSketchState(),
  activate: (c) => {
    c.sketchSelected = null;
    sketchModule.preload();
  },
  pointer: (c, t, event) => onSketchPointer(c, event, t.state),
  frame: () => null,
  key: (c, _t, e) => onSketchKey(c, e),
  // Esc drops the stroke being drawn, then the selection, else ends the tool.
  escape(c, t) {
    if (t.state.stroke !== null) {
      c.tool = { id: 'sketch', state: initialSketchState() };
      c.emitFrame();
    } else if (c.sketchSelected !== null) {
      c.sketchSelected = null;
      c.emitFrame();
    } else c.selectTool(null);
  },
  floorSwitch(c, t) {
    c.sketchSelected = null;
    if (t.state.stroke !== null) c.tool = { id: 'sketch', state: initialSketchState() };
  },
};
