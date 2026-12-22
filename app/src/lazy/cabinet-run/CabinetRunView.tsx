'use client';
// EZD-404 (S04 Layout "Canvas: run header bar; plan strip of the run against its wall; Elevation A of the same run
// with uppers, countertop, toe kick, chain dimensions (widths) and height dimensions"; S04 Controls "Click box",
// "Hover box", "Esc"; S04 Data shown "Plan strip: wall, boxes with codes, fillers dashed"; board S04Cabinets;
// AC-EZD-404-1, -2; vault/build/assumptions.md EZD-404): the cabinet run screen over the plan while the Cabinets tool
// is on. Drawn as one SVG in inches; the plan strip and the elevation read one selection, so the box picked in either
// is drawn blue in both. Widths and heights show to 1/16" (Q-0207). Loaded through lazyModule on first use (11 rule 7).
// EZD-405 (S04 Controls "Shift+click box", "Drag box", "Drag box side edge", "Double-click box", "Right-click box",
// "Chain dimension text", "Height dimension text", "Delete / Backspace", "Esc | Clears selection / cancels drag",
// "Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z"; S04 Permissions "Edit model: place, drag, resize, swap, delete boxes ... Also
// requires the edit lock"; AC-EZD-405-1; vault/build/assumptions.md EZD-405): with Edit model and the lock, boxes are
// edited on the drawing. A drag shows its result live and is one edit (one undo step) when the pointer is let go.
// EZD-406 (S04 Controls "Click box | ... inspector shows it", "Right-click box | Context menu: Swap box, ..."): the
// selection lives in a small store shared with the box inspector (`selectionStore`; a screen without one keeps its
// own), and the context menu's Swap box opens the inspector's compatible list.
// EZD-733 (AC-EZD-733-1 "Changing the start point moves the cuts on the elevation"; phase-07 EZD-733; S19 "Tile pattern
// select | Straight / diagonal / herringbone"; Q-0769 no board, built in the style of this screen; vault/build/
// assumptions.md EZD-733): the wall tile bar under the header (Add wall tile, then pattern, tile size, joint, start
// point and set height) and the tile drawn behind the elevation, cut pieces shaded and dashed. The start point is
// typed in the bar or dragged on the elevation; each change is one undo step. Edits need Edit model and the lock.
// EZD-734 (AC-EZD-734-1, -2; assumptions EZD-734 Settled "Where who signed and when shows"): with a wall tile, the
// bar ends with the client's sign-off of the tile layout (editor/shared/tile-signoff.tsx).
// EZD-1614 (AC-EZD-1614-1 "wall tile is cut around openings in the elevation"; vault/build/assumptions/EZD-1614.md):
// a piece an opening reaches into is drawn with the opening as a hole and its lines from tilePieceEdges (no line runs
// through the opening), and the tile bar shows the layout's SF with waste and boxes from the takeoff (EZD-1611a
// tileLayoutTakeoff, with the takeoff's own Defaults reading), or its SF before waste while the tile waste is not set.
// EZD-408 (S04 Controls "Auto-fill run | Canvas header | Fills the selected wall run with real boxes in 3" increments
// plus fillers at walls and appliances; shows result for confirmation | Existing boxes are replaced only after
// confirm. Any box can be swapped after"; AC-EZD-408-1; vault/build/assumptions.md EZD-408): Auto-fill draws the
// filled run (fit chip included) with a bar to confirm or cancel; the model changes only on Confirm, as one undo step.
// Esc or Cancel drops it, and any other change to the model drops it too.
// EZD-2155 (S04 States "Empty wall: no boxes; prompt 'Drag boxes or Auto-fill run'"; AC-EZD-2155-1, -2, -4;
// vault/build/assumptions/EZD-2155.md): with no run on the floor the see-through screen starts one. A library row let
// go by a wall on the plan under it makes a run on that wall with that box; a click on a wall selects it, and Auto-fill
// run fills the selected wall, shown for confirmation as for a run. Both need Edit model and the lock.
// EZD-2178 (S04 Controls "Right-click box | Context menu: Swap box, Duplicate, Delete, Save as group", "Tab: Saved |
// ... drag to place a copy | Copy is independent of the library version"; audit 2026-12-17 N5; AC-EZD-2178-1;
// vault/build/assumptions/EZD-2178.md): the box menu's Save as group opens the Plan editor's Save as group dialog for
// the menu's boxes (cabinet-groups.ts), stored in the company's saved groups; a saved group let go on the drawing is
// placed as a copy at the drop (one undo step), or starts a run on the wall it is let go by on the empty screen.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
} from 'react';
import { useStore } from 'zustand';
import { Icon } from '../../components/icon/Icon';
import {
  CABINET_BASE_DEPTH,
  cabinetEdgeSteps,
  cabinetSteppedWidth,
  parseLength,
  TILE_PATTERNS,
  tilePieceEdges,
  type CabinetSlot,
  type ModelObject,
  type Point,
  type TilePattern,
  type TilePiece,
} from '@ezdraft/geometry';
import { tileLayoutTakeoff } from '@ezdraft/geometry/takeoff';
import { takeoffSettingsFrom } from '../../workers/takeoff-job';
import type { ProjectDefaults } from '../../editor/project-defaults';
import { editorDefaults, useDefault } from '../../editor/shared/use-default';
import { TileSignoffNote, useTileSignoff } from '../../editor/shared/tile-signoff';
import type { TileSignoff } from '../../lib/sheets/tile-signoff';
import { StatusItem } from '../../components/shell/StatusBar';
import { ElevationSectionLayer, useCabinetSection, type CabinetSectionProps } from './ElevationSection';
import { elevationSection } from '../../editor/details/elevation-section';
import { useT } from '../../lib/messages';
import { inchText } from '../../editor/shared/inch-text';
import { sameId } from '../../editor/shared/ids';
import { useStoreValue } from '../../editor/shared/use-store-value';
import type { ModelStore } from '../../editor/model/model-store';
import type { Change, Objects } from '../../editor/model/patches';
import { isTypingTarget } from '../../editor/typed-entry/typed-entry';
import type { FloorChoice } from '../../editor/floors/floors';
import { useChosenFloor } from '../../editor/floors/use-chosen-floor';
import { openFloorId } from '../../editor/plan/batches';
import {
  createCabinetSelectionStore,
  type CabinetSelectionStore,
} from '../../editor/cabinets/cabinet-selection-store';
import {
  cabinetDeleteChanges,
  cabinetDropIndex,
  cabinetDuplicateChanges,
  cabinetAutoFillChanges,
  cabinetHeightChanges,
  cabinetReorderChanges,
  cabinetResizeChanges,
  cabinetFitFillerIds,
  cabinetLibraryInsertChanges,
  cabinetLibraryWidthChanges,
  cabinetTrimChanges,
  cabinetView,
  cabinetViewFit,
  isCabinetSelected,
  modelObjects,
  wallTileAddChanges,
  wallTileChanges,
  wallTileStart,
  type WallTileEdit,
  type CabinetSelection,
  type CabinetSelectionInput,
  type CabinetView,
} from '../../editor/cabinets/cabinet-view';
import { isRunSelected } from '../../editor/cabinets/run-inspector';
import {
  START_CAPTURE_PX,
  cabinetRunCount,
  cabinetStartAutoFillChanges,
  cabinetStartDropChanges,
  cabinetStartSelectedWall,
  cabinetStartRunAt,
  cabinetStartWallAt,
  type CabinetPlanTarget,
} from '../../editor/cabinets/cabinet-start';
import {
  libraryItemFor,
  libraryRow,
  libraryTrim,
  libraryWidthOk,
  libraryWidths,
} from '../../editor/cabinets/cabinet-library';
import {
  cabinetGroupPayload,
  cabinetGroupPlaceChanges,
  cabinetGroupSaves,
  cabinetGroupWidth,
  isCabinetDragOver,
  readCabinetDrag,
  type CabinetDrag,
} from './cabinet-groups';
import type { SavedGroupPayload } from '../../editor/edit/arrange-changes';
import type { MessageKey } from '../../server/messages/catalog';
import { editMenuModule } from '../../editor/shared/edit-menu-module';
import { lazyPart } from '../../editor/shared/lazy-part';

// EZD-2178: the Plan editor's Save as group dialog, from the edit menus' lazy module (11 rule 7).
const LazySaveGroupDialog = lazyPart(editMenuModule, 'SaveGroupDialog');
type SaveGroupResult = { ok: true } | { ok: false; messageKey: MessageKey };
import { startLongPress } from '../../a11y/long-press';
import { CONTEXT_MENU_PX, LONG_PRESS_MS } from '../../editor/plan/input';
import { isInsideInlineDialog } from '../../a11y/InlineDialog';
import styles from './CabinetRunView.module.css';
import { LengthInput } from '../../components/panel/LengthInput';

