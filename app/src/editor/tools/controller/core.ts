// EZD-1919 (AC-EZD-1919-1): the drawing controller's shared state, read and written by every tool file through
// one object, so a tool never holds a stale copy. The tool on is `c.tool`; its state type lives in its own file and
// its steps in its driver (`controller/<tool>.ts`). `setUi`, `emitFrame` and `selectTool` are wired by
// drawing-controller.ts.
import {
  DEFAULT_SNAP_SETTINGS,
  SNAP_CAPTURE_PX,
  createWallSnapIndex,
  snap,
  type DimensionData,
  type DimensionObject,
  type DoorSwing,
  type ModelObject,
  type ObjectStatus,
  type OpeningObject,
  type Point,
  type SketchShape,
  type SnapResult,
  type SnapSettings,
  type TextObject,
  type WallObject,
  type WallSnapIndex,
  type ReferenceSnapIndex,
} from '@ezdraft/geometry';
import { objectShownBy, type PhaseSource } from '../../../lib/plan/phase-view';
import type { IpadDrawing } from '../../../lib/profile/profile';
import { DEFAULT_BINDINGS, type ShortcutBindings } from '../../../lib/defaults/shortcut-keys';
import type { ModelStore } from '../../model/model-store';
import type { Objects } from '../../model/patches';
import { chosenFloor } from '../../floors/floors';
import { openFloorId } from '../../plan/batches';
import { idKey, sameIds } from '../../shared/ids';
import {
  beamsOn,
  blockingsOn,
  gapBoxes,
  looseOn,
  newObjectId,
  openingsOn,
  roomLabelBoxes,
  toModelObjects,
  type DrawingToolId,
  type GapBox,
  type LabelBox,
  type LooseObject,
  type MoveDrag,
  type ResizeHandle,
  type ResizeOutcome,
} from '../index';
import { cabinetsOn, devicesOn } from '../device-move';
import { annotationsOn, mechanicalOn } from '../model-changes';
import type { DuctSpec } from '../duct-tool';
import type { NoteBox } from '../text-tool';
import { wallHeightOf } from '../../../lib/defaults/wall-height';
import type { DrawingDeps, DrawingFrame, DrawingHandle, DrawingUi, SelectionLink } from './types';

// EZD-2037 (Q-0916): one sketch stroke. `id` is its markup row once saved (null while the save is on its way, or
// always when the controller saves nothing); `floor` is the floor it was drawn on; `key` names it on this page.
export type SketchRow = {
  key: string;
  id: string | null;
  floor: string | null;
  shape: SketchShape;
};

// EZD-2037: a step Undo takes back with Sketch on: a stroke drawn, or a stroke deleted.
export type SketchStep = { kind: 'add' | 'delete'; row: SketchRow };
import type { ToolState } from './driver';

export type SnapContext = { anchor: Point | null; referenceDirection: Point | null };

export const NO_CONTEXT: SnapContext = { anchor: null, referenceDirection: null };

// EZD-212c D11: a press under Select on the door's arc or dot, or on a resize handle.
export type Claim = {
  screen: Point;
  target: 'arc' | 'dot' | null;
  handle: ResizeHandle | null;
  moved: boolean;
  done: boolean;
  outcome: ResizeOutcome | null;
};

// EZD-216: what the open text box commits to: a new note, a stored note or dimension, or the dimension being placed.
export type TextTarget =
  | { kind: 'note'; box: NoteBox }
  | { kind: 'edit'; id: string }
  | { kind: 'pending'; data: DimensionData };

export const EMPTY_FRAME = {
  rect: false,
  from: null,
  to: null,
  marker: null,
  anchor: null,
  referenceDirection: null,
  wallDirection: null,
} as const;

export const wallsIn = (models: readonly ModelObject[]): WallObject[] =>
  models.filter((o): o is WallObject => o.type === 'wall');

export const otherSide = (side: DoorSwing | null): DoorSwing =>
  side === 'left' ? 'right' : 'left';

