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
// EZD-234 Build (S03 Fixtures, Validation; 09e:7; Q-0704 05-screens; AC-EZD-234-1, -2, -5): the Fixtures tool (F)
// places the panel's choice at each click; fixtures and utility points move with Move and Select drags; after a move,
// the moved appliances' linked utility points that stayed are listed in `ui.utilities` until the next edit or Close.
// Placing and the list run in `fixturesModule`, loaded when the tool is turned on or a fixture first moves; a click
// before it is there places nothing.
// EZD-223 (S03 Sketch; S15d iPad input mode; Q-0392; AC-EZD-223-1 to -4): the Sketch tool (S) draws freehand strokes
// that clean up on lift (`reduceSketch`); the strokes are kept on this page's markup layer and sent in every frame.
// Under Pencil only (`ipadDrawing`) a touch never draws. No snapping: a sketch is freehand.
// EZD-231 (04 Tool rail Measure; S06 Measure "Allowed in view only"; Q-0697; AC-EZD-231-1 to -3): the Measure tool
// (Shift+L) measures between two snapped points (`reduceMeasure`) and never changes the model. It is the one tool a
// viewer without Edit model can turn on: `enabled` still means "can edit", and only the receiver, the pointer,
// `selectTool('measure' | null)` and the Shift+L and Esc keys let Measure through.
// EZD-404 (S04 Entry points "Cabinets (C) tool"; S04 Permissions "View projects: view runs, plan strip, elevation"):
// the Cabinets tool opens the cabinet run screen over the plan and takes no plan input. Like Measure it turns on
// without Edit model and stays on through a pause; C turns it on, Esc turns it off.
// EZD-6001 (vault/plans/EZD-6001.md D-Wire, D-Draw-switch): new objects go on the chosen floor; a switch ends what is half
// drawn as Escape does and keeps the tool.
// EZD-505 (S05 "Beams in a set move as a set"): the level's beam sets move with Move and Select drags.
// EZD-216 (S03 rail Dimension (L), Text (T); Q-0682; Q-0683 (a); AC-EZD-216-1, -2, -3, -5): the Dimension tool places
// linear and angular dimensions (`reduceDimension`), the Text tool opens the in-place text box (`reduceText`), and a
// double-click on a dimension or note opens the box on it (`openTextEdit`). The box's text is committed here; while a
// dimension's line is being placed, a typed character opens the box for its override. Dimensions and notes move with
// Move and Select drags.
// EZD-232 (S03 rail Revision cloud; 04 Tool rail "Revision cloud | Q"; Q-0200): the Revision cloud tool draws a
// rectangular cloud with its delta tag (`reduceCloud`), stored as a manual `revision_cloud`.
// EZD-743 (AC-EZD-743-1, -2; vault/build/assumptions/EZD-743.md): Duct run in the Fixtures panel's Mechanical
// section turns on the Duct run tool (`reduceDuct`), drawn like the wall tool and stored as a `duct_run`.
// Equipment, registers and duct runs move with Move and Select drags; a run's end follows its moved register.
import {
  DEFAULT_SNAP_SETTINGS,
  DOOR_TARGET_PX,
  PRESS_MOVE_PX,
  SNAP_CAPTURE_PX,
  createWallSnapIndex,
  doorTargetAt,
  flipHand,
  flipSwing,
  formatChipDistance,
  openingOffsets,
  snap,
  selectionChips,
  swingSideOf,
  wallChips,
  deviceChips,
  wallLength,
  type ChipSide,
  type DoorSwing,
  type ModelObject,
  type OpeningData,
  type OpeningObject,
  type OpeningOffsets,
  type PickShape,
  type Point,
  type SnapResult,
  type SnapSettings,
  type WallObject,
  type WallSnapIndex,
  type UtilityToMove,
  type SketchShape,
  type ObjectStatus,
  angularMeasure,
  dimensionLine,
  formatAngle,
  formatDimensionLength,
  linearMeasure,
  wallFaceLine,
  type DimensionData,
  type DimensionObject,
  type TextObject,
} from '@ezdraft/geometry';
import { objectShownBy, shownBy, type PhaseSource } from '../../lib/plan/phase-view';
import type { IpadDrawing } from '../../lib/profile/profile';
import type { MessageKey } from '../../server/messages/catalog';
import type { ModelStore } from '../model/model-store';
import type { Objects } from '../model/patches';
import { chosenFloor, type FloorChoice } from '../floors/floors';
import { openFloorId } from '../plan/batches';
import type { PlanCanvasHandle } from '../plan/controller';
import type { PlanPointerEvent, PlanPointerReceiver } from '../plan/input';
import type { HoverMode } from '../plan/hover';
import type { SelectionController } from '../selection/selection-controller';
import { isTypingTarget, type TypedValues } from '../typed-entry/typed-entry';
import {
  MOVE_DRAG_PX,
  clickOutcome,
  dragOutcome,
  dragTo,
  gapBoxes,
  gapLastWallId,
  initialMoveToolState,
  moveEditChanges,
  previewShapes,
  reduceMoveTool,
  startMoveDrag,
  initialOpeningToolState,
  initialRoomRectState,
  initialWallChainState,
  keepGap,
  newObjectId,
  openingChange,
  openingsOn,
  pickWall,
  reduceOpeningTool,
  reducePick,
  reduceRoomRect,
  reduceWallChain,
  snapMarker,
  toModelObjects,
  wallEditChanges,
  wallSnapContext,
  type DrawingToolId,
  type GapBox,
  type MoveDrag,
  type MoveInput,
  type MoveOutcome,
  type MoveToolState,
  type OpeningInput,
  type OpeningStep,
  type OpeningToolState,
  type PickState,
  type RoomRectState,
  type SnapMarker,
  type ToolContext,
  type ToolInput,
  type WallChainState,
  chipEntryOutcome,
  entryValue,
  fixedPoint,
  handleAt,
  hingeHandle,
  resizeByPoint,
  resizeBySize,
  resizeHandles,
  roomLabelBoxes,
  sizeChipNormal,
  type ResizeHandle,
  type ResizeOutcome,
  type SelectionEntry,
  type LabelBox,
  type SelectionFrame,
  looseOn,
  blockingsOn,
  beamsOn,
  type FixtureChoice,
  type LooseObject,
} from './index';
import { devicesOn } from './device-move';
import { fixturesModule } from './fixtures-module';
import { VIEW_TOOL_IDS } from './tool-defs';
import {
  DEFAULT_BINDINGS,
  commandForKey,
  type ShortcutBindings,
} from '../../lib/defaults/shortcut-keys';
import { sketchModule } from './sketch-module';
import { initialSketchState, reduceSketch, type SketchState } from './sketch-tool';
import {
  initialMeasureState,
  measureText,
  reduceMeasure,
  type MeasureInput,
  type MeasureState,
} from './measure-tool';
import {
  initialDimensionState,
  pendingDimension,
  reduceDimension,
  type DimensionContext,
  type DimensionInput,
  type DimensionMode,
  type DimensionToolState,
} from './dimension-tool';
import {
  initialTextState,
  newNoteData,
  noteText,
  overrideText,
  reduceText,
  withNoteText,
  withOverride,
  type NoteBox,
  type TextInput,
  type TextToolState,
} from './text-tool';
import {
  annotationsOn,
  dimensionChange,
  ductRunChange,
  mechanicalOn,
  revisionCloudChange,
  textChange,
} from './model-changes';
import {
  initialDuctState,
  reduceDuct,
  type DuctHvac,
  type DuctSpec,
  type DuctToolState,
} from './duct-tool';
import {
  initialCloudState,
  reduceCloud,
  type CloudInput,
  type CloudToolState,
} from './revision-cloud-tool';
import { idKey, sameIds } from '../shared/ids';
import { createListeners } from '../shared/value-store';

export type DrawingFrame = {
  rect: boolean;
  from: Point | null;
  to: Point | null;
  marker: SnapMarker | null;
  anchor: Point | null;
  referenceDirection: Point | null;
  wallDirection: Point | null;
  opening: OpeningFrame | null;
  preview?: readonly PickShape[];
  selection?: SelectionFrame | null;
  sketch?: SketchFrame;
  // EZD-231: the distance between `from` and `to` while measuring.
  measure?: string;
};

// EZD-223: the page's sketch strokes and the stroke being drawn, in model inches.
export type SketchFrame = {
  shapes: readonly SketchShape[];
  live: readonly Point[] | null;
};

export type OpeningFrame = {
  data: OpeningData;
  host: WallObject;
  offsets: OpeningOffsets | null;
  owned: boolean;
  chipSide: DoorSwing;
  dot: boolean;
  chips: boolean;
};

export type SelectionLink = Pick<SelectionController, 'getUi' | 'select' | 'subscribe'> &
  Partial<Pick<SelectionController, 'pickAt' | 'onDoubleClick'>>;

export type DrawingUi = {
  readonly enabled: boolean;
  readonly tool: DrawingToolId | null;
  readonly pick: PickState;
  readonly boxes: readonly GapBox[];
  readonly gapMessage: { readonly wallIds: readonly string[]; readonly key: MessageKey } | null;
  readonly lastLength: number | null;
  readonly doorTarget: 'arc' | 'dot' | null;
  readonly openingWidth: number | null;
  readonly entry: SelectionEntry | null;
  readonly fixtureChoice: FixtureChoice | null;
  readonly utilities: readonly UtilitiesMoved[] | null;
  // EZD-216: the Dimension tool's Linear / Angular switch while it is on, and the in-place text box when open.
  readonly dimensionMode?: DimensionMode | null;
  readonly textBox?: TextBoxUi | null;
};

// EZD-216 (Q-0683 (a); Q-0687 (b)): the in-place box, at a model point. A note's box takes several lines; a
// dimension's override one. `seq` changes on each open, so the box mounts fresh.
export type TextBoxUi = {
  readonly at: Point;
  readonly initial: string;
  readonly multiline: boolean;
  readonly seq: number;
};