export type CabinetRunViewProps = {
  store: ModelStore;
  floors?: FloorChoice;
  // EZD-405: Edit model and holding the lock; without it the screen only reads.
  canEdit?: boolean;
  newId?: () => string;
  // EZD-406: the selection shared with the box inspector.
  selectionStore?: CabinetSelectionStore;
  // EZD-407: the Defaults "Cabinet fit" tolerance in inches; null while not set.
  fitTolerance?: number | null;
  // EZD-408: the Defaults "Cabinet auto-fill increment" in inches (3" when not given).
  autoFillIncrement?: number | null;
  // EZD-1614: the project's Defaults, read here for the takeoff's tile numbers (waste_tile, pattern_*,
  // tile_box_coverage) so the reading stays in this lazy chunk (11 Budgets); `tileDefaults` gives them by key instead.
  defaults?: Pick<ProjectDefaults, 'get' | 'subscribe'> | null;
  tileDefaults?: Readonly<Record<string, unknown>> | null;
  // EZD-734: the project, for the tile layout's client sign-off under the wall tile bar; without it the line is not
  // read.
  projectId?: string;
  // EZD-2155: the plan under the empty screen (where a drop lands, the selected wall); without it no run is started.
  planTarget?: CabinetPlanTarget;
  // EZD-2178: Save as group's save; POST /api/saved-groups by default, tests pass their own.
  saveGroup?: (name: string, payload: SavedGroupPayload) => Promise<SaveGroupResult>;
};

const NO_IDS: readonly string[] = [];
const selectedIdsOf = (p: CabinetPlanTarget) => p.selectedIds();

// EZD-1614: a tile layout's quantity on the tile bar (geometry takeoff.ts tileLayoutTakeoff).
export type CabinetTileQuantity = { measured: number; sf: number | null; boxes: number | null };
const TILE_TAKEOFF_KEYS = [
  'waste_tile',
  'pattern_straight',
  'pattern_diagonal',
  'pattern_herringbone',
  'tile_box_coverage',
] as const;
const tileTakeoffDefaults = (d: Readonly<Record<string, unknown>>): Record<string, unknown> =>
  Object.fromEntries(TILE_TAKEOFF_KEYS.map((k) => [k, d[k] ?? null]));

// The shared selection store, or one of the screen's own when none is given.
export function useCabinetSelectionStore(given?: CabinetSelectionStore): CabinetSelectionStore {
  const [own] = useState(createCabinetSelectionStore);
  return given ?? own;
}

// EZD-403: with the shared selection store, the run its Runs tab opened; else the first run on the floor.
const NO_RUN_STORE = createCabinetSelectionStore();
export function useCabinetModel(
  store: ModelStore,
  floors?: FloorChoice,
  selectionStore?: CabinetSelectionStore,
) {
  const runId = useStore(selectionStore ?? NO_RUN_STORE, (s) => s.runId);
  const chosen = useChosenFloor(floors);
  const objects = useStore(store, (s) => s.objects);
  const floorId = useMemo(
    () => (floors === undefined ? null : openFloorId(objects, chosen)),
    [objects, chosen, floors],
  );
  const parsed = useMemo(() => modelObjects(objects), [objects]);
  const view = useMemo(() => cabinetView(parsed, floorId, runId), [parsed, floorId, runId]);
  return { objects, parsed, floorId, view, runId };
}

function useCabinetView(
  store: ModelStore,
  floors?: FloorChoice,
  selectionStore?: CabinetSelectionStore,
): CabinetView | null {
  return useCabinetModel(store, floors, selectionStore).view;
}

// A drag in progress, in inches along the run. A move becomes a reorder once the pointer travels past MOVE_SLOP.
type Drag =
  | { kind: 'resize'; id: string; edge: 'left' | 'right'; width: number; startX: number; x: number }
  | { kind: 'move'; id: string; startX: number; x: number; moving: boolean };
const MOVE_SLOP = 1.5;

// The typed entry open in the header: a box's width (chain dimension, double-click) or a row's height. EZD-403: a box
// just dropped from the library carries its row, so the typed width keeps to the row's 3" steps within its range
// (any width on "Custom boxes") and takes the line's item for that width.
export type CabinetLibraryEntry = { key: string; custom: boolean; items: Record<string, string> };
export type CabinetEntry =
  | { kind: 'width'; id: string; library?: CabinetLibraryEntry }
  | { kind: 'height'; which: 'base' | 'upper' };
type Menu = { id: string; x: number; y: number };

const preview = (objects: Objects, changes: Change[]): ModelObject[] => {
  const next = new Map(objects);
  for (const c of changes) {
    if (c.value === null) next.delete(c.id);
    else next.set(c.id, c.value);
  }
  return modelObjects(next);
};