export type DrawingCore = {
  readonly deps: DrawingDeps;
  readonly handle: DrawingHandle;
  readonly store: ModelStore;
  readonly newId: () => string;
  readonly now: () => string;
  readonly snapSettings: () => Readonly<SnapSettings>;
  readonly ipadDrawing: () => IpadDrawing;
  readonly clock: () => number;
  readonly keys: () => ShortcutBindings;
  // EZD-3003: the project's wall height for new walls (null: the 96" default).
  readonly wallHeight: () => number | null;
  // EZD-3058: the project's island base height, read when the Cabinet tool starts an island run.
  readonly islandBaseHeight: () => unknown;
  readonly phase: PhaseSource | null;
  // The open floor's objects, read on every store change and floor switch.
  objects: Objects;
  level: string | null;
  models: ModelObject[];
  index: WallSnapIndex;
  walls: WallObject[];
  openings: OpeningObject[];
  loose: LooseObject[];
  // EZD-227: the level's grab-bar blocking, which moves and is placed against the walls.
  blockings: ModelObject[];
  beams: ModelObject[];
  // EZD-602: the electrical devices, which a drag in electrical mode moves.
  devices: ModelObject[];
  // EZD-3070: the cabinet runs and their members, which a Plan drag moves along their host.
  cabinets: ModelObject[];
  // EZD-216: the level's dimensions and notes, which move with Move and Select drags.
  annotations: (DimensionObject | TextObject)[];
  // EZD-743: the level's equipment, registers and duct runs, which move with Move and Select drags.
  mechanical: ModelObject[];
  // EZD-743: the duct run the panel last chose.
  ductSpec: DuctSpec | null;
  textTarget: TextTarget | null;
  textSeq: number;
  // EZD-225: `pause` turns editing off when the lock is lost.
  enabled: boolean;
  disposed: boolean;
  tool: ToolState | null;
  touchPoint: Point | null;
  lastSnap: SnapResult | null;
  lastContext: SnapContext;
  drawingIds: readonly string[];
  lastPoint: Point | null;
  link: SelectionLink | null;
  claim: Claim | null;
  // EZD-212b D7: the Move press (region px, drag past MOVE_DRAG_PX), the live drag and the cached move models.
  movePress: { screen: Point; dragged: boolean } | null;
  drag: MoveDrag | null;
  moveCache: ModelObject[] | null;
  // EZD-1984: the shown room labels of the open floor, kept while the objects, floor and phase view are the same.
  labelCache: {
    objects: Objects;
    level: string;
    version: number;
    boxes: readonly LabelBox[];
  } | null;
  // EZD-234: a list computed after a later move, placement or Close is dropped.
  utilitiesSeq: number;
  // EZD-223: the sketch strokes drawn on this page. EZD-2037: every floor's saved strokes, read when the controller
  // is made, then the strokes drawn here; the frame shows the open floor's. The selected stroke (Sketch on) and the
  // steps Undo takes back, newest last.
  sketches: SketchRow[];
  sketchSelected: string | null;
  sketchUndo: SketchStep[];
  sketchSeq: number;
  ui: DrawingUi;
  frame: DrawingFrame | null;
  setUi: (patch: Partial<DrawingUi>) => void;
  emitFrame: () => void;
  selectTool: (id: DrawingToolId | null) => void;
};

const floorOf = (deps: DrawingDeps, o: Objects) => openFloorId(o, chosenFloor(deps.floors));

// EZD-3036 (AC-EZD-3036-4): a wall on a hidden model layer is not a snap target.
export const snapWalls = (c: Pick<DrawingCore, 'phase'>, ms: readonly ModelObject[]) =>
  wallsIn(ms).filter((w) => snapShown(c.phase, w));

export const snapShown = (phase: PhaseSource | null, w: WallObject) =>
  objectShownBy(phase, 'wall', w.data.status, undefined, w.id);

