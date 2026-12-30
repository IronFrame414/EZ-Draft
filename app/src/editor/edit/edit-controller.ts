// EZD-217 Build step 6 (vault/plans/EZD-217.md section 3 K1-K4; Decided "Undo store", "Level", "Highs",
// "Paste point", "Duplicate", "Clipboard", "Selection after", "Tool active", "Permission", "Keys", "EditUi"; S03
// Controls; Q-0630 rows 19-21, 36; Q-0640 row 117; Q-0647 (a)): Delete, Copy, Paste, Duplicate, Undo and Redo on
// the open floor, outside React. Every command is one `applyEdit` (one undo step); the clipboard is in memory only.
// EZD-3024 (AC-EZD-3024-1, -3): Delete of walls that host openings, cabinets or wall devices asks first with their
// count (`confirm`); Cancel leaves the model as it is.
// EZD-233 (S03 Context menu; vault/build/assumptions.md EZD-233): `run` applies one context menu command (Mirror,
// Align, Group, Ungroup, Set status) built by the lazy context menu module, as one edit, and selects what it says.
// EZD-6001 (vault/plans/EZD-6001.md D-Wire): "the open floor" is the floor the user chose.
import {
  DEFAULT_BINDINGS,
  commandForKey,
  type ShortcutBindings,
} from '../../lib/defaults/shortcut-keys';
import type { Point, ObjectStatus } from '@ezdraft/geometry';
import type { MessageKey } from '../../server/messages/catalog';
import type { ArrangeContext, ArrangeResult } from './arrange-changes';
import type { ModelStore } from '../model/model-store';
import { chosenFloor, type FloorChoice } from '../floors/floors';
import { openFloorId } from '../plan/batches';
import type { PlanCanvasHandle } from '../plan/controller';
import type { SelectionController } from '../selection/selection-controller';
import type { DrawingController, ToolKeyEvent } from '../tools/drawing-controller';
import { newObjectId } from '../tools/object-change';
import { isTypingTarget } from '../typed-entry/typed-entry';
import type { ConfirmChoice, ConfirmOptions } from '../../components/states/confirm-controller';
import type { Objects } from '../model/patches';
import { editMenuModule } from '../shared/edit-menu-module';
import type { ClipItem } from './edit-changes';

// EZD-3024 (11 Budgets): the wall delete cascade and its question ride in the edit menu module (as EZD-301's Upload
// dialog does, so the editor gains no chunk entry), fetched once something is selected.
// EZD-2212 (CLAUDE.md rule 11; e2e/ezd-2080-editor-room.spec.ts R1): so do Delete, Copy, Paste and Duplicate's
// changes (edit-changes.ts). Each acts on a selection or a clip, so the module is fetched before any of them; one asked
// for before it has arrived waits for it and runs again.
const noop = () => {};
type EditMenuModule = NonNullable<ReturnType<typeof editMenuModule.peek>>;
const menuOr = (again: () => void): EditMenuModule | undefined => {
  const m = editMenuModule.peek();
  if (m === undefined) editMenuModule.load().then(again, noop);
  return m;
};
import { createListeners } from '../shared/value-store';
import { sameIds } from '../shared/ids';

export type EditUi = {
  readonly canEdit: boolean;
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly hasSelection: boolean;
  readonly hasClip: boolean;
};

export type EditDeps = {
  store: ModelStore;
  selection: Pick<SelectionController, 'getUi' | 'subscribe' | 'select' | 'clear' | 'selectTool'>;
  drawing: (Pick<DrawingController, 'getUi'> & Partial<Pick<DrawingController, 'keyDown'>>) | null;
  handle: Pick<PlanCanvasHandle, 'getCursor' | 'screenToModel' | 'getViewCenter'>;
  canEdit: boolean;
  newId?: () => string;
  // EZD-214: the phase view's status for rooms an edit makes (05 Q-0664); Existing when not given.
  newStatus?: () => ObjectStatus;
  // EZD-6001 D-Wire: the floor the user chose; without it edits act on the lowest floor.
  floors?: FloorChoice;
  // EZD-222 (S15d Keyboard shortcuts): the company key map in force; the default map without it.
  keys?: () => ShortcutBindings;
  // EZD-3024: the page's confirm dialog (components/states/ConfirmProvider); without it Delete does not ask.
  confirm?: (options: ConfirmOptions) => Promise<ConfirmChoice>;
};