export function CabinetRunView({
  store,
  floors,
  canEdit = false,
  newId,
  selectionStore,
  fitTolerance = null,
  autoFillIncrement = null,
  defaults = null,
  tileDefaults = null,
  projectId,
  planTarget,
  saveGroup,
}: CabinetRunViewProps): ReactElement {
  const t = useT();
  const selStore = useCabinetSelectionStore(selectionStore);
  const { objects, parsed, floorId, view, runId } = useCabinetModel(store, floors, selStore);
  // EZD-1614: the wall tile's SF and boxes, as the takeoff counts them.
  const tileId = view?.layout.tile?.id ?? null;
  const projectTileDefaults = useDefault(defaults, tileTakeoffDefaults);
  // EZD-408: the Defaults "Cabinet auto-fill increment", read here unless the prop gives it.
  const defaultIncrement = useDefault(defaults, editorDefaults.autoFillIncrement);
  const tileQuantity = useMemo((): CabinetTileQuantity | null => {
    if (tileId === null) return null;
    const d = tileDefaults ?? projectTileDefaults;
    return tileLayoutTakeoff(parsed, takeoffSettingsFrom((k) => d[k]), tileId);
  }, [parsed, tileDefaults, projectTileDefaults, tileId]);
  // EZD-734: the tile layout's client sign-off, shown under the wall tile bar.
  const tileSignoff = useTileSignoff(projectId);
  // EZD-408: the Auto-fill result waiting for Confirm, for the model it was made from.
  const [filling, setFilling] = useState<{ objects: Objects; changes: Change[] } | null>(null);
  const fill = filling !== null && filling.objects === objects && canEdit ? filling : null;
  const selection = useStore(selStore, (s) => s.selection);
  const send = selStore.getState().send;
  const [drag, setDrag] = useState<Drag | null>(null);
  const [entry, setEntry] = useState<CabinetEntry | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  // EZD-2178: the group Save as group is naming, and the line said after a save or a refused placing.
  const [saving, setSaving] = useState<SavedGroupPayload | null>(null);
  const [notice, setNotice] = useState<MessageKey | null>(null);
  // EZD-2155: the plan's selection (the wall Auto-fill fills on the empty screen), and whether Auto-fill was pressed
  // with no wall selected.
  const planIds = useStoreValue(planTarget, selectedIdsOf, NO_IDS);
  const [needWall, setNeedWall] = useState(false);
  // EZD-2035: the Detail callout tool over the elevation (the rail's Detail button or its key while Cabinets is on).
  const sectionArmed = useSyncExternalStore(elevationSection.subscribe, elevationSection.get, () => false);
  const section = useCabinetSection(view, parsed, sectionArmed, canEdit);

  const dragChanges = useCallback(
    (d: Drag, v: CabinetView): Change[] => {
      if (d.kind === 'resize') {
        const width = cabinetSteppedWidth(d.width, cabinetEdgeSteps(d.edge, d.x - d.startX));
        return cabinetResizeChanges(v, parsed, d.id, width);
      }
      if (!d.moving) return [];
      const at = cabinetDropIndex(v, d.id, d.x);
      return at === null ? [] : cabinetReorderChanges(v, d.id, at);
    },
    [parsed],
  );

  // While dragging, the drawing shows the run as it will be.
  const shown = useMemo(() => {
    if (fill !== null) return cabinetView(preview(objects, fill.changes), floorId, runId);
    if (drag === null || view === null) return view;
    const changes = dragChanges(drag, view);
    return changes.length === 0 ? view : cabinetView(preview(objects, changes), floorId, runId);
  }, [fill, drag, view, objects, floorId, runId, dragChanges]);

  const apply = useCallback(
    (changes: Change[]) => (changes.length === 0 ? [] : store.applyEdit(changes)),
    [store],
  );

  const deleteSelected = useCallback(() => {
    if (view === null || selection.ids.length === 0) return;
    if (apply(cabinetDeleteChanges(view, selection.ids)).length > 0) send({ type: 'set', ids: [] });
  }, [view, selection.ids, apply, send]);

  const duplicate = useCallback(
    (ids: readonly string[]) => {
      if (view === null) return;
      const r = cabinetDuplicateChanges(view, parsed, ids, newId ?? (() => crypto.randomUUID()));
      if (apply(r.changes).length > 0) send({ type: 'set', ids: r.ids });
    },
    [view, parsed, newId, apply, send],
  );

  // Esc cancels a drag, then closes the menu or the typed entry, then clears the selection; with nothing left it
  // reaches the rail and ends the tool. With Edit model: Delete / Backspace remove the selected boxes and
  // Ctrl/Cmd+Z, Ctrl/Cmd+Shift+Z undo and redo.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      // EZD-2004 (audit A28): Escape inside an open picker or schedule closes that layer only.
      if (e.key === 'Escape' && isInsideInlineDialog(e.target)) return;
      if (e.key === 'Escape') {
        if (elevationSection.get()) elevationSection.set(false);
        else if (fill !== null) setFilling(null);
        else if (drag !== null) setDrag(null);
        else if (menu !== null) setMenu(null);
        else if (entry !== null) setEntry(null);
        else if (selection.ids.length > 0) send({ type: 'escape' });
        else return;
        e.preventDefault();
        return;
      }
      if (!canEdit || isTypingTarget(e.target)) return;
      if ((e.key === 'Delete' || e.key === 'Backspace') && selection.ids.length > 0) {
        e.preventDefault();
        deleteSelected();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) store.redo();
        else store.undo();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [fill, drag, menu, entry, selection.ids.length, canEdit, deleteSelected, store, send]);

  const edit: CabinetEditHandlers | undefined =
    !canEdit || view === null || fill !== null
      ? undefined
      : {
          beginResize: (id, edge, x) => {
            const slot = [...view.layout.base, ...view.layout.upper].find((s) => s.id === id);
            if (slot === undefined) return;
            setMenu(null);
            setDrag({ kind: 'resize', id, edge, width: slot.width, startX: x, x });
          },
          beginMove: (id, x) => {
            setMenu(null);
            setDrag({ kind: 'move', id, startX: x, x, moving: false });
          },
          // True once the pointer should be held by the drawing: a resize, or a move past MOVE_SLOP.
          move: (x) => {
            if (drag === null) return false;
            const next: Drag =
              drag.kind === 'move'
                ? { ...drag, x, moving: drag.moving || Math.abs(x - drag.startX) > MOVE_SLOP }
                : { ...drag, x };
            setDrag(next);
            return next.kind === 'resize' || next.moving;
          },
          // True when the drag was a real edit or reorder, so the click that ends it does nothing more.
          end: (x) => {
            if (drag === null) return false;
            const d = { ...drag, x } as Drag;
            const done = d.kind === 'move' ? d.moving || Math.abs(x - d.startX) > MOVE_SLOP : true;
            setDrag(null);
            const final = d.kind === 'move' ? { ...d, moving: done } : d;
            apply(dragChanges(final, view));
            if (d.kind === 'resize') send({ type: 'click', id: d.id });
            return done;
          },
          cancel: () => setDrag(null),
          openWidth: (id) => {
            setMenu(null);
            send({ type: 'click', id });
            setEntry({ kind: 'width', id });
          },
          openHeight: (which) => {
            setMenu(null);
            setEntry({ kind: 'height', which });
          },
          openMenu: (id, x, y) => {
            if (!isCabinetSelected(selection, id)) send({ type: 'click', id });
            setMenu({ id, x, y });
          },
          isDragging: drag !== null,
        };

  const typed = (text: string): boolean => {
    if (view === null || entry === null) return false;
    const r = parseLength(text, 'positive');
    if (!r.ok) return false;
    let changes: Change[];
    if (entry.kind === 'width' && entry.library !== undefined) {
      const lib = entry.library;
      const row = libraryRow(lib.key);
      if (row === null || !libraryWidthOk(row, r.inches, lib.custom)) return false;
      changes = cabinetLibraryWidthChanges(
        view,
        parsed,
        entry.id,
        r.inches,
        libraryItemFor(lib.items, r.inches),
      );
    } else {
      changes =
        entry.kind === 'width'
          ? cabinetResizeChanges(view, parsed, entry.id, r.inches)
          : cabinetHeightChanges(view, parsed, entry.which, r.inches);
    }
    apply(changes);
    setEntry(null);
    return true;
  };

  const tile: CabinetTileHandlers | undefined =
    !canEdit || view === null || fill !== null
      ? undefined
      : {
          add: () => apply(wallTileAddChanges(view, newId ?? (() => crypto.randomUUID()))),
          edit: (e) => apply(wallTileChanges(view, parsed, e)).length > 0,
        };

  // EZD-408: Auto-fill is offered with Edit model and the lock, for a run on a wall.
  // EZD-2155: with no run yet, the handlers are there only while the first run's fill waits for Confirm.
  const autoFill: CabinetAutoFillHandlers | undefined = !canEdit
    ? undefined
    : view === null
      ? fill === null
        ? undefined
        : {
            previewing: true,
            starting: true,
            start: () => {},
            confirm: () => {
              setFilling(null);
              if (apply(fill.changes).length > 0) planTarget?.select([]);
            },
            cancel: () => setFilling(null),
          }
      : view.layout.wall === null
        ? undefined
        : {
          previewing: fill !== null,
          start: () => {
            setMenu(null);
            setEntry(null);
            setDrag(null);
            const r = cabinetAutoFillChanges(
              view,
              parsed,
              autoFillIncrement ?? defaultIncrement ?? 3,
              newId ?? (() => crypto.randomUUID()),
            );
            if (r.changes.length === 0) return;
            send({ type: 'set', ids: [] });
            setFilling({ objects, changes: r.changes });
          },
          confirm: () => {
            if (fill === null) return;
            setFilling(null);
            apply(fill.changes);
          },
          cancel: () => setFilling(null),
        };

  // EZD-403 (S04 "Library row ... | Drag onto plan strip or elevation to insert a box; drop position sets order in the
  // run | Width set by typing in the dimension bar on drop"): a row dropped on the drawing is placed where it was let
  // go (one undo step), selected, and its width is offered to type when the row has more than one; a trim is added
  // along its row of the run.
  const libraryDrop: ((d: CabinetDrag, x: number) => void) | undefined =
    !canEdit || view === null || fill !== null
      ? undefined
      : (d, x) => {
          setMenu(null);
          setDrag(null);
          setNotice(null);
          if (d.kind === 'group') {
            // EZD-2178: a copy of the saved group at the drop, its own objects (new ids), selected.
            const r = cabinetGroupPlaceChanges(view, d.payload, x, newId ?? (() => crypto.randomUUID()));
            if (apply(r.changes).length > 0) send({ type: 'set', ids: r.ids });
            else setNotice('office.saved_groups.place_failed');
            return;
          }
          const id = (newId ?? (() => crypto.randomUUID()))();
          if (d.kind === 'trim') {
            const trim = libraryTrim(d.trim);
            if (trim !== null) apply(cabinetTrimChanges(view, parsed, trim, id));
            return;
          }
          const row = libraryRow(d.key);
          if (row === null) return;
          const changes = cabinetLibraryInsertChanges(
            view,
            row,
            d.width,
            x,
            id,
            libraryItemFor(d.items, d.width),
          );
          if (apply(changes).length === 0) return;
          send({ type: 'set', ids: [id] });
          setEntry(
            d.custom || libraryWidths(row).length > 1
              ? { kind: 'width', id, library: { key: row.key, custom: d.custom, items: d.items } }
              : null,
          );
        };

  // EZD-2155: the empty screen's handlers; absent without Edit model and the lock, once a run is on the floor, and
  // while a fill waits for Confirm. The new run is named by its number in the project ("Run 1").
  const start: CabinetStartHandlers | undefined =
    !canEdit || view !== null || fill !== null || planTarget === undefined
      ? undefined
      : (() => {
          const nextId = newId ?? (() => crypto.randomUUID());
          const name = () => t('office.cabinets.run.new_name', { n: String(cabinetRunCount(parsed) + 1) });
          const captureIn = () => START_CAPTURE_PX / Math.max(planTarget.pixelsPerInch(), 1e-6);
          return {
            needWall,
            onClick: (clientX, clientY) => {
              const at = planTarget.pointAt(clientX, clientY);
              const wallId = at === null ? null : cabinetStartWallAt(parsed, floorId, at, captureIn());
              planTarget.select(wallId === null ? [] : [wallId]);
              if (wallId !== null) setNeedWall(false);
            },
            // A row let go within its own depth of a wall stands against that wall; a trim needs a run to run along.
            onDrop: (d, clientX, clientY) => {
              if (d.kind === 'group') {
                // EZD-2178: a saved group let go by a wall starts a run there holding a copy of the group.
                const at = planTarget.pointAt(clientX, clientY);
                if (at === null) return;
                const groupRows = cabinetGroupWidth(d.payload);
                const depth = CABINET_BASE_DEPTH;
                const wallId = cabinetStartWallAt(parsed, floorId, at, depth + captureIn());
                const run =
                  wallId === null
                    ? null
                    : cabinetStartRunAt(parsed, { wallId, at, width: groupRows, runId: nextId(), name: name() });
                const v = run === null ? null : cabinetView([...parsed, run], run.data.level, run.id);
                if (v === null) return;
                const r = cabinetGroupPlaceChanges(v, d.payload, 0, nextId);
                if (apply(r.changes).length === 0) return;
                setNeedWall(false);
                planTarget.select([]);
                send({ type: 'set', ids: r.ids });
                return;
              }
              if (d.kind !== 'row') return;
              const row = libraryRow(d.key);
              const at = planTarget.pointAt(clientX, clientY);
              if (row === null || at === null) return;
              const wallId = cabinetStartWallAt(parsed, floorId, at, row.depth + captureIn());
              if (wallId === null) return;
              const boxId = nextId();
              const changes = cabinetStartDropChanges(parsed, {
                wallId,
                at,
                row,
                width: d.width,
                runId: nextId(),
                boxId,
                name: name(),
                catalogItemId: libraryItemFor(d.items, d.width),
              });
              if (apply(changes).length === 0) return;
              setNeedWall(false);
              planTarget.select([]);
              send({ type: 'set', ids: [boxId] });
              setEntry(
                d.custom || libraryWidths(row).length > 1
                  ? { kind: 'width', id: boxId, library: { key: row.key, custom: d.custom, items: d.items } }
                  : null,
              );
            },
            autoFill: () => {
              const wallId = cabinetStartSelectedWall(parsed, floorId, planIds);
              if (wallId === null) {
                setNeedWall(true);
                return;
              }
              const r = cabinetStartAutoFillChanges(parsed, {
                wallId,
                increment: autoFillIncrement ?? defaultIncrement ?? 3,
                runId: nextId(),
                name: name(),
                newId: nextId,
              });
              if (r.changes.length === 0) return;
              setNeedWall(false);
              setEntry(null);
              send({ type: 'set', ids: [] });
              setFilling({ objects, changes: r.changes });
            },
          };
        })();

  const menuIds =
    menu === null ? [] : isCabinetSelected(selection, menu.id) ? selection.ids : [menu.id];
  return (
    <>
    {saving !== null && canEdit ? (
      <LazySaveGroupDialog
        payload={saving}
        save={saveGroup}
        onClose={() => setSaving(null)}
        onSaved={() => {
          setSaving(null);
          setNotice('office.saved_groups.saved');
          cabinetGroupSaves.set(cabinetGroupSaves.get() + 1);
        }}
      />
    ) : null}
    <CabinetRunScreen
      notice={notice}
      view={shown}
      start={start}
      fitTolerance={fitTolerance}
      autoFill={autoFill}
      tile={tile}
      tileQuantity={tileQuantity}
      tileSignoff={tileSignoff}
      selection={selection}
      onInput={(i) => {
        if (i.type === 'click') {
          setMenu(null);
          setNotice(null);
        }
        send(i);
      }}
      edit={edit}
      entry={canEdit ? entry : null}
      onEntry={typed}
      onEntryClose={() => setEntry(null)}
      onLibraryDrop={libraryDrop}
      section={section}
      menu={
        canEdit && menu !== null
          ? {
              x: menu.x,
              y: menu.y,
              onSwap: () => {
                setMenu(null);
                send({ type: 'click', id: menu.id });
                selStore.getState().openSwap(menu.id);
              },
              onDuplicate: () => {
                setMenu(null);
                duplicate(menuIds);
              },
              onSaveGroup: () => {
                setMenu(null);
                const payload = view === null ? null : cabinetGroupPayload(view, parsed, menuIds);
                if (payload !== null) setSaving(payload);
              },
              onDelete: () => {
                setMenu(null);
                if (view !== null && apply(cabinetDeleteChanges(view, menuIds)).length > 0) {
                  send({ type: 'set', ids: [] });
                }
              },
            }
          : null
      }
    />
    </>
  );
}