export function createCore(deps: DrawingDeps): DrawingCore {
  const defaults = deps.defaults;
  const objects = deps.store.getState().objects;
  const level = floorOf(deps, objects);
  const phase = deps.phase ?? null;
  const unwired = () => {};
  const c: DrawingCore = {
    deps,
    handle: deps.handle,
    store: deps.store,
    newId: deps.newId ?? newObjectId,
    now: deps.now ?? (() => new Date().toISOString()),
    snapSettings: deps.snapSettings ?? (() => DEFAULT_SNAP_SETTINGS),
    ipadDrawing: deps.ipadDrawing ?? (() => 'finger' as const),
    clock: deps.clock ?? (() => performance.now()),
    keys: deps.keys ?? (() => DEFAULT_BINDINGS),
    wallHeight: deps.wallHeight ?? (defaults ? () => wallHeightOf(defaults()) : () => null),
    islandBaseHeight:
      deps.islandBaseHeight ?? (defaults ? () => defaults()['island_base_height'] : () => null),
    phase,
    objects,
    level,
    models: [],
    index: null as unknown as WallSnapIndex,
    walls: [],
    openings: [],
    loose: [],
    blockings: [],
    beams: [],
    devices: [],
    cabinets: [],
    annotations: [],
    mechanical: [],
    ductSpec: null,
    textTarget: null,
    textSeq: 0,
    enabled: deps.viewer.canEdit && level !== null,
    disposed: false,
    tool: null,
    touchPoint: null,
    lastSnap: null,
    lastContext: NO_CONTEXT,
    drawingIds: [],
    lastPoint: null,
    link: null,
    claim: null,
    movePress: null,
    drag: null,
    moveCache: null,
    labelCache: null,
    utilitiesSeq: 0,
    sketches: [],
    sketchSelected: null,
    sketchUndo: [],
    sketchSeq: 0,
    ui: null as unknown as DrawingUi,
    frame: null,
    setUi: unwired,
    emitFrame: unwired,
    selectTool: unwired,
  };
  readLevel(c);
  c.index = createWallSnapIndex(snapWalls(c, c.models));
  c.ui = {
    enabled: c.enabled,
    tool: null,
    pick: null,
    boxes: computeBoxes(c),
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
  return c;
}

// The open floor's object lists, from `c.objects` and `c.level`; the snap index is the caller's.
export function readLevel(c: DrawingCore): void {
  const { objects, level } = c;
  c.models = level === null ? [] : toModelObjects(objects, level);
  c.walls = wallsIn(c.models);
  c.openings = level === null ? [] : openingsOn(objects, level);
  c.loose = level === null ? [] : looseOn(objects, level);
  c.blockings = level === null ? [] : blockingsOn(objects, level);
  c.beams = level === null ? [] : beamsOn(objects, level);
  c.devices = level === null ? [] : devicesOn(objects, level);
  c.cabinets = level === null ? [] : cabinetsOn(objects, level);
  c.annotations = level === null ? [] : annotationsOn(objects, level);
  c.mechanical = level === null ? [] : mechanicalOn(objects, level);
  c.moveCache = null;
}

export const levelOf = (c: DrawingCore, o: Objects) => floorOf(c.deps, o);

export const newStatus = (c: DrawingCore): ObjectStatus => c.phase?.newObjectStatus() ?? 'existing';

export const computeBoxes = (c: DrawingCore): GapBox[] =>
  c.level === null
    ? []
    : gapBoxes(c.objects, c.level, {
        canEdit: c.enabled,
        drawingWallIds: c.drawingIds,
      });

export const currentDrawingIds = (c: DrawingCore): readonly string[] =>
  c.tool !== null && c.tool.id === 'wall' ? c.tool.state.walls.map((w) => w.id) : [];

export function refreshDrawingIds(c: DrawingCore): void {
  const ids = currentDrawingIds(c);
  if (sameIds(ids, c.drawingIds)) return;
  c.drawingIds = ids;
  c.setUi({ boxes: computeBoxes(c) });
}

// EZD-1984 (audit F19): the room labels a wall chip keeps clear of.
export function labelBoxes(c: DrawingCore): readonly LabelBox[] {
  const { level, objects, phase } = c;
  if (level === null) return [];
  const version = phase?.version() ?? 0;
  const k = c.labelCache;
  if (k !== null && k.objects === objects && k.level === level && k.version === version)
    return k.boxes;
  const boxes = roomLabelBoxes(objects, level, (type, status) =>
    objectShownBy(phase, type, status),
  );
  c.labelCache = { objects, level, version, boxes };
  return boxes;
}

// D7 (a): the walls and openings a move reads.
export function moveModels(c: DrawingCore): ModelObject[] {
  if (c.moveCache === null)
    c.moveCache = [
      ...c.models,
      ...c.openings,
      ...c.blockings,
      ...c.loose,
      ...c.beams,
      ...c.devices,
      ...c.cabinets,
      ...c.annotations,
      ...c.mechanical,
    ];
  return c.moveCache;
}

export const findOpening = (c: DrawingCore, id: string): OpeningObject | null =>
  c.openings.find((o) => idKey(o.id) === idKey(id)) ?? null;

export const findWall = (c: DrawingCore, id: string | null): WallObject | null =>
  id === null ? null : (c.walls.find((w) => idKey(w.id) === idKey(id)) ?? null);

export const captureIn = (c: DrawingCore) => SNAP_CAPTURE_PX / c.handle.getPixelsPerInch();

// EZD-902 (S11 "Snap to reference"; vault/build/assumptions/EZD-902.md Settled "Snap, measure, dimension"): the
// shown architect reference, which joins every tool snap; null with none shown.
export const referenceSnap = (c: DrawingCore): ReferenceSnapIndex | null =>
  c.handle.referenceSnap?.() ?? null;

// A snap with no anchor (Measure, Dimension, Fixtures). EZD-902: a reference point is taken as fixed coordinates
// (its result has no wall), so a dimension to it never links to the reference.
export const freeSnap = (c: DrawingCore, cursor: Point): SnapResult =>
  snap(c.index, {
    cursor,
    pixelsPerInch: c.handle.getPixelsPerInch(),
    anchor: null,
    referenceDirection: null,
    settings: c.snapSettings(),
    reference: referenceSnap(c),
  });

// The wall direction under the snap marker.
export function markerWallDirection(
  c: DrawingCore,
  wallId: string | null | undefined,
): Point | null {
  const wall = wallId ? c.index.getWall(wallId) : undefined;
  const g = wall?.data.geometry;
  return g ? { x: g.end.x - g.start.x, y: g.end.y - g.start.y } : null;
}