export type UtilitiesMoved = {
  readonly fixtureId: string;
  readonly utilities: readonly UtilityToMove[];
};

export type ToolKeyEvent = {
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  defaultPrevented: boolean;
  target: unknown;
};

export type DrawingHandle = Pick<
  PlanCanvasHandle,
  | 'getCursor'
  | 'getPixelsPerInch'
  | 'modelToScreen'
  | 'onCameraChange'
  | 'setPointerReceiver'
  | 'setHoverMode'
  | 'getHoveredWallId'
  | 'wallAt'
>;

export type DrawingDeps = {
  handle: DrawingHandle;
  store: ModelStore;
  viewer: { appUserId: string; canEdit: boolean };
  onMessage: (key: MessageKey) => void;
  newId?: () => string;
  now?: () => string;
  snapSettings?: () => Readonly<SnapSettings>;
  // EZD-223: the user's iPad drawing setting (null in the database reads as finger), and a millisecond clock.
  ipadDrawing?: () => IpadDrawing;
  clock?: () => number;
  // EZD-214: the phase view; hidden walls are not snapped to (Q-0671 (a)) and new objects take its status (AC-1).
  phase?: PhaseSource;
  // EZD-6001 D-Wire: the floor the user chose; without it new objects go on the lowest floor.
  floors?: FloorChoice;
  // EZD-222 (S15d Keyboard shortcuts): the company key map in force, read on every key; the default map without it.
  keys?: () => ShortcutBindings;
};

export type DrawingController = {
  getUi(): DrawingUi;
  subscribe(listener: () => void): () => void;
  getFrame(): DrawingFrame | null;
  onFrame(listener: (frame: DrawingFrame | null) => void): () => void;
  selectTool(id: DrawingToolId | null): void;
  typed(values: TypedValues): void;
  keyDown(e: ToolKeyEvent): boolean;
  startPick(wallIds: readonly string[]): void;
  keep(wallIds: readonly string[]): void;
  showGap(wallIds: readonly string[]): void;
  spaceTap(): boolean;
  attachSelection(link: SelectionLink | null): void;
  claimSelectPointer(event: PlanPointerEvent): boolean;
  startDrag(ids: readonly string[], press: Point): void;
  dragPointer(event: PlanPointerEvent): void;
  startChipEntry(side: ChipSide): void;
  cancelEntry(): void;
  setFixtureChoice(choice: FixtureChoice): void;
  dismissUtilities(): void;
  // EZD-216: the Linear / Angular switch; the box on a dimension or note (false when there is none to edit); the
  // box's commit (false when the text is refused and the box stays open) and cancel.
  setDimensionMode(mode: DimensionMode): void;
  openTextEdit(id: string, initial?: string): boolean;
  commitText(value: string): boolean;
  cancelText(): void;
  // EZD-225 (S03:143; S06:78): the lock went to someone else. What is half drawn or dragged ends as Escape ends
  // it, nothing is committed, the tool becomes Select and every edit stays off for this controller's life.
  pause(): void;
  dispose(): void;
};

// EZD-423: the rail mode lives in rail-mode.ts so the editor entry reads it without this engine.
export { railMode } from './rail-mode';

type ToolState =
  | { id: 'wall'; state: WallChainState }
  | { id: 'room-rect'; state: RoomRectState }
  | { id: 'door' | 'window'; state: OpeningToolState }
  | { id: 'move'; state: MoveToolState }
  | { id: 'fixtures'; state: null }
  | { id: 'sketch'; state: SketchState }
  | { id: 'dimension'; state: DimensionToolState }
  | { id: 'text'; state: TextToolState }
  | { id: 'revision-cloud'; state: CloudToolState }
  | { id: 'duct'; state: DuctToolState }
  | { id: 'measure'; state: MeasureState }
  | { id: 'cabinets'; state: null }
  | { id: 'countertops'; state: null }
  | { id: 'electrical'; state: null };

type OpeningTool = Extract<ToolState, { id: 'door' | 'window' }>;

const isOpeningTool = (t: ToolState | null): t is OpeningTool =>
  t !== null && (t.id === 'door' || t.id === 'window');

type SnapContext = { anchor: Point | null; referenceDirection: Point | null };

// EZD-216: what the open text box commits to: a new note, a stored note or dimension, or the dimension being placed.
type TextTarget =
  | { kind: 'note'; box: NoteBox }
  | { kind: 'edit'; id: string }
  | { kind: 'pending'; data: DimensionData };

const NO_CONTEXT: SnapContext = { anchor: null, referenceDirection: null };

const sameBoxes = (a: readonly GapBox[], b: readonly GapBox[]) =>
  a.length === b.length && JSON.stringify(a) === JSON.stringify(b);

const wallsIn = (models: readonly ModelObject[]): WallObject[] =>
  models.filter((o): o is WallObject => o.type === 'wall');

const otherSide = (side: DoorSwing | null): DoorSwing => (side === 'left' ? 'right' : 'left');