export function CabinetRunStatus({
  store,
  floors,
  selectionStore,
}: CabinetRunViewProps): ReactElement | null {
  const t = useT();
  const view = useCabinetView(store, floors, selectionStore);
  if (view === null) return null;
  return (
    <StatusItem label="office.cabinets.status_view">
      <span data-testid="status-cabinet-view">
        {t('office.cabinets.status_view_value', { letter: view.letter })}
      </span>
    </StatusItem>
  );
}

// EZD-405: what the drawing calls while editing; absent without Edit model and the lock.
export type CabinetEditHandlers = {
  beginResize(id: string, edge: 'left' | 'right', x: number): void;
  beginMove(id: string, x: number): void;
  move(x: number): boolean;
  end(x: number): boolean;
  cancel(): void;
  openWidth(id: string): void;
  openHeight(which: 'base' | 'upper'): void;
  openMenu(id: string, x: number, y: number): void;
  isDragging: boolean;
};

// EZD-408: Auto-fill run; absent without Edit model and the lock, or for a run off every wall.
export type CabinetAutoFillHandlers = {
  // The filled run is drawn and waits for Confirm or Cancel.
  previewing: boolean;
  // EZD-2155: the fill is a wall's first run, so no boxes are replaced (the bar leaves the replace note out).
  starting?: boolean;
  start(): void;
  confirm(): void;
  cancel(): void;
};

// EZD-2155: what the empty screen calls to start the floor's first run, at pointer positions in client px; absent
// without Edit model and the lock.
export type CabinetStartHandlers = {
  // Auto-fill run was pressed with no wall selected: the screen says to select one.
  needWall: boolean;
  // A click: selects the wall under it on the plan (none there clears the selection).
  onClick(clientX: number, clientY: number): void;
  onDrop(d: CabinetDrag, clientX: number, clientY: number): void;
  autoFill(): void;
};

// EZD-733: the wall tile edits; absent without Edit model and the lock. `edit` is false when nothing changed or the
// value was refused.
export type CabinetTileHandlers = {
  add(): void;
  edit(e: WallTileEdit): boolean;
};

export type CabinetMenuProps = {
  x: number;
  y: number;
  // EZD-406: opens the box inspector's Swap box list for the box under the pointer.
  onSwap?: () => void;
  onDuplicate(): void;
  // EZD-2178: opens Save as group for the menu's boxes.
  onSaveGroup?: () => void;
  onDelete(): void;
};

export type CabinetRunScreenProps = {
  view: CabinetView | null;
  selection: CabinetSelection;
  onInput: (i: CabinetSelectionInput) => void;
  edit?: CabinetEditHandlers;
  entry?: CabinetEntry | null;
  // Returns false when the text is refused (the entry stays open with its message).
  onEntry?: (text: string) => boolean;
  onEntryClose?: () => void;
  menu?: CabinetMenuProps | null;
  tile?: CabinetTileHandlers;
  // EZD-1614: the wall tile's SF and boxes; null when the takeoff does not count it.
  tileQuantity?: CabinetTileQuantity | null;
  // EZD-734: the tile layout's client sign-off, shown under the wall tile bar; null before any.
  tileSignoff?: TileSignoff | null;
  // EZD-407: the Defaults fit tolerance in inches; null while not set (counts as 0).
  fitTolerance?: number | null;
  autoFill?: CabinetAutoFillHandlers;
  // EZD-403: a library row or trim dropped on the drawing at `x` inches along the run; absent without Edit model and
  // the lock.
  onLibraryDrop?: (d: CabinetDrag, x: number) => void;
  // EZD-2178: the line said after Save as group saved, or when a saved group could not be placed.
  notice?: MessageKey | null;
  // EZD-2035: the Detail callout tool's section line and the elevation's section callouts (ElevationSection.tsx).
  section?: CabinetSectionProps;
  // EZD-2155: starts the first run from the empty screen.
  start?: CabinetStartHandlers;
};