export type EditController = {
  getUi(): EditUi;
  subscribe(listener: () => void): () => void;
  keyDown(e: ToolKeyEvent): boolean;
  undo(): void;
  redo(): void;
  deleteSelection(): void;
  copy(): void;
  paste(where: 'cursor' | 'center'): void;
  duplicate(where: 'cursor' | 'center'): void;
  // EZD-233: null when done (or nothing to do), else the refusal to show.
  run(build: (ctx: ArrangeContext) => ArrangeResult): MessageKey | null;
  dispose(): void;
};

const NO_UI: EditUi = Object.freeze({
  canEdit: false,
  canUndo: false,
  canRedo: false,
  hasSelection: false,
  hasClip: false,
});

// EZD-3024 (11 Budgets): every field compared by one loop, for room in the editor's first download.
const sameUi = (a: EditUi, b: EditUi) =>
  (Object.keys(NO_UI) as (keyof EditUi)[]).every((k) => a[k] === b[k]);

export function createEditController(deps: EditDeps): EditController {
  const { store, selection, drawing, handle, canEdit } = deps;
  const newId = deps.newId ?? newObjectId;
  const newStatus = deps.newStatus ?? (() => 'existing' as const);

  // The open floor's id among `objects`; null when there is none.
  const levelOf = (objects: Objects) => openFloorId(objects, chosenFloor(deps.floors));

  let disposed = false;
  let clip: readonly ClipItem[] = [];
  let depth = 0;
  const listeners = createListeners();

  const compute = (): EditUi => {
    if (disposed || !canEdit) return NO_UI;
    const { past, future } = store.getState();
    return {
      canEdit: true,
      canUndo: past.length > 0,
      canRedo: future.length > 0,
      hasSelection: selection.getUi().ids.length > 0,
      hasClip: clip.length > 0,
    };
  };

  let ui = compute();

  // A command folds its notifications into one recompute at its end.
  const refresh = () => {
    if (disposed || depth > 0) return;
    const next = compute();
    if (sameUi(next, ui)) return;
    ui = next;
    // EZD-3024: fetched once something is selected, so a Delete that asks is not left waiting for it.
    if (ui.hasSelection) editMenuModule.preload();
    listeners.notify();
  };

  const unsubscribeStore = canEdit ? store.subscribe(refresh) : () => {};
  const unsubscribeSelection = canEdit ? selection.subscribe(refresh) : () => {};

  const run = (command: () => void) => {
    if (disposed || !canEdit) return;
    depth += 1;
    try {
      command();
    } finally {
      depth -= 1;
    }
    refresh();
  };

  // Q-0647 (a): an active tool or gap pick ends before Undo, Redo, Paste and Duplicate.
  const endTool = () => {
    if (drawing === null) return;
    const d = drawing.getUi();
    if (d.tool !== null || d.pick !== null) selection.selectTool();
  };

  // P208 D17: after Undo or Redo the selection keeps only the ids still in the model.
  const keepPresent = () => {
    const ids = selection.getUi().ids;
    const objects = store.getState().objects;
    if (ids.every((id) => objects.has(id))) return;
    const present = new Set<string>();
    for (const id of objects.keys()) present.add(id.toLowerCase());
    const kept = ids.filter((id) => present.has(id.toLowerCase()));
    if (kept.length < ids.length) selection.select(kept);
  };

  const viewPoint = (where: 'cursor' | 'center' | 'view'): Point | null => {
    if (where === 'cursor') {
      const cursor = handle.getCursor();
      if (cursor !== null) return handle.screenToModel(cursor);
    }
    return handle.getViewCenter();
  };

  const pasteItems = (m: EditMenuModule, items: readonly ClipItem[], at: Point | null) => {
    if (items.length === 0 || at === null) return;
    const { objects, numberHighs } = store.getState();
    const level = levelOf(objects);
    if (level === null) return;
    const r = m.pasteChanges(objects, level, items, at, newId, numberHighs, newStatus());
    if (r.changes.length === 0) return;
    store.applyEdit(r.changes);
    selection.select(r.ids);
  };

  function undo(): void {
    run(() => {
      endTool();
      store.undo();
      keepPresent();
    });
  }

  function redo(): void {
    run(() => {
      endTool();
      store.redo();
      keepPresent();
    });
  }

  // EZD-2226: a Delete, Copy or Duplicate that waits for the module acts on the ids selected when it was pressed, never
  // on what is selected when the module lands (a click made meanwhile, as e2e/left-panel.spec.ts B1's on a wall).
  const selectedIds = () => selection.getUi().ids;

  function deleteIds(ids: readonly string[]): void {
    run(() => {
      const objects = store.getState().objects;
      const level = levelOf(objects);
      if (level === null) return;
      // EZD-3024: walls that host anything are deleted by the lazy module, which asks first. It starts loading with
      // the selection; a Delete pressed before it has arrived waits for it and runs again.
      const m = menuOr(() => deleteIds(ids));
      if (m === undefined) return;
      if (m.deleteWalls(ids, deps, levelOf, run)) return;
      const changes = m.deleteChanges(objects, level, ids, newId, newStatus());
      if (changes.length === 0) return;
      // A selection made since the press stays. Read before the edit: the selection drops the ids it removes at once.
      const same = sameIds(selectedIds(), ids);
      store.applyEdit(changes);
      if (same) selection.clear();
    });
  }
  const deleteSelection = (): void => deleteIds(selectedIds());

  function copyIds(ids: readonly string[]): void {
    run(() => {
      const objects = store.getState().objects;
      const level = levelOf(objects);
      if (level === null) return;
      const m = menuOr(() => copyIds(ids));
      if (m === undefined) return;
      const items = m.copyItems(objects, level, ids);
      if (items.length > 0) clip = items;
    });
  }
  const copy = (): void => copyIds(selectedIds());

  function paste(where: 'cursor' | 'center'): void {
    run(() => {
      endTool();
      // EZD-2216: a Copy pressed before the module arrived fills the clip when it lands, so a Paste waits for the
      // module before reading the clip; the module's waiters run in order, the Copy's first.
      const m = menuOr(() => paste(where));
      if (m !== undefined) pasteItems(m, clip, viewPoint(where));
    });
  }

  // Decided "Paste point": Duplicate always lands at the view centre.
  function duplicateIds(ids: readonly string[]): void {
    run(() => {
      endTool();
      const objects = store.getState().objects;
      const level = levelOf(objects);
      if (level === null) return;
      const m = menuOr(() => duplicateIds(ids));
      if (m === undefined) return;
      pasteItems(m, m.copyItems(objects, level, ids), viewPoint('view'));
    });
  }
  const duplicate = (): void => duplicateIds(selectedIds());

  function runBuild(build: (ctx: ArrangeContext) => ArrangeResult): MessageKey | null {
    let refused: MessageKey | null = null;
    run(() => {
      endTool();
      const { objects, numberHighs } = store.getState();
      const level = levelOf(objects);
      if (level === null) return;
      const r = build({
        objects,
        level,
        ids: selection.getUi().ids,
        newId,
        highs: numberHighs,
        status: newStatus(),
      });
      if (!r.ok) {
        refused = r.messageKey;
        return;
      }
      if (r.changes.length === 0) return;
      store.applyEdit(r.changes);
      if (r.ids !== undefined) selection.select(r.ids);
    });
    return refused;
  }

  function keyDown(e: ToolKeyEvent): boolean {
    if (disposed || !canEdit || e.defaultPrevented || isTypingTarget(e.target)) return false;
    // EZD-222: Undo, Redo, Copy and Paste keys come from the company key map.
    const command = commandForKey(deps.keys?.() ?? DEFAULT_BINDINGS, e);
    const del = e.key === 'Delete' || e.key === 'Backspace';
    // EZD-2037 (Q-0916): with Sketch on, Delete removes the selected stroke and Undo takes back the last stroke drawn or
    // deleted (sketches are markup, never in the model's undo); when Sketch has none to take they come here as before.
    if (
      deps.drawing?.getUi().tool === 'sketch' &&
      (command === 'undo' || del) &&
      deps.drawing.keyDown?.(e) === true
    )
      return true;
    // EZD-3024 (11 Budgets): each command named once, for room in the editor's first download.
    const act =
      command === 'undo'
        ? undo
        : command === 'redo'
          ? redo
          : command === 'copy'
            ? copy
            : command === 'paste'
              ? () => paste('cursor')
              : null;
    if (act !== null) {
      act();
      return true;
    }
    if (e.ctrlKey || e.metaKey) return false;
    // EZD-3024 (11 Budgets): Ctrl and Cmd have returned above, so only Alt is left to check.
    if (del && !e.altKey) {
      deleteSelection();
      return true;
    }
    return false;
  }

  return {
    getUi: () => (disposed ? NO_UI : ui),
    subscribe(listener) {
      if (disposed) return () => {};
      return listeners.add(listener);
    },
    keyDown,
    undo,
    redo,
    deleteSelection,
    copy,
    paste,
    duplicate,
    run: runBuild,
    dispose() {
      if (disposed) return;
      disposed = true;
      clip = [];
      unsubscribeStore();
      unsubscribeSelection();
      listeners.clear();
    },
  };
}