export function createDrawingController(deps: DrawingDeps): DrawingController {
  const { handle, store, viewer } = deps;
  const newId = deps.newId ?? newObjectId;
  const now = deps.now ?? (() => new Date().toISOString());
  const snapSettings = deps.snapSettings ?? (() => DEFAULT_SNAP_SETTINGS);
  const ipadDrawing = deps.ipadDrawing ?? (() => 'finger' as const);
  const clock = deps.clock ?? (() => performance.now());
  const keys = deps.keys ?? (() => DEFAULT_BINDINGS);

  const floorOf = (o: Objects) => openFloorId(o, chosenFloor(deps.floors));
  let objects: Objects = store.getState().objects;
  let level: string | null = floorOf(objects);
  let models: ModelObject[] = level === null ? [] : toModelObjects(objects, level);
  const phase = deps.phase ?? null;
  const newStatus = (): ObjectStatus => phase?.newObjectStatus() ?? 'existing';
  const snapWalls = (ms: readonly ModelObject[]) =>
    wallsIn(ms).filter((w) => shownBy(phase, w.data.status));
  let index: WallSnapIndex = createWallSnapIndex(snapWalls(models));
  let walls: WallObject[] = wallsIn(models);
  let openings: OpeningObject[] = level === null ? [] : openingsOn(objects, level);
  let loose: LooseObject[] = level === null ? [] : looseOn(objects, level);
  // EZD-227: the level's grab-bar blocking, which moves and is placed against the walls.
  let blockings: ModelObject[] = level === null ? [] : blockingsOn(objects, level);
  let beams: ModelObject[] = level === null ? [] : beamsOn(objects, level);
  // EZD-602: the electrical devices, which a drag in electrical mode moves.
  let devices: ModelObject[] = level === null ? [] : devicesOn(objects, level);
  // EZD-216: the level's dimensions and notes, which move with Move and Select drags.
  let annotations: (DimensionObject | TextObject)[] =
    level === null ? [] : annotationsOn(objects, level);
  // EZD-743: the level's equipment, registers and duct runs, which move with Move and Select drags.
  let mechanical: ModelObject[] = level === null ? [] : mechanicalOn(objects, level);
  // EZD-743: the duct run the panel last chose.
  let ductSpec: DuctSpec | null = null;
  let textTarget: TextTarget | null = null;
  let textSeq = 0;
  // EZD-225: `let`, so `pause` can turn editing off when the lock is lost.
  let enabled = viewer.canEdit && level !== null;

  let tool: ToolState | null = null;
  let touchPoint: Point | null = null;
  let lastSnap: SnapResult | null = null;
  let lastContext: SnapContext = NO_CONTEXT;
  let hoverMode: HoverMode = 'select';
  let receiverSet = false;
  let disposed = false;
  let drawingIds: readonly string[] = [];
  let lastPoint: Point | null = null;
  let link: SelectionLink | null = null;
  let unsubscribeLink: (() => void) | null = null;
  // EZD-212c D11: a press under Select on the door's arc or dot, or on a resize handle.
  let claim: {
    screen: Point;
    target: 'arc' | 'dot' | null;
    handle: ResizeHandle | null;
    moved: boolean;
    done: boolean;
    outcome: ResizeOutcome | null;
  } | null = null;
  // EZD-212b D7: the Move press (region px, drag past MOVE_DRAG_PX), the live drag and the cached move models.
  let movePress: { screen: Point; dragged: boolean } | null = null;
  let drag: MoveDrag | null = null;
  let moveCache: ModelObject[] | null = null;
  // EZD-1984: the shown room labels of the open floor, kept while the objects, floor and phase view are the same.
  let labelCache: {
    objects: Objects;
    level: string;
    version: number;
    boxes: readonly LabelBox[];
  } | null = null;
  // EZD-234: a list computed after a later move, placement or Close is dropped.
  let utilitiesSeq = 0;
  // EZD-223: the sketch strokes drawn on this page.
  let sketches: SketchShape[] = [];

  const uiListeners = createListeners();
  const frameListeners = createListeners<[DrawingFrame | null]>();

  const computeBoxes = (): GapBox[] =>
    level === null
      ? []
      : gapBoxes(objects, level, {
          canEdit: enabled,
          drawingWallIds: drawingIds,
        });

  let ui: DrawingUi = {
    enabled,
    tool: null,
    pick: null,
    boxes: computeBoxes(),
    gapMessage: null,
    lastLength: null,
    doorTarget: null,
    openingWidth: null,
    entry: null,
    fixtureChoice: null,
    utilities: null,
    dimensionMode: null,
    textBox: null,
  };

  const setUi = (patch: Partial<DrawingUi>) => {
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
      !sameBoxes(next.boxes, ui.boxes);
    if (!changed) return;
    if (sameBoxes(next.boxes, ui.boxes)) next = { ...next, boxes: ui.boxes };
    ui = next;
    syncReceiver();
    syncHover();
    uiListeners.notify();
  };

  const receiver: PlanPointerReceiver = (event) => onPointer(event);

  function syncReceiver(): void {
    if (disposed) return;
    // EZD-601: electrical mode leaves the plan's presses to selection (S06 "Canvas click on device: Selects device").
    const want = enabled
      ? (ui.tool !== null && ui.tool !== 'electrical') || ui.pick !== null
      : ui.tool === 'measure';
    if (want === receiverSet) return;
    receiverSet = want;
    handle.setPointerReceiver(want ? receiver : null);
  }

  function syncHover(): void {
    const mode: HoverMode =
      ui.tool === 'move' || ui.tool === 'electrical'
        ? 'select'
        : ui.tool !== null
          ? 'off'
          : ui.pick !== null
            ? 'wall'
            : 'select';
    if (mode === hoverMode) return;
    hoverMode = mode;
    handle.setHoverMode(mode);
  }

  const currentDrawingIds = (): readonly string[] =>
    tool !== null && tool.id === 'wall' ? tool.state.walls.map((w) => w.id) : [];

  function refreshDrawingIds(): void {
    const ids = currentDrawingIds();
    if (sameIds(ids, drawingIds)) return;
    drawingIds = ids;
    setUi({ boxes: computeBoxes() });
  }

  // EZD-214: a View or eye change rebuilds the snap index from the shown walls.
  const unsubscribePhase =
    phase === null
      ? () => {}
      : phase.subscribe(() => {
          if (disposed) return;
          index = createWallSnapIndex(snapWalls(models));
        });

  // EZD-6001 D-Wire: a switch to another floor reads that floor's objects and snaps to its walls.
  const unsubscribeFloors =
    deps.floors === undefined
      ? () => {}
      : deps.floors.subscribe(() => {
          if (disposed) return;
          const next = floorOf(objects);
          if (next === level) return;
          endForFloorSwitch();
          level = next;
          models = level === null ? [] : toModelObjects(objects, level);
          walls = wallsIn(models);
          openings = level === null ? [] : openingsOn(objects, level);
          loose = level === null ? [] : looseOn(objects, level);
          blockings = level === null ? [] : blockingsOn(objects, level);
          beams = level === null ? [] : beamsOn(objects, level);
          devices = level === null ? [] : devicesOn(objects, level);
          annotations = level === null ? [] : annotationsOn(objects, level);
          mechanical = level === null ? [] : mechanicalOn(objects, level);
          moveCache = null;
          index = createWallSnapIndex(snapWalls(models));
          drawingIds = currentDrawingIds();
          setUi({ boxes: computeBoxes() });
          emitFrame();
        });

  const unsubscribeStore = store.subscribe((state) => {
    if (disposed || state.objects === objects) return;
    const prevLevel = level;
    objects = state.objects;
    level = floorOf(objects);
    models = level === null ? [] : toModelObjects(objects, level);
    walls = wallsIn(models);
    openings = level === null ? [] : openingsOn(objects, level);
    loose = level === null ? [] : looseOn(objects, level);
    blockings = level === null ? [] : blockingsOn(objects, level);
    beams = level === null ? [] : beamsOn(objects, level);
    devices = level === null ? [] : devicesOn(objects, level);
    annotations = level === null ? [] : annotationsOn(objects, level);
    mechanical = level === null ? [] : mechanicalOn(objects, level);
    moveCache = null;
    if (level !== prevLevel || level === null) {
      index = createWallSnapIndex(snapWalls(models));
    } else {
      for (const id of state.lastChangedIds) {
        const value = objects.get(id);
        const one = value === undefined ? [] : toModelObjects(new Map([[id, value]]), level);
        const first = one[0];
        if (first !== undefined && first.type === 'wall' && shownBy(phase, first.data.status))
          index.upsertWall(first);
        else index.removeWall(id);
      }
    }
    drawingIds = currentDrawingIds();
    setUi({ boxes: computeBoxes() });
    if (
      isOpeningTool(tool) ||
      (tool === null && link !== null) ||
      tool?.id === 'move' ||
      drag !== null
    )
      emitFrame();
  });

  // EZD-1984 (audit F19): the room labels a wall chip keeps clear of.
  function labelBoxes(): readonly LabelBox[] {
    if (level === null) return [];
    const version = phase?.version() ?? 0;
    const c = labelCache;
    if (c !== null && c.objects === objects && c.level === level && c.version === version)
      return c.boxes;
    const boxes = roomLabelBoxes(objects, level, (type, status) =>
      objectShownBy(phase, type, status),
    );
    labelCache = { objects, level, version, boxes };
    return boxes;
  }

  // D7 (a): the walls and openings a move reads.
  function moveModels(): ModelObject[] {
    if (moveCache === null)
      moveCache = [
        ...models,
        ...openings,
        ...blockings,
        ...loose,
        ...beams,
        ...devices,
        ...annotations,
        ...mechanical,
      ];
    return moveCache;
  }

  function snapContext(): SnapContext {
    if (
      tool === null ||
      tool.id === 'room-rect' ||
      tool.id === 'move' ||
      tool.id === 'fixtures' ||
      tool.id === 'sketch' ||
      tool.id === 'dimension' ||
      tool.id === 'text' ||
      tool.id === 'revision-cloud' ||
      tool.id === 'measure' ||
      tool.id === 'cabinets' ||
      tool.id === 'countertops' ||
      tool.id === 'electrical'
    )
      return NO_CONTEXT;
    if (isOpeningTool(tool)) return NO_CONTEXT;
    // EZD-743: a duct run snaps from its last corner, as a wall chain does.
    if (tool.id === 'duct') {
      const pts = tool.state.points;
      const last = pts[pts.length - 1] ?? null;
      const prev = pts[pts.length - 2] ?? null;
      return {
        anchor: last,
        referenceDirection:
          last === null || prev === null ? null : { x: last.x - prev.x, y: last.y - prev.y },
      };
    }
    return wallSnapContext(tool.state);
  }

  const findOpening = (id: string): OpeningObject | null =>
    openings.find((o) => idKey(o.id) === idKey(id)) ?? null;

  const findWall = (id: string | null): WallObject | null =>
    id === null ? null : (walls.find((w) => idKey(w.id) === idKey(id)) ?? null);

  // The opening the tool owns, when it is still in the model.
  const ownedOpening = (t: OpeningTool): OpeningObject | null =>
    t.state.owned === null ? null : findOpening(t.state.owned.id);

  // The one selected door under Select (D:Select seam).
  function selectedDoor(): OpeningObject | null {
    if (link === null) return null;
    const ids = link.getUi().ids;
    if (ids.length !== 1) return null;
    const o = findOpening(ids[0]!);
    return o !== null && o.data.attributes.kind === 'door' ? o : null;
  }

  function chipSideOf(data: OpeningData, host: WallObject): DoorSwing {
    if (data.attributes.kind === 'door') return otherSide(data.attributes.swing);
    return lastPoint === null ? 'right' : otherSide(swingSideOf(host, lastPoint));
  }

  function openingFrame(t: OpeningTool): OpeningFrame | null {
    const owned = ownedOpening(t);
    const ownedHost = owned === null ? null : findWall(owned.data.geometry.hostWallId);
    if (owned !== null && ownedHost !== null) {
      return {
        data: owned.data,
        host: ownedHost,
        offsets: openingOffsets(owned, ownedHost, walls),
        owned: true,
        chipSide: chipSideOf(owned.data, ownedHost),
        dot: owned.data.attributes.kind === 'door',
        chips: true,
      };
    }
    const preview = t.state.preview;
    const previewHost = preview === null ? null : findWall(preview.geometry.hostWallId);
    if (preview !== null && previewHost !== null) {
      const wrapped: OpeningObject = { id: '', type: 'opening', data: preview };
      return {
        data: preview,
        host: previewHost,
        offsets: openingOffsets(wrapped, previewHost, walls),
        owned: false,
        chipSide: chipSideOf(preview, previewHost),
        dot: false,
        chips: true,
      };
    }
    return null;
  }

  const EMPTY_FRAME = {
    rect: false,
    from: null,
    to: null,
    marker: null,
    anchor: null,
    referenceDirection: null,
    wallDirection: null,
  } as const;

  // D7 (i): the Move tool or Select drag frame.
  function moveFrame(base: Point | null, ids: readonly string[]): DrawingFrame {
    const marker = lastSnap === null ? null : snapMarker(lastSnap, lastContext);
    const wall = marker?.wallId ? index.getWall(marker.wallId) : undefined;
    const g = wall?.data.geometry;
    const to = lastSnap === null ? null : lastSnap.point;
    let outcome: MoveOutcome | null = null;
    if (base !== null && to !== null && level !== null) {
      outcome =
        drag !== null
          ? dragOutcome(drag, { objects: moveModels(), at: to })
          : clickOutcome(moveModels(), ids, { x: to.x - base.x, y: to.y - base.y });
    }
    const result: DrawingFrame = {
      rect: false,
      from: base,
      to,
      marker,
      anchor: base,
      referenceDirection: null,
      wallDirection: g ? { x: g.end.x - g.start.x, y: g.end.y - g.start.y } : null,
      opening: null,
      preview:
        outcome !== null && outcome.ok && level !== null
          ? previewShapes(moveModels(), level, outcome.changed)
          : [],
    };
    // EZD-212c D10: one moved object shows its chips where the move puts it.
    if (ids.length !== 1) return result;
    const id = ids[0]!;
    const after = afterOf(outcome !== null && outcome.ok ? outcome.changed : []);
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
          labels: labelBoxes(),
        },
      };
    }
    if (o?.type === 'opening') {
      return { ...result, opening: selectedOpeningFrame(o, after, false), selection: null };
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
          labels: labelBoxes(),
        },
      };
    }
    return result;
  }

  // EZD-212c D10: the move models with an outcome's changed objects swapped in by id.
  function afterOf(changed: readonly ModelObject[]): ModelObject[] {
    const from = moveModels();
    if (changed.length === 0) return from;
    const byId = new Map(changed.map((o) => [idKey(o.id), o]));
    return from.map((o) => byId.get(idKey(o.id)) ?? o);
  }

  // EZD-212c D9, D10: P211b's opening frame of one selected opening, its host and offsets read from `from`.
  function selectedOpeningFrame(
    o: OpeningObject,
    from: readonly ModelObject[],
    dot: boolean,
  ): OpeningFrame | null {
    const fromWalls = wallsIn(from);
    const hostId = o.data.geometry.hostWallId;
    const host =
      hostId === null ? null : (fromWalls.find((w) => idKey(w.id) === idKey(hostId)) ?? null);
    if (host === null) return null;
    return {
      data: o.data,
      host,
      offsets: openingOffsets(o, host, fromWalls),
      owned: true,
      chipSide: chipSideOf(o.data, host),
      dot,
      chips: true,
    };
  }

  // EZD-212c D9: one selected wall or opening at rest.
  function restFrame(): DrawingFrame | null {
    if (link === null || level === null) return null;
    const ids = link.getUi().ids;
    if (ids.length !== 1) return null;
    const id = ids[0]!;
    const from = moveModels();
    const o = from.find(
      (x) => (x.type === 'wall' || x.type === 'opening') && idKey(x.id) === idKey(id),
    );
    if (o === undefined) return null;
    const selection: SelectionFrame = {
      handles: enabled ? resizeHandles(from, ids).map((h) => h.at) : [],
      active: null,
      wallChips: o.type === 'wall' ? wallChips(from, o.id) : [],
      size: null,
      labels: o.type === 'wall' ? labelBoxes() : [],
    };
    const opening =
      o.type === 'opening'
        ? selectedOpeningFrame(o, from, o.data.attributes.kind === 'door' && enabled)
        : null;
    return { ...EMPTY_FRAME, preview: [], opening, selection };
  }

  // EZD-212c D12: a handle drag.
  function handleFrame(outcome: ResizeOutcome | null, h: ResizeHandle): DrawingFrame {
    const marker = lastSnap === null ? null : snapMarker(lastSnap, lastContext);
    const wall = marker?.wallId ? index.getWall(marker.wallId) : undefined;
    const g = wall?.data.geometry;
    const changed = outcome !== null && outcome.ok ? outcome.changed : null;
    const after = afterOf(changed ?? []);
    let size: SelectionFrame['size'] = null;
    if (h.kind === 'opening' && changed !== null && outcome !== null) {
      const o = changed.find((x) => x.type === 'opening' && idKey(x.id) === idKey(h.id));
      const normal = sizeChipNormal(after, h.id);
      if (o !== undefined && o.type === 'opening' && normal !== null)
        size = { at: o.data.geometry.center, normal, text: formatChipDistance(outcome.size) };
    }
    const active = h.kind === 'wall' ? (h.end === 'start' ? 0 : 1) : h.jamb === 'lo' ? 0 : 1;
    return {
      rect: false,
      from: null,
      to: null,
      marker,
      anchor: fixedPoint(moveModels(), h),
      referenceDirection: null,
      wallDirection: g ? { x: g.end.x - g.start.x, y: g.end.y - g.start.y } : null,
      preview:
        changed !== null && level !== null ? previewShapes(moveModels(), level, changed) : [],
      opening: null,
      selection: {
        handles: resizeHandles(after, [h.id]).map((x) => x.at),
        active,
        wallChips: h.kind === 'wall' ? wallChips(after, h.id) : [],
        size,
        labels: h.kind === 'wall' ? labelBoxes() : [],
      },
    };
  }

  // EZD-223: every frame carries the sketch strokes once there are any.
  function buildFrame(): DrawingFrame | null {
    const base = toolFrame();
    const live = tool !== null && tool.id === 'sketch' ? (tool.state.stroke?.points ?? null) : null;
    if (sketches.length === 0 && live === null) return base;
    return { ...(base ?? { ...EMPTY_FRAME, opening: null }), sketch: { shapes: sketches, live } };
  }

  function toolFrame(): DrawingFrame | null {
    if (tool === null) {
      if (drag !== null) return moveFrame(drag.base, drag.ids);
      if (claim !== null && claim.handle !== null && claim.moved && !claim.done)
        return handleFrame(claim.outcome, claim.handle);
      return restFrame();
    }
    if (tool.id === 'move') return moveFrame(tool.state.base, tool.state.ids);
    if (isOpeningTool(tool)) return { ...EMPTY_FRAME, opening: openingFrame(tool) };
    if (
      tool.id === 'sketch' ||
      tool.id === 'text' ||
      tool.id === 'cabinets' ||
      tool.id === 'countertops' ||
      tool.id === 'electrical'
    )
      return null;
    if (tool.id === 'dimension') return dimensionFrame(tool.state);
    // EZD-232: the cloud's rectangle from its first corner to the pointer.
    if (tool.id === 'revision-cloud') {
      const c = tool.state.corner;
      return {
        ...EMPTY_FRAME,
        rect: c !== null,
        from: c?.at ?? null,
        to: tool.state.at,
        opening: null,
      };
    }
    if (tool.id === 'measure') {
      const { from, to } = tool.state;
      return {
        ...EMPTY_FRAME,
        from,
        to,
        marker: lastSnap === null ? null : snapMarker(lastSnap, NO_CONTEXT),
        opening: null,
        measure: from !== null && to !== null ? measureText(from, to) : undefined,
      };
    }
    if (tool.id === 'fixtures')
      return {
        ...EMPTY_FRAME,
        marker: lastSnap === null ? null : snapMarker(lastSnap, NO_CONTEXT),
        opening: null,
      };
    const marker = lastSnap === null ? null : snapMarker(lastSnap, lastContext);
    const wall = marker?.wallId ? index.getWall(marker.wallId) : undefined;
    const g = wall?.data.geometry;
    const from =
      tool.id === 'wall'
        ? wallSnapContext(tool.state).anchor
        : tool.id === 'duct'
          ? (tool.state.points[tool.state.points.length - 1] ?? null)
          : tool.state.corner;
    return {
      rect: tool.id === 'room-rect',
      from,
      to: lastSnap === null ? null : lastSnap.point,
      marker,
      anchor: lastContext.anchor,
      referenceDirection: lastContext.referenceDirection,
      wallDirection: g ? { x: g.end.x - g.start.x, y: g.end.y - g.start.y } : null,
      opening: null,
    };
  }

  // EZD-216: the dimension being drawn: its line and length, or the arc's corner to the pointer and the angle.
  function dimensionFrame(st: DimensionToolState): DrawingFrame {
    const marker = lastSnap === null ? null : snapMarker(lastSnap, NO_CONTEXT);
    const base = { ...EMPTY_FRAME, marker, opening: null };
    if (st.placing !== null) {
      const line = dimensionLine(st.placing.measure, st.placing.offset);
      return { ...base, ...line, measure: formatDimensionLength(st.placing.measure.length) };
    }
    if (st.from !== null && st.to !== null) {
      const m = linearMeasure(st.from, st.to);
      return {
        ...base,
        from: st.from,
        to: st.to,
        measure: m === null ? undefined : formatDimensionLength(m.length),
      };
    }
    if (st.walls.length === 2 && st.at !== null) {
      const a = findWall(st.walls[0]!);
      const b = findWall(st.walls[1]!);
      const m =
        a === null || b === null ? null : angularMeasure(a.data.geometry, b.data.geometry, st.at);
      if (m !== null)
        return { ...base, from: m.vertex, to: st.at, measure: formatAngle(m.degrees) };
    }
    return base;
  }

  let frame: DrawingFrame | null = null;

  function emitFrame(): void {
    frame = buildFrame();
    frameListeners.notify(frame);
  }

  function finishStep(step: {
    walls: WallObject[];
    message: MessageKey | null;
    exit: boolean;
  }): void {
    const before = drawingIds; // EZD-213c D-Finish
    if (step.walls.length > 0 && level !== null) {
      const last = step.walls[step.walls.length - 1]!;
      // EZD-294 Build step 15: new walls are numbered from the store's highs.
      store.applyEdit(
        wallEditChanges(
          store.getState().objects,
          level,
          step.walls,
          newId,
          store.getState().numberHighs,
          newStatus(),
        ),
      );
      setUi({ lastLength: wallLength(last.data.geometry) });
    }
    refreshDrawingIds();
    // EZD-213c D-Finish: a chain that ended and left a gap selects the gap's last wall.
    const lastDrawn = before[before.length - 1];
    if (lastDrawn !== undefined && !drawingIds.some((id) => idKey(id) === idKey(lastDrawn))) {
      const box = ui.boxes.find((b) => b.wallIds.some((id) => idKey(id) === idKey(lastDrawn)));
      const id = box === undefined ? null : gapLastWallId(box);
      if (id !== null) link?.select([id]);
    }
    if (step.message !== null) deps.onMessage(step.message);
    if (step.exit) selectTool(null);
  }

  function input(i: ToolInput): void {
    if (tool === null || level === null) return;
    const ctx: ToolContext = { level, newId, objects: models, status: newStatus() };
    if (tool.id === 'wall') {
      const step = reduceWallChain(tool.state, i, ctx);
      tool = { id: 'wall', state: step.state };
      finishStep(step);
    } else if (tool.id === 'room-rect') {
      const step = reduceRoomRect(tool.state, i, ctx);
      tool = { id: 'room-rect', state: step.state };
      finishStep(step);
    } else if (tool.id === 'duct') {
      // EZD-743: a placed run is one edit.
      const hvacs: DuctHvac[] = mechanical.filter(
        (o): o is Extract<ModelObject, { type: 'hvac' }> => o.type === 'hvac',
      );
      const step = reduceDuct(tool.state, i, { level, status: newStatus(), hvacs });
      tool = { id: 'duct', state: step.state };
      if (step.place !== null)
        store.applyEdit([ductRunChange({ id: newId(), type: 'duct_run', data: step.place })]);
      if (step.message !== null) deps.onMessage(step.message);
      if (step.exit) selectTool(null);
    }
  }

  // D:openingWidth: the preview width, else the owned opening's width, else null.
  function openingWidthNow(): number | null {
    if (!isOpeningTool(tool)) return null;
    if (tool.state.preview !== null) return tool.state.preview.attributes.width;
    return ownedOpening(tool)?.data.attributes.width ?? null;
  }

  // D:Apply step.
  function applyOpeningStep(step: OpeningStep): void {
    if (step.save.length > 0) store.applyEdit(step.save.map(openingChange));
    if (step.select !== null) link?.select([step.select]);
    setUi({ openingWidth: openingWidthNow() });
    if (step.message !== null) deps.onMessage(step.message);
    if (step.exit) selectTool(null);
    emitFrame();
  }

  function openingInput(i: OpeningInput): OpeningStep | null {
    if (!isOpeningTool(tool) || level === null) return null;
    const step = reduceOpeningTool(tool.state, i, {
      newId,
      walls,
      openings,
      highs: store.getState().numberHighs,
      pixelsPerInch: handle.getPixelsPerInch(),
      status: newStatus(),
    });
    tool = { id: tool.id, state: step.state };
    applyOpeningStep(step);
    return step;
  }

  function onOpeningPointer(event: PlanPointerEvent): void {
    const kind = event.kind;
    if (kind === 'click' || kind === 'dblclick') return;
    lastPoint = event.model;
    const touch = event.pointerType === 'touch';
    openingInput({
      type: 'pointer',
      kind,
      at: event.model,
      screen: event.screen,
      touch,
      wallId: handle.wallAt(event.screen),
    });
    if (touch) {
      setUi({ doorTarget: null });
    } else if (kind === 'move' && isOpeningTool(tool)) {
      const owned = ownedOpening(tool);
      const target =
        owned === null
          ? null
          : doorTargetAt(
              owned,
              findWall(owned.data.geometry.hostWallId),
              event.model,
              DOOR_TARGET_PX / handle.getPixelsPerInch(),
            );
      setUi({ doorTarget: target });
    }
  }

  function onPick(event: PlanPointerEvent): void {
    const pick = ui.pick;
    if (pick === null || level === null || event.kind !== 'down') return;
    const wall =
      event.pointerType === 'touch' ? handle.wallAt(event.screen) : handle.getHoveredWallId();
    if (wall === null) return;
    const ids = pick.gapWallIds;
    const r = pickWall(store.getState().objects, level, ids, wall, newId, newStatus());
    if (r.ok) {
      store.applyEdit(r.changes);
      setUi({ pick: reducePick(ui.pick, { type: 'done' }).state });
    } else {
      setUi({ gapMessage: { wallIds: ids, key: r.messageKey } });
    }
  }

  function onPointer(event: PlanPointerEvent): void {
    if (disposed || level === null) return;
    if (tool !== null && tool.id === 'measure') {
      onMeasurePointer(event);
      return;
    }
    if (!enabled) return;
    if (ui.pick !== null) {
      onPick(event);
      return;
    }
    if (
      tool === null ||
      tool.id === 'cabinets' ||
      tool.id === 'countertops' ||
      tool.id === 'electrical'
    )
      return;
    if (tool.id === 'move') {
      onMovePointer(event, tool.state);
      return;
    }
    if (tool.id === 'fixtures') {
      onFixturePointer(event);
      return;
    }
    if (tool.id === 'sketch') {
      onSketchPointer(event, tool.state);
      return;
    }
    if (tool.id === 'dimension') {
      onDimensionPointer(event);
      return;
    }
    if (tool.id === 'text') {
      onTextPointer(event);
      return;
    }
    if (tool.id === 'revision-cloud') {
      onCloudPointer(event);
      return;
    }
    if (isOpeningTool(tool)) {
      onOpeningPointer(event);
      return;
    }
    const context = snapContext();
    const result = snap(index, {
      cursor: event.model,
      pixelsPerInch: handle.getPixelsPerInch(),
      anchor: context.anchor,
      referenceDirection: context.referenceDirection,
      settings: snapSettings(),
    });
    lastSnap = result;
    lastContext = context;
    const at = result.point;
    if (event.pointerType === 'touch') {
      if (event.kind === 'down') touchPoint = at;
      else if (event.kind === 'move') input({ type: 'move', at });
      else if (event.kind === 'up' && touchPoint !== null) {
        const pressed = touchPoint;
        touchPoint = null;
        input({ type: 'press', at: pressed });
        input({ type: 'release', at });
      } else if (event.kind === 'cancel') touchPoint = null;
    } else if (event.kind === 'down') input({ type: 'press', at });
    else if (event.kind === 'up') input({ type: 'release', at });
    else if (event.kind === 'move') input({ type: 'move', at });
    else if (event.kind === 'dblclick') input({ type: 'double' });
    emitFrame();
  }

  // EZD-231: a snapped point; a touch measures on the lift (a tap), mouse and pen on the press.
  function onMeasurePointer(event: PlanPointerEvent): void {
    lastSnap = snap(index, {
      cursor: event.model,
      pixelsPerInch: handle.getPixelsPerInch(),
      anchor: null,
      referenceDirection: null,
      settings: snapSettings(),
    });
    const at = lastSnap.point;
    if (event.kind === 'move') measureInput({ type: 'move', at });
    else if (event.kind === (event.pointerType === 'touch' ? 'up' : 'down'))
      measureInput({ type: 'press', at });
  }

  function measureInput(i: MeasureInput): void {
    if (tool === null || tool.id !== 'measure') return;
    const step = reduceMeasure(tool.state, i);
    if (step.exit) {
      selectTool(null);
      return;
    }
    tool = { id: 'measure', state: step.state };
    emitFrame();
  }

  // EZD-216: a snapped point and the wall under the pointer; a touch presses on the lift (a tap), mouse and pen on
  // the press, as Measure.
  function onDimensionPointer(event: PlanPointerEvent): void {
    if (textTarget !== null) return;
    lastSnap = snap(index, {
      cursor: event.model,
      pixelsPerInch: handle.getPixelsPerInch(),
      anchor: null,
      referenceDirection: null,
      settings: snapSettings(),
    });
    const at = lastSnap.point;
    if (event.kind === 'move') dimensionInput({ type: 'move', at });
    else if (event.kind === (event.pointerType === 'touch' ? 'up' : 'down'))
      dimensionInput({
        type: 'press',
        at,
        raw: event.model,
        snapKind: lastSnap.kind,
        wallId: lastSnap.wallId ?? handle.wallAt(event.screen),
      });
    else emitFrame();
  }

  function dimensionContext(): DimensionContext | null {
    return level === null ? null : { level, walls, status: newStatus() };
  }

  function placeDimension(data: DimensionData): void {
    const id = newId();
    store.applyEdit([dimensionChange({ id, type: 'dimension', data })]);
    link?.select([id]);
  }

  function dimensionInput(i: DimensionInput): void {
    const ctx = dimensionContext();
    if (tool === null || tool.id !== 'dimension' || ctx === null) return;
    const step = reduceDimension(tool.state, i, ctx);
    if (step.exit) {
      selectTool(null);
      return;
    }
    tool = { id: 'dimension', state: step.state };
    if (step.place !== null) placeDimension(step.place);
    if (ui.dimensionMode !== step.state.mode) setUi({ dimensionMode: step.state.mode });
    emitFrame();
  }

  // EZD-232: a press, drag and lift (or two clicks) draws a cloud; the new cloud is selected, as a new note is.
  function onCloudPointer(event: PlanPointerEvent): void {
    if (tool === null || tool.id !== 'revision-cloud' || level === null) return;
    const kind = event.kind;
    const i: CloudInput | null =
      kind === 'down' || kind === 'up'
        ? { type: kind, at: event.model, screen: event.screen }
        : kind === 'move'
          ? { type: 'move', at: event.model }
          : kind === 'cancel'
            ? { type: 'cancel' }
            : null;
    if (i !== null) cloudInput(i);
  }

  function cloudInput(i: CloudInput): void {
    if (tool === null || tool.id !== 'revision-cloud' || level === null) return;
    const step = reduceCloud(tool.state, i, level);
    if (step.exit) {
      selectTool(null);
      return;
    }
    tool = { id: 'revision-cloud', state: step.state };
    if (step.place !== null) {
      const id = newId();
      store.applyEdit([revisionCloudChange({ id, type: 'revision_cloud', data: step.place })]);
      link?.select([id]);
    }
    emitFrame();
  }

  // EZD-216 Q-0683 (a): a press and its release; a drag past TEXT_DRAG_PX draws a leader.
  function onTextPointer(event: PlanPointerEvent): void {
    if (tool === null || tool.id !== 'text' || textTarget !== null) return;
    const kind = event.kind;
    const i: TextInput | null =
      kind === 'down' || kind === 'up'
        ? { type: kind, at: event.model, screen: event.screen }
        : kind === 'cancel'
          ? { type: 'cancel' }
          : null;
    if (i === null) return;
    const step = reduceText(tool.state, i);
    tool = { id: 'text', state: step.state };
    if (step.open !== null) openBox({ kind: 'note', box: step.open }, step.open.at, '', true);
  }

  function openBox(target: TextTarget, at: Point, initial: string, multiline: boolean): void {
    textTarget = target;
    textSeq += 1;
    setUi({ textBox: { at, initial, multiline, seq: textSeq } });
  }

  function closeBox(): void {
    textTarget = null;
    if ((ui.textBox ?? null) !== null) setUi({ textBox: null });
  }

  const findAnnotation = (id: string) => annotations.find((a) => idKey(a.id) === idKey(id)) ?? null;

  function openTextEdit(id: string, initial?: string): boolean {
    if (disposed || !enabled || level === null) return false;
    const o = findAnnotation(id);
    if (o === null) return false;
    if (o.type === 'text') {
      openBox(
        { kind: 'edit', id: o.id },
        o.data.geometry.position,
        initial ?? o.data.attributes.text,
        true,
      );
      return true;
    }
    // A dimension's box opens on its text: the middle of its line, or the arc's point.
    const g = o.data.geometry;
    const at = g.kind === 'walls' ? g.at : (dimensionTextAt(o) ?? lastPoint ?? { x: 0, y: 0 });
    openBox({ kind: 'edit', id: o.id }, at, initial ?? o.data.attributes.override ?? '', false);
    return true;
  }

  // The middle of a stored linear dimension's line, from its points or its wall face; null for an auto dimension
  // (its box opens at the pointer).
  function dimensionTextAt(o: DimensionObject): Point | null {
    const g = o.data.geometry;
    let from: Point | null = null;
    let to: Point | null = null;
    if (g.kind === 'points') {
      from = g.from;
      to = g.to;
    } else if (g.kind === 'wall_face') {
      const w = findWall(g.wallId);
      const face = w === null ? null : wallFaceLine(w, g.face);
      if (face !== null) {
        from = face.from;
        to = face.to;
      }
    }
    if (from === null || to === null) return null;
    const m = linearMeasure(from, to);
    if (m === null) return null;
    const line = dimensionLine(m, o.data.attributes.offset);
    return { x: (line.from.x + line.to.x) / 2, y: (line.from.y + line.to.y) / 2 };
  }

  // Where the box opens on the dimension being placed: the middle of its line, or the arc's point.
  function pendingTextAt(st: DimensionToolState): Point {
    if (st.placing !== null) {
      const line = dimensionLine(st.placing.measure, st.placing.offset);
      return { x: (line.from.x + line.to.x) / 2, y: (line.from.y + line.to.y) / 2 };
    }
    return st.at ?? { x: 0, y: 0 };
  }

  function commitText(value: string): boolean {
    const target = textTarget;
    if (disposed || target === null) return false;
    if (!enabled || level === null) {
      closeBox();
      return false;
    }
    const isNote =
      target.kind === 'note' ||
      (target.kind === 'edit' && findAnnotation(target.id)?.type === 'text');
    const r = isNote ? noteText(value) : overrideText(value);
    if (!r.ok) {
      deps.onMessage(
        r.reason === 'unsupported' ? 'office.tools.text.unsupported' : 'office.tools.text.too_long',
      );
      return false;
    }
    closeBox();
    if (target.kind === 'note') {
      if (r.value === null) return true;
      const id = newId();
      store.applyEdit([
        textChange({
          id,
          type: 'text',
          data: newNoteData(target.box, r.value, { level, status: newStatus() }),
        }),
      ]);
      link?.select([id]);
      return true;
    }
    if (target.kind === 'pending') {
      placeDimension(withOverride(target.data, r.value));
      if (tool !== null && tool.id === 'dimension')
        tool = { id: 'dimension', state: initialDimensionState(tool.state.mode) };
      emitFrame();
      return true;
    }
    const o = findAnnotation(target.id);
    if (o === null) return true;
    if (o.type === 'text') {
      // Q-0683 (a): emptying a note's text leaves it as it was.
      if (r.value !== null && r.value !== o.data.attributes.text)
        store.applyEdit([textChange({ ...o, data: withNoteText(o.data, r.value) })]);
    } else if (r.value !== o.data.attributes.override) {
      store.applyEdit([dimensionChange({ ...o, data: withOverride(o.data, r.value) })]);
    }
    return true;
  }

  function cancelText(): void {
    if (disposed || textTarget === null) return;
    closeBox();
    emitFrame();
  }

  function setDimensionMode(mode: DimensionMode): void {
    if (disposed || tool === null || tool.id !== 'dimension') return;
    dimensionInput({ type: 'mode', mode });
  }

  // EZD-223: one pointer step of the stroke; a lift adds the cleaned (or held raw) shape to the page's strokes.
  function onSketchPointer(event: PlanPointerEvent, state: SketchState): void {
    const kind = event.kind;
    if (kind === 'click' || kind === 'dblclick') return;
    const step = reduceSketch(
      state,
      {
        kind,
        model: event.model,
        screen: event.screen,
        pointerType: event.pointerType,
        time: clock(),
      },
      ipadDrawing(),
    );
    if (step.state === state && step.done === null) return;
    tool = { id: 'sketch', state: step.state };
    const done = step.done;
    if (done !== null) {
      // A held stroke stays raw; otherwise it is cleaned once the clean-up code is there.
      const mod = sketchModule.peek();
      if (done.held) sketches = [...sketches, { kind: 'raw', points: [...done.points] }];
      else if (mod !== undefined) sketches = [...sketches, mod.cleanStroke(done.points)];
      else
        sketchModule.load().then(
          (m) => {
            if (disposed) return;
            sketches = [...sketches, m.cleanStroke(done.points)];
            emitFrame();
          },
          () => {
            if (disposed) return;
            sketches = [...sketches, { kind: 'raw', points: [...done.points] }];
            emitFrame();
          },
        );
    }
    emitFrame();
  }

  // EZD-234: a mouse press, or a touch lift, places the panel's choice at the snapped point.
  function onFixturePointer(event: PlanPointerEvent): void {
    if (level === null) return;
    const result = snap(index, {
      cursor: event.model,
      pixelsPerInch: handle.getPixelsPerInch(),
      anchor: null,
      referenceDirection: null,
      settings: snapSettings(),
    });
    lastSnap = result;
    lastContext = NO_CONTEXT;
    const place = event.pointerType === 'touch' ? event.kind === 'up' : event.kind === 'down';
    const mod = fixturesModule.peek();
    // EZD-233 (AC-EZD-233-2): a saved group places a copy centred on the snapped point, as one edit, and selects it.
    if (place && mod !== undefined && ui.fixtureChoice?.type === 'saved_group') {
      const { objects, numberHighs } = store.getState();
      const r = mod.placeSavedGroup(
        { objects, level, ids: [], newId, highs: numberHighs },
        ui.fixtureChoice.payload,
        result.point,
      );
      if (!r.ok) deps.onMessage(r.messageKey);
      else if (r.changes.length > 0) {
        utilitiesSeq += 1;
        store.applyEdit(r.changes);
        setUi({ utilities: null });
      }
      emitFrame();
      return;
    }
    if (place && mod !== undefined && ui.fixtureChoice !== null) {
      // EZD-227: blocking takes the raw point, so the side of the wall it was clicked on is kept.
      const isBlocking = ui.fixtureChoice.type === 'blocking';
      const change = mod.placeFixture(ui.fixtureChoice, isBlocking ? event.model : result.point, {
        level,
        objects: isBlocking ? walls : loose,
        newId,
        captureIn: captureIn(),
        status: newStatus(),
      });
      if (change === null)
        deps.onMessage(isBlocking ? 'office.fixtures.blocking_invalid' : 'office.fixtures.invalid');
      else {
        utilitiesSeq += 1;
        store.applyEdit([change]);
        setUi({ utilities: null });
      }
    }
    emitFrame();
  }

  function setFixtureChoice(choice: FixtureChoice): void {
    if (disposed) return;
    // EZD-743: a duct run choice turns on the Duct run tool with its kind and size.
    if (choice.type === 'duct') {
      ductSpec = { size: choice.size };
      selectTool('duct');
      return;
    }
    setUi({ fixtureChoice: choice });
  }

  function dismissUtilities(): void {
    if (disposed) return;
    utilitiesSeq += 1;
    setUi({ utilities: null });
  }

  // The panel's starting choice comes with the module.
  function loadFixtures(): void {
    fixturesModule.load().then(
      (m) => {
        if (!disposed && ui.fixtureChoice === null)
          setUi({ fixtureChoice: m.DEFAULT_FIXTURE_CHOICE });
      },
      () => {},
    );
  }

  // D7 (d): snap under Move or a drag; sets the marker's snap and context.
  function moveSnap(cursor: Point, anchor: Point | null, excludeIds: readonly string[]): Point {
    const result = snap(index, {
      cursor,
      pixelsPerInch: handle.getPixelsPerInch(),
      anchor,
      referenceDirection: null,
      excludeIds,
      settings: snapSettings(),
    });
    lastSnap = result;
    lastContext = { anchor, referenceDirection: null };
    return result.point;
  }

  const captureIn = () => SNAP_CAPTURE_PX / handle.getPixelsPerInch();

  // D7 (e): one move as one edit; a refusal is shown.
  function applyMove(outcome: MoveOutcome): void {
    if (level === null) return;
    if (!outcome.ok) {
      deps.onMessage(outcome.message);
      return;
    }
    if (outcome.changed.length === 0) return;
    const before = moveModels();
    const swapped = new Map(outcome.changed.map((o) => [idKey(o.id), o]));
    const after = before.map((o) => swapped.get(idKey(o.id)) ?? o);
    const fixtureMoved = outcome.changed.some((o) => o.type === 'fixture');
    store.applyEdit(
      moveEditChanges(
        store.getState().objects,
        level,
        outcome.changed,
        newId,
        store.getState().numberHighs,
        newStatus(),
      ),
    );
    setUi({ utilities: null });
    if (fixtureMoved) {
      const seq = ++utilitiesSeq;
      fixturesModule.load().then(
        (m) => {
          if (disposed || seq !== utilitiesSeq) return;
          const moved = m.utilitiesToMove(before, after);
          setUi({ utilities: moved.length > 0 ? moved : null });
        },
        () => {},
      );
    }
  }

  function finishDrag(d: MoveDrag, at: Point): void {
    if (level === null) return;
    const done = dragTo(d, { objects: moveModels(), level, at, captureIn: captureIn() });
    drag = null;
    applyMove(dragOutcome(done, { objects: moveModels(), at }));
  }

  // D7 (e): apply a Move step.
  function moveInput(i: MoveInput, at: Point | null = null): void {
    if (tool === null || tool.id !== 'move') return;
    const step = reduceMoveTool(tool.state, i);
    tool = { id: 'move', state: step.state };
    if (step.select !== null) link?.select(step.select);
    if (step.commit !== null) {
      const c = step.commit;
      const d = drag;
      if (c.drag && d !== null && at !== null) finishDrag(d, at);
      else {
        drag = null;
        applyMove(clickOutcome(moveModels(), c.ids, c.delta));
      }
    }
    if (i.type === 'escape' || i.type === 'cancel') drag = null;
    if (step.message !== null) deps.onMessage(step.message);
    if (step.exit) selectTool(null);
    emitFrame();
  }

  function onMovePointer(event: PlanPointerEvent, state: MoveToolState): void {
    const kind = event.kind;
    if (kind === 'click' || kind === 'dblclick') return;
    const at = moveSnap(event.model, state.base, state.base === null ? [] : state.ids);
    if (kind === 'down') {
      movePress = { screen: { x: event.screen.x, y: event.screen.y }, dragged: false };
      moveInput({
        type: 'press',
        at,
        selected: link?.getUi().ids ?? [],
        picked: link?.pickAt?.(event.model) ?? [],
      });
    } else if (kind === 'move') {
      let started = false;
      if (movePress !== null && !movePress.dragged) {
        const d = Math.hypot(
          event.screen.x - movePress.screen.x,
          event.screen.y - movePress.screen.y,
        );
        if (d > MOVE_DRAG_PX) {
          movePress.dragged = true;
          started = true;
        }
      }
      const held = state.held === 'select' || state.held === 'base';
      if (held && state.base !== null && level !== null) {
        if (started) drag = startMoveDrag(moveModels(), state.ids, state.base);
        else if (drag !== null)
          drag = dragTo(drag, { objects: moveModels(), level, at, captureIn: captureIn() });
      }
      moveInput({ type: 'move', at });
    } else if (kind === 'up') {
      const dragged = movePress?.dragged ?? false;
      movePress = null;
      moveInput({ type: 'release', at, dragged }, at);
    } else if (kind === 'cancel') {
      movePress = null;
      moveInput({ type: 'cancel' });
    }
  }

  // D7 (h): a Select drag handed over by the selection controller.
  function startDrag(ids: readonly string[], press: Point): void {
    // EZD-602: electrical mode leaves the plan's presses to selection, so its drags move as under Select.
    if (disposed || !enabled || level === null || ids.length === 0) return;
    if (tool !== null && tool.id !== 'electrical') return;
    const base = moveSnap(press, null, []);
    drag = startMoveDrag(moveModels(), ids, base);
    emitFrame();
  }

  function dragPointer(event: PlanPointerEvent): void {
    if (disposed || drag === null || level === null) return;
    const d = drag;
    const at = moveSnap(event.model, d.base, d.ids);
    if (event.kind === 'move') {
      drag = dragTo(d, { objects: moveModels(), level, at, captureIn: captureIn() });
    } else if (event.kind === 'up') {
      finishDrag(d, at);
      lastSnap = null;
      lastContext = NO_CONTEXT;
    } else if (event.kind === 'cancel') {
      drag = null;
      lastSnap = null;
      lastContext = NO_CONTEXT;
    }
    emitFrame();
  }

  function selectTool(id: DrawingToolId | null): void {
    if (disposed || !(enabled || id === null || VIEW_TOOL_IDS.includes(id))) return;
    cancelEntry();
    if (textTarget !== null && id !== (tool?.id ?? null)) closeBox();
    const hadDrag = drag !== null;
    drag = null;
    movePress = null;
    if (id === (tool?.id ?? null)) {
      if (hadDrag) {
        lastSnap = null;
        lastContext = NO_CONTEXT;
        emitFrame();
      }
      return;
    }
    tool =
      id === null
        ? null
        : id === 'wall'
          ? { id, state: initialWallChainState() }
          : id === 'room-rect'
            ? { id, state: initialRoomRectState() }
            : id === 'move'
              ? { id, state: initialMoveToolState() }
              : id === 'fixtures'
                ? { id, state: null }
                : id === 'sketch'
                  ? { id, state: initialSketchState() }
                  : id === 'dimension'
                    ? { id, state: initialDimensionState() }
                    : id === 'text'
                      ? { id, state: initialTextState() }
                      : id === 'revision-cloud'
                        ? { id, state: initialCloudState() }
                        : id === 'measure'
                          ? { id, state: initialMeasureState() }
                          : id === 'cabinets' || id === 'countertops' || id === 'electrical'
                            ? { id, state: null }
                            : id === 'duct'
                              ? { id, state: initialDuctState(ductSpec ?? undefined) }
                              : { id, state: initialOpeningToolState(id) };
    if (id === 'fixtures') loadFixtures();
    if (id === 'sketch') sketchModule.preload();
    // EZD-404: the cabinet screen covers the plan, so no plan object stays selected under it.
    // EZD-412: so does the countertop screen.
    if (id === 'cabinets' || id === 'countertops') link?.select([]);
    touchPoint = null;
    lastSnap = null;
    lastContext = NO_CONTEXT;
    lastPoint = null;
    drawingIds = currentDrawingIds();
    setUi({
      tool: id,
      pick: null,
      gapMessage: null,
      boxes: computeBoxes(),
      doorTarget: null,
      openingWidth: openingWidthNow(),
      dimensionMode: tool !== null && tool.id === 'dimension' ? tool.state.mode : null,
    });
    syncHover();
    syncReceiver();
    emitFrame();
  }

  function typed(values: TypedValues): void {
    if (disposed || !enabled) return;
    if (tool === null) {
      typedEntry(values);
      return;
    }
    if (tool.id === 'move') {
      moveInput({ type: 'typed', distance: values.distance ?? null });
      return;
    }
    if (isOpeningTool(tool)) {
      openingInput({ type: 'typed', values, screen: handle.getCursor() });
      return;
    }
    input({ type: 'typed', values });
    emitFrame();
  }

  // EZD-212c D13: a size typed during a handle drag, or a chip's typed distance.
  function typedEntry(values: TypedValues): void {
    const entry = ui.entry;
    if (entry === null) return;
    const v = entryValue(entry, values);
    if (entry.kind === 'handle') {
      const c = claim;
      if (v === null || c === null || c.handle === null) return;
      const r = resizeBySize(moveModels(), c.handle, v);
      c.done = true;
      setUi({ entry: null });
      applyMove(r);
      emitFrame();
      return;
    }
    const r = chipEntryOutcome(moveModels(), entry, v);
    setUi({ entry: null });
    if (r !== null) applyMove(r);
    emitFrame();
  }

  function startChipEntry(side: ChipSide): void {
    if (disposed || !enabled || tool !== null || ui.pick !== null || claim !== null) return;
    if (link === null) return;
    const ids = link.getUi().ids;
    if (ids.length !== 1) return;
    const from = moveModels();
    if (!selectionChips(from, ids).some((c) => c.side === side)) return;
    const o = from.find((x) => idKey(x.id) === idKey(ids[0]!));
    if (o === undefined) return;
    const objectKind =
      o.type === 'wall' ? 'wall' : o.type === 'opening' ? o.data.attributes.kind : null;
    if (objectKind === null) return;
    setUi({ entry: { kind: 'chip', id: o.id, objectKind, side } });
  }

  function cancelEntry(): void {
    if (disposed) return;
    claim = null;
    setUi({ entry: null });
    emitFrame();
  }

  // EZD-6001 D-Draw-switch: a switch to another floor ends what is half drawn as Escape does; the tool stays on.
  function endForFloorSwitch(): void {
    if (ui.entry !== null || claim !== null) cancelEntry();
    if (ui.pick !== null)
      setUi({ pick: reducePick(ui.pick, { type: 'escape' }).state, gapMessage: null });
    if (textTarget !== null) closeBox();
    if (tool === null) return;
    if (tool.id === 'dimension')
      tool = { id: 'dimension', state: initialDimensionState(tool.state.mode) };
    else if (tool.id === 'text') tool = { id: 'text', state: initialTextState() };
    else if (tool.id === 'revision-cloud')
      tool = { id: 'revision-cloud', state: initialCloudState() };
    else if (isOpeningTool(tool)) openingInput({ type: 'escape' });
    else if (tool.id === 'move') moveInput({ type: 'escape' });
    else if (tool.id === 'sketch' && tool.state.stroke !== null)
      tool = { id: 'sketch', state: initialSketchState() };
    else if (tool.id === 'wall' && tool.state.start !== null) input({ type: 'escape' });
    else if (tool.id === 'room-rect' && tool.state.corner !== null) input({ type: 'escape' });
    else if (tool.id === 'duct' && tool.state.points.length > 0) input({ type: 'escape' });
  }

  function keyDown(e: ToolKeyEvent): boolean {
    if (disposed || e.defaultPrevented || isTypingTarget(e.target)) return false;
    // EZD-222: the tool keys come from the company key map (S15d Keyboard shortcuts).
    const command = commandForKey(keys(), e);
    // EZD-216: the text box takes its own keys; Tab flips the Dimension tool's switch; a character typed while a
    // dimension's line is placed opens the box for its override ("type to override text").
    if (textTarget !== null) return false;
    if (enabled && tool !== null && tool.id === 'dimension') {
      if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        setDimensionMode(tool.state.mode === 'linear' ? 'angular' : 'linear');
        return true;
      }
      const ctx = dimensionContext();
      const pending = ctx === null ? null : pendingDimension(tool.state, ctx);
      const printable = [...e.key].length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey;
      if (pending !== null && (printable || e.key === 'Enter')) {
        openBox(
          { kind: 'pending', data: pending },
          pendingTextAt(tool.state),
          printable ? e.key : '',
          false,
        );
        return true;
      }
      if (e.key === 'Escape') {
        dimensionInput({ type: 'escape' });
        return true;
      }
    }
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
    if (tool !== null && tool.id === 'measure' && e.key === 'Escape') {
      measureInput({ type: 'escape' });
      return true;
    }
    if (
      tool !== null &&
      (tool.id === 'cabinets' || tool.id === 'countertops' || tool.id === 'electrical') &&
      e.key === 'Escape'
    ) {
      selectTool(null);
      return true;
    }
    if (!enabled) return false;
    if (tool !== null && tool.id === 'text' && e.key === 'Escape') {
      const step = reduceText(tool.state, { type: 'escape' });
      if (step.exit) selectTool(null);
      else tool = { id: 'text', state: step.state };
      return true;
    }
    // EZD-232: Esc drops a started cloud, else ends the tool.
    if (tool !== null && tool.id === 'revision-cloud' && e.key === 'Escape') {
      cloudInput({ type: 'escape' });
      return true;
    }
    if (e.key === 'Escape' && (ui.entry !== null || claim !== null)) {
      cancelEntry();
      return true;
    }
    if (e.key === 'Escape') {
      if (ui.pick !== null) {
        setUi({ pick: reducePick(ui.pick, { type: 'escape' }).state, gapMessage: null });
        return true;
      }
      if (isOpeningTool(tool)) {
        openingInput({ type: 'escape' });
        return true;
      }
      if (tool !== null && tool.id === 'move') {
        moveInput({ type: 'escape' });
        return true;
      }
      if (tool !== null && tool.id === 'fixtures') {
        selectTool(null);
        return true;
      }
      // EZD-223: Esc drops the stroke being drawn, else ends the tool.
      if (tool !== null && tool.id === 'sketch') {
        if (tool.state.stroke !== null) {
          tool = { id: 'sketch', state: initialSketchState() };
          emitFrame();
        } else selectTool(null);
        return true;
      }
      if (tool !== null) {
        input({ type: 'escape' });
        emitFrame();
        return true;
      }
      return false;
    }
    if (e.key === 'Enter') {
      if (
        tool === null ||
        isOpeningTool(tool) ||
        tool.id === 'move' ||
        tool.id === 'fixtures' ||
        tool.id === 'sketch' ||
        tool.id === 'dimension' ||
        tool.id === 'text' ||
        tool.id === 'revision-cloud' ||
        tool.id === 'measure' ||
        tool.id === 'cabinets' ||
        tool.id === 'countertops' ||
        tool.id === 'electrical'
      )
        return false;
      input({ type: 'enter' });
      emitFrame();
      return true;
    }
    if (
      command === 'wall' ||
      command === 'room-rect' ||
      command === 'door' ||
      command === 'window' ||
      command === 'move' ||
      command === 'fixtures' ||
      command === 'dimension' ||
      command === 'text' ||
      command === 'sketch' ||
      command === 'revision-cloud'
    ) {
      selectTool(command);
      return true;
    }
    return false;
  }

  // D:spaceTap.
  function spaceTap(): boolean {
    if (disposed || !enabled) return false;
    if (isOpeningTool(tool)) {
      const before = tool.state.flipped;
      const step = openingInput({ type: 'space' });
      return step !== null && (step.save.length > 0 || step.state.flipped !== before);
    }
    if (tool !== null) return false;
    const door = selectedDoor();
    if (door === null) return false;
    const flipped = flipSwing(door);
    if (flipped === null) return false;
    store.applyEdit([openingChange(flipped)]);
    emitFrame();
    return true;
  }

  // D:Select seam.
  function attachSelection(next: SelectionLink | null): void {
    unsubscribeLink?.();
    unsubscribeLink = null;
    link = next;
    if (next === null || disposed) return;
    // EZD-216 (S03 canvas "Double-click | Edits the object in place"; AC-EZD-216-3): a double-click on a dimension or
    // a note opens the text box on it.
    const offDouble = next.onDoubleClick?.((id) => {
      if (tool === null) openTextEdit(id);
    });
    const offChange = next.subscribe(() => {
      if (disposed) return;
      claim = null;
      setUi({ doorTarget: null });
      // EZD-212c D14: an entry ends when the selection is no longer its one object, and a handle entry always.
      const entry = ui.entry;
      if (entry !== null) {
        const ids = next.getUi().ids;
        const same = ids.length === 1 && idKey(ids[0]!) === idKey(entry.id);
        if (!same || entry.kind === 'handle') cancelEntry();
      }
      if (isOpeningTool(tool) || tool === null) emitFrame();
    });
    unsubscribeLink = () => {
      offChange();
      offDouble?.();
    };
    // EZD-423: the editor attaches the selection when this engine loads, which may be after the first selection;
    // what is already selected draws its frame at once.
    if (next.getUi().ids.length > 0 && tool === null) emitFrame();
  }

  function claimSelectPointer(event: PlanPointerEvent): boolean {
    if (disposed || !enabled || tool !== null || ui.pick !== null || link === null) {
      claim = null;
      return false;
    }
    // D11: one selected wall or opening.
    const ids = link.getUi().ids;
    const from = moveModels();
    const one =
      ids.length === 1
        ? from.find(
            (x) => (x.type === 'wall' || x.type === 'opening') && idKey(x.id) === idKey(ids[0]!),
          )
        : undefined;
    if (one === undefined) {
      claim = null;
      return false;
    }
    const door = selectedDoor();
    const host = door === null ? null : findWall(door.data.geometry.hostWallId);
    const tol = DOOR_TARGET_PX / handle.getPixelsPerInch();
    const touch = event.pointerType === 'touch';
    if (touch) setUi({ doorTarget: null });
    if (claim === null) {
      if (event.kind === 'move' && !touch) {
        if (door !== null) setUi({ doorTarget: doorTargetAt(door, host, event.model, tol) });
        return false;
      }
      if (event.kind === 'down') {
        const screen = { x: event.screen.x, y: event.screen.y };
        const t = door === null ? null : doorTargetAt(door, host, event.model, tol);
        const press = { screen, moved: false, done: false, outcome: null };
        if (t === 'dot' && door !== null) {
          claim = { ...press, target: 'dot', handle: hingeHandle(from, door.id) };
          return true;
        }
        const h = handleAt(resizeHandles(from, ids), event.screen, handle.modelToScreen);
        if (h !== null) {
          claim = { ...press, target: t, handle: h };
          return true;
        }
        if (t === 'arc') {
          claim = { ...press, target: 'arc', handle: null };
          return true;
        }
        return false;
      }
      return false;
    }
    const pressed = claim;
    if (event.kind === 'move') {
      if (pressed.done) return true;
      const d = Math.hypot(event.screen.x - pressed.screen.x, event.screen.y - pressed.screen.y);
      const h = pressed.handle;
      if (!pressed.moved && d > PRESS_MOVE_PX) {
        pressed.moved = true;
        if (h !== null) {
          const objectKind =
            one.type === 'wall' ? 'wall' : one.type === 'opening' ? one.data.attributes.kind : null;
          if (objectKind !== null) setUi({ entry: { kind: 'handle', id: h.id, objectKind } });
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
        const p = moveSnap(event.model, fixed, exclude);
        pressed.outcome = resizeByPoint(from, h, p);
        emitFrame();
      }
      return true;
    }
    if (event.kind === 'up') {
      claim = null;
      setUi({ doorTarget: null, entry: null });
      if (!pressed.moved) {
        if (door !== null && pressed.target !== null) {
          const f = pressed.target === 'arc' ? flipSwing(door) : flipHand(door);
          if (f !== null) store.applyEdit([openingChange(f)]);
        }
      } else if (!pressed.done && pressed.handle !== null && pressed.outcome !== null) {
        applyMove(pressed.outcome);
      }
      lastSnap = null;
      lastContext = NO_CONTEXT;
      emitFrame();
      return true;
    }
    if (event.kind === 'cancel') {
      claim = null;
      setUi({ doorTarget: null, entry: null });
      lastSnap = null;
      lastContext = NO_CONTEXT;
      emitFrame();
      return true;
    }
    return true;
  }

  function startPick(wallIds: readonly string[]): void {
    if (disposed || !enabled) return;
    selectTool(null);
    setUi({
      pick: reducePick(ui.pick, { type: 'start', gapWallIds: wallIds }).state,
      gapMessage: null,
    });
    syncHover();
    syncReceiver();
  }

  function keep(wallIds: readonly string[]): void {
    if (disposed || !enabled || level === null) return;
    const r = keepGap(store.getState().objects, level, wallIds, viewer.appUserId, now(), newId);
    if (r.ok) {
      store.applyEdit(r.changes);
      setUi({ gapMessage: null });
    } else {
      setUi({ gapMessage: { wallIds, key: r.messageKey } });
    }
  }

  // EZD-213c D-Show: selects the gap's last wall so the inspector shows the section; no `enabled` check (view-only too).
  function showGap(wallIds: readonly string[]): void {
    if (disposed) return;
    const last = wallIds[wallIds.length - 1];
    if (last !== undefined) link?.select([last]);
  }

  return {
    getUi: () => ui,
    subscribe(listener) {
      if (disposed) return () => {};
      return uiListeners.add(listener);
    },
    getFrame: () => frame,
    onFrame(listener) {
      if (disposed) return () => {};
      return frameListeners.add(listener);
    },
    selectTool,
    typed,
    keyDown,
    startPick,
    keep,
    showGap,
    spaceTap,
    attachSelection,
    claimSelectPointer,
    startDrag,
    dragPointer,
    startChipEntry,
    cancelEntry,
    setFixtureChoice,
    dismissUtilities,
    setDimensionMode,
    openTextEdit,
    commitText,
    cancelText,
    pause() {
      if (disposed || !enabled) return;
      // Measure is allowed in view only (S06 States), so it stays on; any other tool ends as Escape ends it.
      if (
        tool?.id === 'measure' ||
        tool?.id === 'cabinets' ||
        tool?.id === 'countertops' ||
        tool?.id === 'electrical'
      )
        cancelEntry();
      else selectTool(null);
      enabled = false;
      textTarget = null;
      setUi({ pick: null, gapMessage: null, boxes: computeBoxes(), textBox: null });
      ui = { ...ui, enabled };
      syncReceiver();
      uiListeners.notify();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      handle.setPointerReceiver(null);
      unsubscribeStore();
      unsubscribePhase();
      unsubscribeFloors();
      uiListeners.clear();
      frameListeners.clear();
    },
  };
}