// EZD-407 (S04 Controls "Fit chip ("Run 117" fits wall 117 1/2" · 1/2" scribe") | Canvas header | Display; click zooms
// to the filler/scribe location"; S04 States "Run mismatch: fit chip turns to warning with the difference"; board
// S04Cabinets; AC-EZD-407-1; vault/build/assumptions.md EZD-407): green when the run fits its wall, amber with the gap
// otherwise. A click selects the base row's fillers (no zoom on this screen yet). None for a run off every wall.
function FitChip({
  view,
  tolerance,
  onInput,
}: {
  view: CabinetView;
  tolerance: number | null;
  onInput: (i: CabinetSelectionInput) => void;
}): ReactElement | null {
  const t = useT();
  const fit = cabinetViewFit(view, tolerance);
  if (fit === null) return null;
  const fillers = cabinetFitFillerIds(view);
  const params = {
    run: inchText(fit.total),
    wall: inchText(fit.wallLength),
    scribe: inchText(fit.scribe),
    gap: inchText(Math.abs(fit.gap)),
  };
  const text = fit.fits
    ? t('office.cabinets.fit.fits', params)
    : fit.gap < 0
      ? t('office.cabinets.fit.long', params)
      : t('office.cabinets.fit.short', params);
  const body = (
    <>
      <Icon name={fit.fits ? 'check' : 'error'} size={16} />
      {text}
    </>
  );
  const common = {
    className: fit.fits ? styles.fitChip : `${styles.fitChip} ${styles.fitMismatch}`,
    'data-testid': 'cabinet-fit-chip',
    'data-fit': fit.fits ? 'fits' : 'mismatch',
  };
  return fillers.length === 0 ? (
    <span {...common} role="status">
      {body}
    </span>
  ) : (
    <button
      type="button"
      {...common}
      title={t('office.cabinets.fit.show_fillers')}
      onClick={() => onInput({ type: 'set', ids: fillers })}
    >
      {body}
    </button>
  );
}

export function CabinetRunScreen(props: CabinetRunScreenProps): ReactElement {
  const {
    view,
    selection,
    onInput,
    edit,
    entry = null,
    onEntry,
    onEntryClose,
    menu = null,
    tile,
    tileQuantity = null,
    tileSignoff = null,
    fitTolerance = null,
    autoFill,
    onLibraryDrop,
    section,
    start,
    notice = null,
  } = props;
  const t = useT();
  const sectionRef = useRef<HTMLElement>(null);
  if (view === null) {
    // EZD-1986 (audit F9; S04 "Empty wall: no boxes; prompt"): with no run on the floor the screen is see-through, so
    // the room stays visible on the plan, and the prompt sits at the top of the canvas instead of over the room.
    return (
      <section
        className={`${styles.screen} ${styles.screenEmpty}`}
        data-testid="cabinet-run"
        data-empty=""
        aria-label={t('office.cabinets.region')}
        onClick={start === undefined ? undefined : (e) => start.onClick(e.clientX, e.clientY)}
        onDragOver={
          start === undefined
            ? undefined
            : (e) => {
                if (!isCabinetDragOver(e.dataTransfer.types)) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = 'copy';
              }
        }
        onDrop={
          start === undefined
            ? undefined
            : (e) => {
                const d = readCabinetDrag(e.dataTransfer);
                if (d === null) return;
                e.preventDefault();
                start.onDrop(d, e.clientX, e.clientY);
              }
        }
      >
        {/* EZD-2155 (AC-EZD-2155-2): the Auto-fill run control sits with the prompt; off without Edit model and the
            lock, as in the run header. */}
        <div className={styles.emptyBar}>
          <p className={styles.empty} data-testid="cabinet-run-empty">
            {t('office.cabinets.empty')}
          </p>
          <button
            type="button"
            className={styles.autoFill}
            data-testid="cabinet-auto-fill"
            disabled={start === undefined}
            onClick={(e) => {
              e.stopPropagation();
              start?.autoFill();
            }}
          >
            {t('office.cabinets.auto_fill')}
          </button>
        </div>
        {start?.needWall === true ? (
          <p className={styles.emptyNote} data-testid="cabinet-start-need-wall" role="status">
            {t('office.cabinets.start.need_wall')}
          </p>
        ) : null}
      </section>
    );
  }
  const { summary } = view;
  const runSelected = isRunSelected(view, selection.ids);
  const openMenu =
    edit === undefined
      ? undefined
      : (id: string, clientX: number, clientY: number) => {
          const r = sectionRef.current?.getBoundingClientRect();
          edit.openMenu(id, clientX - (r?.left ?? 0), clientY - (r?.top ?? 0));
        };
  return (
    <section
      ref={sectionRef}
      className={styles.screen}
      data-testid="cabinet-run"
      aria-label={t('office.cabinets.region')}
    >
      <header className={styles.header} data-testid="cabinet-run-header">
        {/* EZD-419: a click on the run name selects the run; the inspector shows the run (S03 inspector). */}
        <button
          type="button"
          className={styles.name}
          data-testid="cabinet-run-name"
          aria-pressed={runSelected}
          title={t('office.cabinets.run.select')}
          onClick={() => onInput({ type: 'click', id: view.run.id })}
        >
          {summary.name}
        </button>
        <span className={styles.counts} data-testid="cabinet-run-counts">
          {t('office.cabinets.boxes', { count: summary.boxCount })}
          {' · '}
          {t('office.cabinets.fillers', { count: summary.fillerCount })}
        </span>
        {view.offWall ? (
          <span className={styles.notOnWall} data-testid="cabinet-run-not-on-wall" role="status">
            <Icon name="error" size={16} />
            {t('office.cabinets.not_on_wall')}
          </span>
        ) : null}
        <label className={styles.picker}>
          <span className={styles.pickerLabel}>{t('office.cabinets.elevation_picker')}</span>
          <select data-testid="cabinet-elevation-picker" defaultValue={view.letter}>
            {view.elevations.map((l) => (
              <option key={l} value={l}>
                {l}
              </option>
            ))}
          </select>
        </label>
        <span className={styles.grow} />
        <FitChip view={view} tolerance={fitTolerance} onInput={onInput} />
        <button
          type="button"
          className={styles.autoFill}
          data-testid="cabinet-auto-fill"
          disabled={autoFill === undefined || autoFill.previewing}
          onClick={() => autoFill?.start()}
        >
          {t('office.cabinets.auto_fill')}
        </button>
      </header>
      {section?.armed === true ? (
        <div className={styles.fillBar} data-testid="cabinet-section-hint" role="status">
          <span>{t('office.cabinets.section_hint')}</span>
        </div>
      ) : null}
      {notice !== null ? (
        <div className={styles.fillBar} data-testid="cabinet-group-notice" role="status">
          <span>{t(notice)}</span>
        </div>
      ) : null}
      {autoFill?.previewing === true ? (
        <div className={styles.fillBar} data-testid="cabinet-auto-fill-bar" role="status">
          <span className={styles.tileTitle}>{t('office.cabinets.auto_fill.preview')}</span>
          {autoFill.starting === true ? null : <span>{t('office.cabinets.auto_fill.replace_note')}</span>}
          <button
            type="button"
            className={styles.fillConfirm}
            data-testid="cabinet-auto-fill-confirm"
            onClick={autoFill.confirm}
          >
            {t('office.cabinets.auto_fill.confirm')}
          </button>
          <button
            type="button"
            className={styles.tileButton}
            data-testid="cabinet-auto-fill-cancel"
            onClick={autoFill.cancel}
          >
            {t('office.cabinets.auto_fill.cancel')}
          </button>
        </div>
      ) : null}
      {entry !== null && onEntry !== undefined ? (
        <DimEntry
          key={entryKey(entry)}
          view={view}
          entry={entry}
          onEntry={onEntry}
          onClose={onEntryClose}
        />
      ) : null}
      {view.layout.face !== null ? <WallTileBar view={view} tile={tile} quantity={tileQuantity} signoff={tileSignoff} /> : null}
      <RunDrawing
        view={view}
        selection={selection}
        onInput={onInput}
        edit={edit}
        onMenu={openMenu}
        tile={tile}
        onLibraryDrop={onLibraryDrop}
        section={section}
      />
      {menu !== null ? (
        <div
          className={styles.menu}
          role="menu"
          aria-label={t('office.cabinets.menu')}
          data-testid="cabinet-menu"
          style={{ left: menu.x, top: menu.y }}
        >
          {menu.onSwap !== undefined ? (
            <button type="button" role="menuitem" className={styles.menuItem} onClick={menu.onSwap}>
              {t('office.cabinets.swap')}
            </button>
          ) : null}
          <button
            type="button"
            role="menuitem"
            className={styles.menuItem}
            onClick={menu.onDuplicate}
          >
            {t('office.cabinets.duplicate')}
          </button>
          <button type="button" role="menuitem" className={styles.menuItem} onClick={menu.onDelete}>
            {t('office.cabinets.delete')}
          </button>
          {menu.onSaveGroup !== undefined ? (
            <button
              type="button"
              role="menuitem"
              className={styles.menuItem}
              data-testid="cabinet-menu-save-group"
              onClick={menu.onSaveGroup}
            >
              {t('office.edit.save_group')}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

const PATTERN_KEYS = {
  straight: 'office.cabinets.tile.pattern.straight',
  diagonal: 'office.cabinets.tile.pattern.diagonal',
  herringbone: 'office.cabinets.tile.pattern.herringbone',
} as const satisfies Record<TilePattern, string>;

// One typed length of the tile bar: Enter or leaving the field takes it; a refused value is marked and kept.
function TileLength({
  label,
  testId,
  value,
  zero,
  disabled,
  onValue,
}: {
  label: string;
  testId: string;
  value: number;
  zero: boolean;
  disabled: boolean;
  onValue: (inches: number) => boolean;
}): ReactElement {
  const [refused, setRefused] = useState(false);
  const take = (input: HTMLInputElement) => {
    if (input.value === inchText(value)) return;
    const r = parseLength(input.value, zero ? 'other' : 'positive');
    const ok = r.ok && (zero ? r.inches >= 0 : true) && onValue(r.inches);
    setRefused(!ok && !(r.ok && r.inches === value));
  };
  return (
    <label className={styles.entryLabel}>
      {label}
      <LengthInput
        key={value}
        className={styles.tileInput}
        data-testid={testId}
        defaultValue={inchText(value)}
        disabled={disabled}
        aria-invalid={refused ? 'true' : undefined}
        onBlur={(e) => take(e.currentTarget)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            take(e.currentTarget);
          }
        }}
      />
    </label>
  );
}

function WallTileBar({
  view,
  tile,
  quantity,
  signoff = null,
}: {
  view: CabinetView;
  tile?: CabinetTileHandlers;
  quantity: CabinetTileQuantity | null;
  signoff?: TileSignoff | null;
}): ReactElement {
  const t = useT();
  const layout = view.layout.tile;
  const start = wallTileStart(view);
  const disabled = tile === undefined;
  if (layout === null || start === null) {
    return (
      <div className={styles.tileBar} data-testid="cabinet-tile-bar">
        <span className={styles.tileTitle}>{t('office.cabinets.tile.title')}</span>
        <button
          type="button"
          className={styles.tileButton}
          data-testid="cabinet-tile-add"
          disabled={disabled}
          onClick={() => tile?.add()}
        >
          {t('office.cabinets.tile.add')}
        </button>
      </div>
    );
  }
  const a = layout.spec;
  const edit = (e: WallTileEdit) => tile?.edit(e) ?? false;
  return (
    <div className={styles.tileBar} data-testid="cabinet-tile-bar">
      <span className={styles.tileTitle}>{t('office.cabinets.tile.title')}</span>
      <label className={styles.entryLabel}>
        {t('office.cabinets.tile.pattern')}
        <select
          className={styles.tileSelect}
          data-testid="cabinet-tile-pattern"
          value={a.pattern}
          disabled={disabled}
          onChange={(e) => edit({ pattern: e.currentTarget.value as TilePattern })}
        >
          {TILE_PATTERNS.map((p) => (
            <option key={p} value={p}>
              {t(PATTERN_KEYS[p])}
            </option>
          ))}
        </select>
      </label>
      <TileLength
        label={t('office.cabinets.tile.width')}
        testId="cabinet-tile-width"
        value={a.tileWidth}
        zero={false}
        disabled={disabled}
        onValue={(n) => edit({ tileWidth: n })}
      />
      <TileLength
        label={t('office.cabinets.tile.height')}
        testId="cabinet-tile-height"
        value={a.tileHeight}
        zero={false}
        disabled={disabled}
        onValue={(n) => edit({ tileHeight: n })}
      />
      <TileLength
        label={t('office.cabinets.tile.joint')}
        testId="cabinet-tile-joint"
        value={a.joint}
        zero
        disabled={disabled}
        onValue={(n) => edit({ joint: n })}
      />
      <TileLength
        label={t('office.cabinets.tile.start_left')}
        testId="cabinet-tile-start-left"
        value={start.fromLeft}
        zero
        disabled={disabled}
        onValue={(n) => edit({ startFromLeft: n })}
      />
      <TileLength
        label={t('office.cabinets.tile.start_height')}
        testId="cabinet-tile-start-height"
        value={start.height}
        zero
        disabled={disabled}
        onValue={(n) => edit({ startHeight: n })}
      />
      <TileLength
        label={t('office.cabinets.tile.set_height')}
        testId="cabinet-tile-set-height"
        value={layout.height}
        zero={false}
        disabled={disabled}
        onValue={(n) => edit({ height: n })}
      />
      {quantity !== null ? (
        <span className={styles.tileQuantity} data-testid="cabinet-tile-quantity">
          {quantity.sf !== null && quantity.boxes !== null
            ? t('office.cabinets.tile.quantity', {
                sf: quantity.sf.toFixed(1),
                boxes: String(quantity.boxes),
              })
            : t('office.cabinets.tile.quantity_no_waste', { sf: quantity.measured.toFixed(1) })}
        </span>
      ) : null}
      <TileSignoffNote signoff={signoff} className={styles.tileQuantity} testId="cabinet-tile-signoff" />
      {layout.tooMany ? (
        <span className={styles.entryRefused} role="status" data-testid="cabinet-tile-too-many">
          {t('office.cabinets.tile.too_many')}
        </span>
      ) : null}
    </div>
  );
}

// EZD-1614: a piece an opening reaches into: its area less the opening (even-odd fill) and its lines, none of them
// through the opening.
function HoledTilePiece({
  piece,
  openings,
  yAt,
}: {
  piece: TilePiece;
  openings: readonly { x0: number; y0: number; x1: number; y1: number }[];
  yAt: (y: number) => number;
}): ReactElement {
  const ring = (r: readonly Point[]) =>
    `M${r.map((q) => `${q.x},${yAt(q.y)}`).join('L')}Z`;
  const lines = tilePieceEdges(piece, openings)
    .map(([a, b]) => `M${a.x},${yAt(a.y)}L${b.x},${yAt(b.y)}`)
    .join('');
  return (
    <g
      data-tile-cut="true"
      data-tile-holes={piece.holes?.length ?? 0}
      data-x0={Math.min(...piece.points.map((q) => q.x))}
      data-y0={Math.min(...piece.points.map((q) => q.y))}
    >
      <path
        d={[piece.points, ...(piece.holes ?? [])].map(ring).join('')}
        fillRule="evenodd"
        className={styles.tileCutFill}
      />
      <path d={lines} className={styles.tileCutEdge} data-tile-edges="" />
    </g>
  );
}

const entryKey = (e: CabinetEntry) => (e.kind === 'width' ? `w-${e.id}` : `h-${e.which}`);

// The typed size: Enter takes it, Esc (the screen's key handler) or leaving the field closes it.
function DimEntry({
  view,
  entry,
  onEntry,
  onClose,
}: {
  view: CabinetView;
  entry: CabinetEntry;
  onEntry: (text: string) => boolean;
  onClose?: () => void;
}): ReactElement {
  const t = useT();
  const [refused, setRefused] = useState(false);
  let label: string;
  let value: number;
  if (entry.kind === 'width') {
    const slot = [...view.layout.base, ...view.layout.upper].find((s) => s.id === entry.id);
    label = `${slot?.code ?? ''} ${t('office.cabinets.width')}`.trim();
    value = slot?.width ?? 0;
  } else {
    const h = view.layout.heights.find((x) => x.kind === entry.which);
    label = t(
      entry.which === 'base' ? 'office.cabinets.height_base' : 'office.cabinets.height_upper',
    );
    value = h === undefined ? 0 : h.to - h.from;
  }
  // EZD-403: a box just dropped from a vendor line takes the row's widths only.
  const libRow =
    entry.kind === 'width' && entry.library !== undefined && !entry.library.custom
      ? libraryRow(entry.library.key)
      : null;
  const libraryRange =
    libRow === null ? null : { min: inchText(libRow.min), max: inchText(libRow.max) };
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const text = String(new FormData(e.currentTarget).get('size') ?? '');
    setRefused(!onEntry(text));
  };
  return (
    <form
      className={styles.entry}
      data-testid="cabinet-dim-entry"
      data-entry={entry.kind}
      onSubmit={submit}
    >
      <label className={styles.entryLabel}>
        {label}
        <LengthInput
          name="size"
          className={styles.entryInput}
          data-testid="cabinet-dim-input"
          defaultValue={inchText(value)}
          autoFocus
          onFocus={(e) => e.currentTarget.select()}
          onBlur={() => onClose?.()}
          aria-invalid={refused ? 'true' : undefined}
        />
      </label>
      {refused ? (
        <span className={styles.entryRefused} role="alert">
          {libraryRange === null
            ? t('office.cabinets.entry_refused')
            : t('office.cabinets.library.width_refused', libraryRange)}
        </span>
      ) : null}
    </form>
  );
}

const MARGIN = 12;
const LABEL_GAP = 10;
const SECTION_GAP = 20;
const CHAIN_DROP = 8;
const DIM_OFFSET = 10;
const TICK = 1.5;

const EDGE = 1.5;

function RunDrawing({
  view,
  selection,
  onInput,
  edit,
  onMenu,
  tile,
  onLibraryDrop,
  section,
}: Pick<CabinetRunScreenProps, 'selection' | 'onInput' | 'edit' | 'tile' | 'onLibraryDrop' | 'section'> & {
  view: CabinetView;
  onMenu?: (id: string, clientX: number, clientY: number) => void;
}): ReactElement {
  const t = useT();
  const svgRef = useRef<SVGSVGElement>(null);
  // Set when a drag ends as an edit, so the click the browser sends after it changes nothing.
  const swallow = useRef(false);
  // The finger hold under way on a box, if any (A19).
  const stopHold = useRef<(() => void) | null>(null);
  useEffect(() => () => stopHold.current?.(), []);
  const toPoint = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
    const svg = svgRef.current;
    const m = svg?.getScreenCTM();
    if (svg === null || m === null || m === undefined) return { x: 0, y: 0 };
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
    return { x: p.x, y: p.y };
  };
  const toX = (e: { clientX: number; clientY: number }): number => toPoint(e).x;
  // EZD-733: the tile start point while it is dragged, in the elevation's x and height above the floor.
  const [tileDrag, setTileDrag] = useState<{ x: number; h: number } | null>(null);
  const capture = (pointerId: number) => {
    try {
      svgRef.current?.setPointerCapture(pointerId);
    } catch {
      // A pointer that already ended cannot be captured; the drag ends on its own.
    }
  };
  const { layout } = view;
  const { base, upper, wall, windows, heights } = layout;
  const all = [...base, ...upper];
  // EZD-3012b: a hosted base row with gaps reaches past the run total.
  const rightEnd = Math.max(layout.total, ...all.map((s) => s.x + s.width), 0);
  const leftEnd = Math.min(0, wall?.from ?? 0, ...windows.map((w) => w.x));
  const farRight = Math.max(rightEnd, wall?.to ?? 0, ...windows.map((w) => w.x + w.width));
  const dimX = farRight + DIM_OFFSET;
  const x0 = leftEnd - MARGIN;
  const width = dimX + 16 - x0;

  // Plan strip: the wall face at y = planTop, cabinets toward the room.
  const planTop = LABEL_GAP;
  const depth = Math.max(24, ...base.map((s) => s.depth));
  const planBottom = planTop + depth;
  // Elevation: y = elevTop + (topH - h) for a height h above the floor.
  const elevTop = planBottom + SECTION_GAP + LABEL_GAP;
  const topH = Math.max(
    0,
    ...all.map((s) => s.top),
    ...heights.map((h) => h.to),
    ...windows.map((w) => w.top),
    layout.tile?.height ?? 0,
  );
  const yAt = (h: number) => elevTop + (topH - h);
  // A pointer on the elevation as a tile start point, to the 1/16" storage grain (Q-0207), never below the floor.
  const sixteenth = (n: number) => Math.round(n * 16) / 16;
  const tileAt = (e: { clientX: number; clientY: number }) => {
    const p = toPoint(e);
    return { x: sixteenth(p.x), h: Math.max(0, sixteenth(elevTop + topH - p.y)) };
  };
  const floorY = yAt(0);
  const chainY = floorY + CHAIN_DROP;
  const height = chainY + 10;

  // EZD-410: every box of a run left off its wall is drawn red in both views (S04 Validation).
  const state = (id: string) => ({
    'data-flagged': view.offWall ? 'true' : undefined,
    'data-selected': isCabinetSelected(selection, id) ? 'true' : undefined,
    'data-hovered':
      selection.hoveredId !== null && sameId(selection.hoveredId, id) ? 'true' : undefined,
  });
  const handlers = (id: string) => ({
    onClick: (e: ReactMouseEvent) => {
      e.stopPropagation();
      if (swallow.current) {
        swallow.current = false;
        return;
      }
      onInput({ type: 'click', id, shift: e.shiftKey });
    },
    onPointerEnter: () => onInput({ type: 'hover', id }),
    onPointerLeave: () => onInput({ type: 'hover', id: null }),
    ...(edit === undefined
      ? {}
      : {
          onPointerDown: (e: ReactPointerEvent) => {
            if (e.button !== 0 || e.shiftKey) return;
            swallow.current = false;
            edit.beginMove(id, toX(e));
            // Audit 2026-11-27 A19: a finger held on a box opens its Swap / Duplicate / Delete menu, as a
            // right-click does (iPad Safari sends no contextmenu for a finger hold).
            stopHold.current?.();
            stopHold.current = null;
            if (e.pointerType === 'touch' && onMenu !== undefined) {
              stopHold.current = startLongPress(
                e,
                (x, y) => {
                  stopHold.current = null;
                  edit.cancel();
                  swallow.current = true;
                  onMenu(id, x, y);
                },
                { ms: LONG_PRESS_MS, slop: CONTEXT_MENU_PX },
              );
            }
          },
          onDoubleClick: (e: ReactMouseEvent) => {
            e.stopPropagation();
            edit.openWidth(id);
          },
          onContextMenu: (e: ReactMouseEvent) => {
            e.preventDefault();
            e.stopPropagation();
            onMenu?.(id, e.clientX, e.clientY);
          },
        }),
  });
  // The side-edge handles: a thin strip inside each side of the box, so two boxes side by side keep their own.
  const onEdgeDown = (e: ReactPointerEvent<SVGRectElement>) => {
    const id = e.currentTarget.dataset.edgeOf;
    const edge = e.currentTarget.dataset.edge;
    if (
      edit === undefined ||
      e.button !== 0 ||
      id === undefined ||
      (edge !== 'left' && edge !== 'right')
    )
      return;
    e.stopPropagation();
    swallow.current = false;
    capture(e.pointerId);
    edit.beginResize(id, edge, toX(e));
  };
  const edges = (s: CabinetSlot, y: number, h: number): ReactNode => {
    if (edit === undefined) return null;
    const w = Math.min(EDGE, s.width / 4);
    return (['left', 'right'] as const).map((edge) => (
      <rect
        key={edge}
        x={edge === 'left' ? s.x : s.x + s.width - w}
        y={y}
        width={w}
        height={h}
        className={styles.edge}
        data-edge={edge}
        data-edge-of={s.id}
        onPointerDown={onEdgeDown}
      >
        <title>{t('office.cabinets.resize_edge')}</title>
      </rect>
    ));
  };

  const planBox = (s: CabinetSlot): ReactNode => {
    const y = planTop;
    const d = s.depth;
    const dashed = s.kind === 'filler' || s.row === 'upper';
    return (
      <g
        key={`plan-${s.id}`}
        data-cabinet-id={s.id}
        data-view="plan"
        data-row={s.row}
        {...state(s.id)}
        {...handlers(s.id)}
        className={s.row === 'upper' ? `${styles.box} ${styles.upperPlan}` : styles.box}
      >
        <rect
          x={s.x}
          y={y}
          width={s.width}
          height={d}
          className={dashed ? `${styles.outline} ${styles.dashed}` : styles.outline}
        />
        {s.row === 'base' && s.kind !== 'filler' && s.width >= 6 ? (
          <text x={s.x + s.width / 2} y={y + d / 2} className={styles.code}>
            {s.code}
          </text>
        ) : null}
      </g>
    );
  };

  const elevBox = (s: CabinetSlot): ReactNode => (
    <g
      key={`elev-${s.id}`}
      data-cabinet-id={s.id}
      data-view="elevation"
      data-row={s.row}
      {...state(s.id)}
      {...handlers(s.id)}
      className={styles.box}
    >
      <rect
        x={s.x}
        y={yAt(s.top)}
        width={s.width}
        height={s.top - s.bottom}
        className={s.kind === 'filler' ? `${styles.outline} ${styles.dashed}` : styles.outline}
      />
      {s.faces.map((f, i) => {
        const inset = Math.min(0.75, f.width / 8, f.height / 8);
        return (
          <rect
            key={i}
            x={f.x + inset}
            y={yAt(f.y + f.height) + inset}
            width={Math.max(f.width - 2 * inset, 0)}
            height={Math.max(f.height - 2 * inset, 0)}
            className={styles.face}
            data-face={f.kind}
          />
        );
      })}
      {edges(s, yAt(s.top), s.top - s.bottom)}
    </g>
  );

  return (
    <svg
      className={styles.drawing}
      viewBox={`${x0} 0 ${width} ${height}`}
      preserveAspectRatio="xMidYMin meet"
      data-testid="cabinet-run-drawing"
      data-dragging={edit?.isDragging === true ? 'true' : undefined}
      ref={svgRef}
      onClick={(e) => {
        if (swallow.current) {
          swallow.current = false;
          return;
        }
        onInput({ type: 'click', id: null, shift: e.shiftKey });
      }}
      onPointerMove={(e) => {
        if (tileDrag !== null) {
          setTileDrag(tileAt(e));
          return;
        }
        if (edit?.isDragging !== true) return;
        if (edit.move(toX(e))) capture(e.pointerId);
      }}
      onPointerUp={(e) => {
        if (tileDrag !== null) {
          const p = tileAt(e);
          setTileDrag(null);
          swallow.current = true;
          if (wall !== null) tile?.edit({ startFromLeft: p.x - wall.from, startHeight: p.h });
          return;
        }
        if (edit?.isDragging !== true) return;
        swallow.current = edit.end(toX(e));
      }}
      onPointerCancel={() => {
        setTileDrag(null);
        edit?.cancel();
      }}
      onDragOver={(e) => {
        if (onLibraryDrop === undefined || !isCabinetDragOver(e.dataTransfer.types)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }}
      onDrop={(e) => {
        if (onLibraryDrop === undefined) return;
        const d = readCabinetDrag(e.dataTransfer);
        if (d === null) return;
        e.preventDefault();
        onLibraryDrop(d, toX(e));
      }}
    >
      <text x={leftEnd} y={planTop - 4} className={styles.sectionLabel}>
        {t('office.cabinets.plan')}
      </text>
      <g data-testid="cabinet-plan-strip">
        {wall !== null ? (
          <rect
            x={wall.from}
            y={planTop - 2}
            width={wall.to - wall.from}
            height={2}
            className={styles.wall}
            data-testid="cabinet-plan-wall"
          />
        ) : null}
        {base.map(planBox)}
        {upper.map(planBox)}
      </g>

      <text x={leftEnd} y={elevTop - 4} className={styles.sectionLabel}>
        {t('office.cabinets.elevation', { letter: view.letter })}
      </text>
      <g data-testid="cabinet-elevation">
        {layout.tile !== null ? (
          <g data-testid="cabinet-tile" data-tile-id={layout.tile.id}>
            {layout.tile.pieces.map((p, i) =>
              p.holes === undefined ? (
                <polygon
                  key={i}
                  points={p.points.map((q) => `${q.x},${yAt(q.y)}`).join(' ')}
                  className={p.cut ? styles.tileCut : styles.tilePiece}
                  data-tile-cut={p.cut ? 'true' : 'false'}
                  data-x0={Math.min(...p.points.map((q) => q.x))}
                  data-y0={Math.min(...p.points.map((q) => q.y))}
                />
              ) : (
                <HoledTilePiece
                  key={i}
                  piece={p}
                  openings={layout.tile!.openings}
                  yAt={yAt}
                />
              ),
            )}
          </g>
        ) : null}
        {windows.map((w) => (
          <g key={w.id} data-window-id={w.id}>
            <rect
              x={w.x}
              y={yAt(w.top)}
              width={w.width}
              height={w.top - w.bottom}
              className={styles.window}
            />
            <line
              x1={w.x + w.width / 2}
              x2={w.x + w.width / 2}
              y1={yAt(w.top)}
              y2={yAt(w.bottom)}
              className={styles.window}
            />
          </g>
        ))}
        {/* EZD-3012b: one toe kick per stretch of butted base members, none across a gap. */}
        {layout.toeKicks.map((k, i) => (
          <rect
            key={`toe-${i}`}
            x={k.x}
            y={yAt(k.height)}
            width={k.width}
            height={k.height}
            className={styles.toeKick}
            data-testid="cabinet-toe-kick"
          />
        ))}
        {layout.countertops.map((c, i) => (
          <rect
            key={i}
            x={c.x - 0.75}
            y={yAt(c.top)}
            width={c.width + 1.5}
            height={c.top - c.bottom}
            className={styles.countertop}
            data-testid="cabinet-countertop"
          />
        ))}
        {base.map(elevBox)}
        {upper.map(elevBox)}
        <line x1={leftEnd - 2} x2={farRight + 4} y1={floorY} y2={floorY} className={styles.floor} />
        {layout.tile !== null ? (
          <circle
            cx={tileDrag?.x ?? layout.tile.start.x}
            cy={yAt(tileDrag?.h ?? layout.tile.start.y)}
            r={2}
            className={styles.tileStart}
            data-testid="cabinet-tile-start"
            data-draggable={tile !== undefined ? 'true' : undefined}
            onClick={(e) => e.stopPropagation()}
            onPointerDown={
              tile === undefined
                ? undefined
                : (e) => {
                    if (e.button !== 0) return;
                    e.stopPropagation();
                    capture(e.pointerId);
                    setTileDrag(tileAt(e));
                  }
            }
          >
            <title>{t('office.cabinets.tile.start_drag')}</title>
          </circle>
        ) : null}
      </g>

      <g data-testid="cabinet-chain">
        {layout.chain.map((c, i) => (
          <g key={c.id} data-chain-id={c.id} data-width={c.width}>
            {i === 0 ? (
              <line
                x1={c.x}
                x2={c.x}
                y1={chainY - TICK}
                y2={chainY + TICK}
                className={styles.dim}
              />
            ) : null}
            <line x1={c.x} x2={c.x + c.width} y1={chainY} y2={chainY} className={styles.dim} />
            <line
              x1={c.x + c.width}
              x2={c.x + c.width}
              y1={chainY - TICK}
              y2={chainY + TICK}
              className={styles.dim}
            />
            <text
              x={c.x + c.width / 2}
              y={chainY + 5}
              className={
                edit === undefined ? styles.dimText : `${styles.dimText} ${styles.typable}`
              }
              data-testid="cabinet-chain-text"
              onClick={
                edit === undefined
                  ? undefined
                  : (e) => {
                      e.stopPropagation();
                      edit.openWidth(c.id);
                    }
              }
            >
              {inchText(c.width)}
            </text>
          </g>
        ))}
      </g>

      <g data-testid="cabinet-heights">
        {heights.map((h) => (
          <g key={h.kind} data-height={h.kind} data-size={h.to - h.from}>
            <line x1={dimX} x2={dimX} y1={yAt(h.to)} y2={yAt(h.from)} className={styles.dim} />
            <line
              x1={dimX - TICK}
              x2={dimX + TICK}
              y1={yAt(h.to)}
              y2={yAt(h.to)}
              className={styles.dim}
            />
            <line
              x1={dimX - TICK}
              x2={dimX + TICK}
              y1={yAt(h.from)}
              y2={yAt(h.from)}
              className={styles.dim}
            />
            <text
              x={dimX + 3}
              y={yAt((h.from + h.to) / 2) + 1}
              className={
                edit === undefined || h.kind === 'gap'
                  ? styles.heightText
                  : `${styles.heightText} ${styles.typable}`
              }
              onClick={
                edit === undefined || h.kind === 'gap'
                  ? undefined
                  : (e) => {
                      e.stopPropagation();
                      if (h.kind !== 'gap') edit.openHeight(h.kind);
                    }
              }
            >
              {inchText(h.to - h.from)}
            </text>
          </g>
        ))}
      </g>
      {section !== undefined ? (
        <ElevationSectionLayer
          section={section}
          left={x0}
          width={width}
          top={elevTop}
          floorY={floorY}
          yAt={yAt}
          toPoint={toPoint}
        />
      ) : null}
    </svg>
  );
}
