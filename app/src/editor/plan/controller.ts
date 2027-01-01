// EZD-207a Build step 9 (vault/plans/EZD-207a.md section 3 C1, C4; Decided "View changes", "First view", "Start
// failure", "Model changes", "Camera"; 11 rules 1, 4; Q-0214): the plan canvas without React. It owns the view,
// the scene and the input, rebuilds batches only when the model's objects change, and draws only on demand.
// EZD-207b Build step 8 (vault/plans/EZD-207b.md Decided "Zoom step", "Controller hover", "Hover triggers",
// "wallAt", "showObject", "Atlas in controller", "Stats"; C1, C7, C8, C13): step zoom, wall hover through the
// hover index, Show for one object, and the drawing list's text once the glyph atlas is made.
// EZD-208a Build step 5 (vault/plans/EZD-208a.md section 3 A6-A7; section 1 R10-R12): the select hover mode with
// its picker, the body lookup, and the selection drawn and redrawn on change.
// EZD-219 Build step 9 (vault/plans/EZD-219.md Decided "Scale change", "Typed zoom apply", "Controller"): the plan
// scale sets what 100% zoom means; typed zoom; the cursor's model point for the status bar.
// EZD-211b Build step 6 (vault/plans/EZD-211b.md Decided "Space tap"): `onSpaceTap` listeners.
// EZD-376 Build step 5 (vault/plans/EZD-376.md; Q-0692): a failed atlas also turns `atlasFailed()` on and tells its listeners once.
// EZD-235 Build step 8 (vault/plans/EZD-235.md Decided "D-Plan"; 11 rule 2): room areas through the model's derived values.
// EZD-214 (S03 Decisions; 09m Phase switch; 11 rules 2 and 4): the phase view's filter decides what is drawn and
// hovered; a View or eye change rebuilds the drawing list once and resyncs the hover index in full.
// EZD-6001 (vault/plans/EZD-6001.md D-Wire, D-Gone; Q-0509): the canvas draws the chosen floor; a switch redraws as a View change does.
// EZD-224b Build step 7 (vault/plans/EZD-224b.md Decided "Capture rule"; Q-0667): `captureThumbnail` reads the
// region as drawn through the root, with no fit, camera or redraw; nothing drawn gives null.
// EZD-229 (AC-EZD-229-1, -2; 11 Budgets; EZD-120c B11): the existing details and floor transitions are drawn through
// the lazy room-fields module, loaded the first time the model has an existing detail or a room with a floor level
// or finish set (two rooms can only differ then); once it loads, the plan is drawn again.
// EZD-502 (S05 Controls "Floor / Ceiling / Both segment"; AC-EZD-502-1): `setSurface` draws the RCP, or the RCP over the
// greyed floor plan, through the view the lazy RCP module builds from the floor list; a switch redraws as a View change
// does. Bounds stay the floor plan's, so Fit is the same on every surface. `drawn()` reports the surface and batches.
// EZD-216 (09-calculations Q-0664 "Text paper sizes"; 09m Text rows 1 to 5): dimension and note text at its paper size
// for the plan scale, and the auto dimensions' boxes from the derived cache; a scale change redraws the text.
// EZD-902 (S11 "Snap to reference", "Place objects on top", States "Read-only reference"; S03 "Overlay: Architect
// DXF"; vault/build/assumptions/EZD-902.md Settled): the reference's layers also fill a snap index the tools snap to
// (`handle.referenceSnap`) while the reference is shown in model space; `handle.referenceAt` is a click's hit on its
// lines; the Architect DXF eye hides and shows it (`setReferenceShown`); the read-only notice is a flag here, set by a
// Select click that hits only the reference.
import {
  createWallSnapIndex,
  snap as snapPoint,
  FLOOR_WALL_BOX,
  ROOM_INSIDE_BOX,
  type ReferenceEntityHit,
  type ReferenceSnapIndex,
  type DerivedStats,
  type DrawingList,
  type ObjectStatus,
  type Point,
} from '@ezdraft/geometry';
import type { Camera, Object3D } from 'three';
import { newReferenceIndex } from './reference-index-slot';
import type { PlanSurface } from '../ceiling/surface';
import type { PhaseFilter } from '../../lib/plan/phase-view';
import { DEFAULT_PLAN_SCALE, isPlanScale, type PlanScale } from '../../lib/plan/plan-scale';
import type { CaptureSource, ThumbnailCapture } from '../../lib/thumbnail/thumbnail';
import { createModelDerived, type ModelDerived } from '../derived/model-derived';
import type { ModelStore } from '../model/model-store';
import { chosenFloor, type FloorChoice } from '../floors/floors';
import type { Objects } from '../model/patches';
import { roomFieldsModule as planDetails } from '../layers/room-fields-module';
import { circuitView } from '../electrical/circuit-view';
import { heightNotesShown } from '../electrical/height-notes-shown';
import {
  buildPlanBatches,
  drawingBounds,
  openFloorId,
  planAnnotation,
  planDrawingList,
  type PlanBatch,
} from './batches';
import { layoutText } from './glyph-atlas';
import {
  HOVER_CAPTURE_PX,
  cornerConflictMarkerAt,
  createHoverIndex,
  objectGeometry,
  pickWall,
  type BodyLookup,
  type OutlineLookup,
  type HoverMode,
  type HoverPicker,
  type ObjectGeometry,
} from './hover';
import {
  createPlanInput,
  type InputSurface,
  type PlanInput,
  type PlanPointerReceiver,
} from './input';
import {
  createPlanScene,
  type PlanScene,
  type PlanUnderlay,
  type ReferenceLayerDraw,
  type ReferencePlacement,
  placeReferencePoint,
  unplaceReferencePoint,
} from './scene';
import {
  MAX_ZOOM_PERCENT,
  MIN_ZOOM_PERCENT,
  cameraFrame,
  clampPpi,
  fitView,
  gridStepIn,
  modelToRegion,
  regionToModel,
  zoom100Ppi,
  zoomAt,
  zoomPercent,
  type Bounds,
  type CameraFrame,
  type PlanView,
  type Size,
} from './view';

export type PlanStats = {
  frames: number;
  drawCalls: number;
  bufferUploads: number;
  glyphs: number;
  highlightUploads: number;
  selectionUploads: number;
};
export const ZOOM_STEP_FACTOR = 1.25;
// EZD-901b (11 rule 5 "Text and hatches are hidden below a zoom threshold"; no number in the spec): reference text
// and pattern-hatch lines show from this zoom up (vault/build/assumptions/EZD-901b.md Settled "Zoom threshold").
export const REFERENCE_DETAIL_MIN_ZOOM_PERCENT = 25;
// EZD-2050: a zoom over a reference counts as stopped after this long with no new zoom; then its layers are drawn
// sharp at the view's scale (scene.ts REFERENCE_ZOOM_BAND). One wheel notch or a pinch frame is well inside it.
export const REFERENCE_ZOOM_SETTLE_MS = 150;
// EZD-1001a (11 rule 4): another scene drawn into the plan's one renderer, with its own camera; it asks for a frame
// through the function it is given while shown.
export type SceneView = {
  object: Object3D;
  // EZD-1002: read each frame, so a scene may change its camera (the 3D view cube's orthographic snaps).
  readonly camera: Camera;
  setInvalidate(fn: (() => void) | null): void;
  // EZD-1002: told the canvas size when shown and on each resize; a scene that has it sizes its own cameras.
  setSize?(size: Size): void;
};
export type RenderRoot = {
  start(size: Size): Promise<void>;
  resize(size: Size): void;
  setCamera(frame: CameraFrame): void;
  invalidate(): void;
  setScene?(view: SceneView | null): void;
  // EZD-813: draws `object` with `camera` into an offscreen target of the same renderer; null before start or after
  // unmount. Pixels are linear RGBA, rows bottom first.
  renderOffscreen?(
    object: Object3D,
    camera: Camera,
    width: number,
    height: number,
  ): { width: number; height: number; pixels: Uint8Array } | null;
  stats(): { frames: number; drawCalls: number };
  captureFrame(source: CaptureSource): Promise<ThumbnailCapture>;
  unmount(): void;
};
export type CreateRenderRoot = (canvas: HTMLCanvasElement, scene: PlanScene) => RenderRoot;
export type ClientRect = { left: number; top: number; width: number; height: number };

export type PlanCanvasHandle = {
  getCursor(): Point | null;
  getPixelsPerInch(): number;
  getView(): PlanView;
  setView(view: PlanView): void;
  fit(): void;
  modelToScreen(p: Point): Point;
  screenToModel(p: Point): Point;
  getViewCenter(): Point | null;
  onCameraChange(listener: (view: PlanView) => void): () => void;
  setPointerReceiver(receiver: PlanPointerReceiver | null): void;
  zoomIn(): void;
  zoomOut(): void;
  showObject(id: string): boolean;
  setHoverMode(mode: HoverMode): void;
  getHoveredWallId(): string | null;
  wallAt(screen: Point): string | null;
  setHoverPicker(picker: HoverPicker | null): void;
  setBodyLookup(lookup: BodyLookup | null): void;
  // EZD-218 (Q-0676 (a)): a selected or hovered room draws its outline.
  setOutlineLookup(lookup: OutlineLookup | null): void;
  setSelectedIds(ids: readonly string[]): void;
  getHoveredId(): string | null;
  getScale(): PlanScale;
  setScale(scale: PlanScale): void;
  getZoomPercent(): number;
  setZoomPercent(percent: number): void;
  onCursorChange(listener: (model: Point | null) => void): () => void;
  onSpaceTap(listener: () => void): () => void;
  // EZD-233: a right-click or long press on the canvas, at its region point.
  onContextMenu(listener: (screen: Point, client: Point) => boolean): () => void;
  // EZD-902: the shown reference's snap index (null with no reference, its eye off or a layout shown), and whether a
  // reference line passes within `toleranceIn` of a model point. Optional so stand-in handles need not have them.
  referenceSnap?(): ReferenceSnapIndex | null;
  referenceAt?(model: Point, toleranceIn: number): boolean;
  // EZD-3116 (2.5D build spec "Code checks > Behavior" marker on the item in Plan): the box of what the plan draws now
  // for one object (dimensions left out, as Fit does); null when it draws nothing of it (another floor, a hidden
  // phase, deleted). And a listener told after each new drawing list, so an overlay placed on objects can follow
  // them. Optional so stand-in handles need not have them.
  drawnBounds?(id: string): Bounds | null;
  onDrawn?(listener: () => void): () => void;
  // EZD-3021: whether a corner conflict marker is under a model point (hover.ts cornerConflictMarkerAt), for its hover
  // text. Optional so stand-in handles need not have it.
  cornerConflictAt?(model: Point): boolean;
};

export type PlanController = {
  handle: PlanCanvasHandle;
  attachCanvas(canvas: HTMLCanvasElement): Promise<'ready' | 'failed' | 'detached'>;
  detachCanvas(): void;
  attachSurface(surface: InputSurface | null): void;
  setCanvasRect(rect: ClientRect): void;
  setRegionRect(rect: ClientRect): void;
  stats(): PlanStats;
  derivedStats(): DerivedStats;
  captureThumbnail(): Promise<ThumbnailCapture | null>;
  // EZD-1001a: draw `view` (the 3D scene) instead of the plan in the same renderer; null draws the plan again.
  showScene(view: SceneView | null): void;
  // EZD-1017 (vault/build/assumptions/EZD-1017.md Settled "Shared renderer while on Plan"): the root's offscreen draw
  // (EZD-813) for the inspector's 3D preview; null while the canvas is not ready. The shown canvas is not touched.
  renderOffscreen?(
    object: Object3D,
    camera: Camera,
    width: number,
    height: number,
  ): { width: number; height: number; pixels: Uint8Array } | null;
  atlasFailed(): boolean;
  subscribeAtlasFailed(listener: () => void): () => void;
  // EZD-304: the calibrated PDF page under the plan for tracing; null removes it.
  setUnderlay(u: PlanUnderlay | null): void;
  underlay(): PlanUnderlay['corners'] | null;
  // EZD-901b: the architect reference drawing under the model; layers arrive one at a time; null removes it.
  setReference(origin: { x: number; y: number } | null): void;
  addReferenceLayer(layer: ReferenceLayerDraw): void;
  referenceStats(): { layers: number; drawCalls: number; detail: boolean };
  // EZD-902: the Architect DXF overlay eye; on by default.
  setReferenceShown(shown: boolean): void;
  // EZD-902: the read-only notice (S11 States), shown after a Select click on reference geometry only.
  referenceNotice(): boolean;
  setReferenceNotice(shown: boolean): void;
  subscribeReferenceNotice(listener: () => void): () => void;
  // EZD-905: hides every model object while a reference layout (paper space) is shown; while hidden, no tool gets
  // the pointer, nothing is hovered and no context menu opens (pan and zoom still work), so nothing unseen is edited.
  setModelHidden(hidden: boolean): void;
  // EZD-904 (S11 "Layer row: EZ model", "Layer eye icon", "Layer swatch", "Reference opacity slider", Decisions 7 "Snap
  // on/off"): the reference mode's view state. The EZ model eye hides the model as a layout does (both must be off for
  // the model to show); a layer's eye hides its objects, snaps and hits; its colour; its snap; the reference opacity
  // (0..1). Layer settings hold for layers added later (a layout switch adds them again).
  setModelEye(on: boolean): void;
  setReferenceLayerShown(name: string, shown: boolean): void;
  setReferenceLayerColor(name: string, color: { r: number; g: number; b: number }): void;
  setReferenceLayerSnap(name: string, on: boolean): void;
  setReferenceOpacity(opacity: number): void;
  referenceLayerDrawn(name: string): {
    drawCalls: number;
    color: { r: number; g: number; b: number } | null;
    opacity: number;
  };
  // EZD-903 (S11 Decisions 2; vault/build/assumptions/EZD-903.md Settled "What two-point align is", "Floor"): where the
  // reference's file inches sit on the plan (null: not aligned), and the floor it draws on (null: any floor). The
  // drawing, its snaps and its hits follow the placement; on another floor it draws, snaps and hits nothing.
  setReferencePlacement(placement: ReferencePlacement | null): void;
  referencePlacement(): ReferencePlacement | null;
  setReferenceFloor(floorId: string | null): void;
  referenceOnFloor(): boolean;
  // EZD-903: the next canvas click picks one point instead of reaching the tool: on the reference (snapped to its
  // endpoints, line middles and lines; given in the file's inches) or on the model (snapped to the open floor's wall
  // corners, middles and faces; plan inches). The returned function cancels the pick.
  pickPoint(target: 'reference' | 'model', onPick: (p: Point) => void): () => void;
  // EZD-907: one press on the canvas, picked as pickPoint does: a click gives its point and null; a press dragged
  // past `dragPx` region pixels gives the press and lift points (the browser's click after the lift reaches no one).
  pickPress(
    target: 'reference' | 'model',
    dragPx: number,
    onPick: (a: Point, b: Point | null) => void,
  ): () => void;
  // EZD-903: the point a pick at this plan point gives (what pickPoint hands over).
  pickAt(target: 'reference' | 'model', model: Point): Point;
  // EZD-907 (S11 Tool: Pick): every canvas click's plan point, beside the tool that receives it (it takes nothing).
  onPlanClick(watch: (model: Point) => void): () => void;
  // EZD-907: the shown reference entity within `tolerancePx` of a plan point, its segments in the file's inches (as
  // pickPoint's reference points); null when the reference is not drawn here.
  referenceEntityAt(model: Point, tolerancePx: number): ReferenceEntityHit | null;
  // EZD-502: the surface drawn; `view` builds a ceiling surface's drawing (the lazy RCP module), null for Floor.
  setSurface(surface: PlanSurface, view: SurfaceViewBuilder | null): void;
  drawn(): {
    surface: PlanSurface;
    batches: Array<{ key: string; color: PlanBatch['color']; order: number }>;
  };
  // EZD-513: the text items drawn (dimension lengths, tags), with their object ids, for the test hook.
  drawnTexts(): Array<{ objectId: string; text: string }>;
  dispose(): void;
};

export type SurfaceViewBuilder = (
  floor: DrawingList | null,
  objects: Objects,
  surface: Exclude<PlanSurface, 'floor'>,
) => { list: DrawingList | null; batches: PlanBatch[] };

async function reportDefault(error: unknown): Promise<void> {
  const { captureBrowserError } = await import('../../lib/errors/capture');
  captureBrowserError(error, 'plan.canvas_start');
}

function unmountQuietly(root: RenderRoot): void {
  try {
    root.unmount();
  } catch {
    // The root is dropped either way.
  }
}

// Whether anything needs the plan details: an existing detail (EZD-743: or a duct run), or a room whose floor level or finish is set (only
// rooms have them; two rooms can only differ then).
function needsPlanDetails(objects: Objects): boolean {
  for (const v of objects.values()) {
    const a = (v.data as { attributes?: { floorLevel?: number; floorFinish?: string } }).attributes;
    if (
      // EZD-811: or a detail callout (drawn by the lazy plan details too).
      // EZD-662: or a valve.
      /^(hvac|duct_run|device|access|soffit|chase|detail_callout|valve)$/.test(v.type) ||
      a?.floorLevel ||
      a?.floorFinish
    )
      return true;
  }
  return false;
}

export function createPlanController(
  o: {
    store: Pick<ModelStore, 'getState' | 'subscribe'>;
    scale?: PlanScale;
    derived?: ModelDerived;
    phase?: PhaseFilter & {
      subscribe(listener: () => void): () => void;
      setEye?(status: ObjectStatus, on: boolean): void;
    };
    // EZD-6001 D-Wire: the floor the user chose; without it the lowest floor is drawn.
    floors?: FloorChoice;
  },
  deps: {
    createRoot: CreateRenderRoot;
    keys?: EventTarget;
    report?: (error: unknown) => void;
    createAtlas?: () => Promise<HTMLCanvasElement>;
  },
): PlanController {
  const report = deps.report ?? ((error: unknown) => void reportDefault(error));
  const scene = createPlanScene();
  const derived = o.derived ?? createModelDerived(o.store);
  let scale: PlanScale = o.scale ?? DEFAULT_PLAN_SCALE;
  const zoom100 = () => zoom100Ppi(scale);
  let view: PlanView = { x: 0, y: 0, ppi: zoom100() };
  let bounds: Bounds | null = null;
  let bufferUploads = 0;
  let canvasRect: ClientRect | null = null;
  let regionRect: ClientRect | null = null;
  let fitted = false;
  let root: RenderRoot | null = null;
  let ready = false;
  let shownScene: SceneView | null = null;
  let attachToken = 0;
  let input: PlanInput | null = null;
  let receiver: PlanPointerReceiver | null = null;
  const listeners: Array<{ fn: (view: PlanView) => void }> = [];
  const cursorListeners: Array<{ fn: (model: Point | null) => void }> = [];
  const spaceTapListeners: Array<{ fn: () => void }> = [];
  const contextMenuListeners: Array<{ fn: (screen: Point, client: Point) => boolean }> = [];
  let cursorScreen: Point | null = null;
  let list: DrawingList | null = null;
  // EZD-3116: each drawn object's box, worked out on first ask after a drawing list; and who hears a new list.
  let drawnBoxes: Map<string, Bounds> | null = null;
  const drawnListeners: Array<{ fn: () => void }> = [];
  let disposed = false;
  let atlasRequested = false;
  let atlasSet = false;
  let textFailed = false;
  const atlasFailedListeners: Array<{ fn: () => void }> = [];
  let glyphs = 0;
  let highlightUploads = 0;
  let mode: HoverMode = 'wall';
  let hoverScreen: Point | null = null;
  let hoveredId: string | null = null;
  let hoveredFromWall = false;
  let picker: HoverPicker | null = null;
  let bodyLookup: BodyLookup | null = null;
  let outlineLookup: OutlineLookup | null = null;
  let selectedIds: ReadonlySet<string> = new Set();
  let selectionUploads = 0;
  let underlayCorners: { x: number; y: number }[] | null = null;
  const hover = createHoverIndex();
  const NO_HIGHLIGHT = new Float32Array(0);

  const joined = (g: ObjectGeometry): Float32Array => {
    const out = new Float32Array(g.fill.length + g.body.length);
    out.set(g.fill, 0);
    out.set(g.body, g.fill.length);
    return out;
  };

  // The selection step: true when the selection drawing was created, replaced or removed, so a redraw is due.
  const selectionStep = (): boolean => {
    const uploaded = scene.setSelection(
      objectGeometry(list, selectedIds, bodyLookup, outlineLookup),
    );
    selectionUploads += uploaded;
    return uploaded > 0;
  };

  let surface: PlanSurface = 'floor';
  let surfaceView: SurfaceViewBuilder | null = null;
  let drawnBatches: PlanBatch[] = [];

  const phase = o.phase ?? null;
  const floorOf = (objects: Objects) => openFloorId(objects, chosenFloor(o.floors));
  // EZD-903: the placement and the floor the reference draws on.
  let referencePlacement: ReferencePlacement | null = null;
  let referenceFloor: string | null = null;
  let referenceFloorOn = true;
  // EZD-903: the reference draws only on its floor (any floor when it has none).
  const applyReferenceFloor = (objects: Objects) => {
    const open = floorOf(objects);
    const on =
      referenceFloor === null ||
      (open !== null && open.toLowerCase() === referenceFloor.toLowerCase());
    if (on === referenceFloorOn) return;
    referenceFloorOn = on;
    scene.setReferenceShown(referenceShown && on);
    if (!on) setNotice(false);
  };
  const rebuild = (): number => {
    const details = planDetails.peek();
    if (!details && needsPlanDetails(o.store.getState().objects))
      planDetails.load().then(
        () => disposed || refreshAll(),
        () => {},
      );
    const objects = o.store.getState().objects;
    applyReferenceFloor(objects);
    const floor = planDrawingList(
      objects,
      {
        roomAreaSqFt: derived.roomAreaSqFt,
        annotation: planAnnotation(scale),
        roomBox: (id) => derived.get(ROOM_INSIDE_BOX, id),
        floorBox: (lvl) => derived.get(FLOOR_WALL_BOX, lvl),
        // EZD-603: the left panel's Height notes switch. EZD-604: the circuits, with the chosen circuit and the
        // Home runs chip.
        extraItems: details
          ? (objs, lvl, pt) => [
              ...details.planDetailItems(objs, lvl, pt, {
                heightNotes: heightNotesShown.get(),
                circuits: { all: objects, ...circuitView.get() },
              }),
              // EZD-662: the valves, at the plan's annotation scale.
              ...details.valvePlanItems(objs, planAnnotation(scale)),
            ]
          : undefined,
      },
      phase,
      chosenFloor(o.floors),
    );
    derived.prune();
    bounds = drawingBounds(floor);
    let batches: PlanBatch[];
    if (surface === 'floor' || surfaceView === null) {
      list = floor;
      batches = buildPlanBatches(floor);
    } else {
      const v = surfaceView(floor, objects, surface);
      list = v.list;
      batches = v.batches;
    }
    drawnBatches = batches;
    drawnBoxes = null;
    const before = scene.objectCount();
    const uploaded = scene.setBatches(batches);
    bufferUploads += uploaded;
    for (const l of [...drawnListeners]) l.fn();
    return uploaded > 0 || scene.objectCount() !== before ? 1 : 0;
  };
  let shownFloor = floorOf(o.store.getState().objects);
  hover.sync(o.store.getState().objects, shownFloor, [], phase);
  rebuild();

  const tolerance = () => HOVER_CAPTURE_PX / view.ppi;

  const updateHover = (force: boolean): boolean => {
    let id: string | null = null;
    let fromWall = false;
    if (mode !== 'off' && hoverScreen !== null && !scene.modelHidden()) {
      if (mode === 'select' && picker !== null) {
        id = picker(hoverScreen);
      } else {
        id = pickWall(hover.index, regionToModel(view, hoverScreen), tolerance());
        fromWall = true;
      }
    }
    hoveredFromWall = fromWall;
    if (id === hoveredId && !force) return false;
    const changed = id !== hoveredId;
    hoveredId = id;
    let uploaded: number;
    if (id === null) {
      uploaded = scene.setHighlight(NO_HIGHLIGHT);
    } else {
      const g = objectGeometry(list, new Set([id.toLowerCase()]), bodyLookup, outlineLookup);
      uploaded = scene.setHighlight(joined(g), g.segments);
    }
    highlightUploads += uploaded;
    return changed || uploaded > 0;
  };

  // The text step: true when the text mesh was uploaded or removed, so a redraw is due.
  const textStep = (): boolean => {
    const batch = layoutText(list);
    const u = scene.setText(batch);
    bufferUploads += u;
    const removed = glyphs > 0 && batch.glyphs === 0;
    glyphs = batch.glyphs;
    return u === 1 || removed;
  };

  const regionSize = (): Size | null =>
    regionRect !== null && regionRect.width > 0 && regionRect.height > 0
      ? { width: regionRect.width, height: regionRect.height }
      : null;

  const updateCamera = () => {
    if (root === null || !ready || canvasRect === null || regionRect === null) return;
    const offset = { x: regionRect.left - canvasRect.left, y: regionRect.top - canvasRect.top };
    root.setCamera(
      cameraFrame(view, { width: canvasRect.width, height: canvasRect.height }, offset),
    );
    const origin = regionToModel(view, { x: -offset.x, y: -offset.y });
    scene.setGrid({
      originX: origin.x,
      originY: origin.y,
      ppi: view.ppi,
      stepIn: gridStepIn(view.ppi),
    });
  };

  const redraw = () => {
    if (root !== null && ready) root.invalidate();
  };

  // EZD-901b: reference text and hatch lines follow the zoom; only a crossing of the threshold changes anything.
  let referenceLayers = 0;
  // EZD-902: the reference snap index, its eye and the read-only notice. EZD-2227: the index is made by the reference
  // module (reference-index-slot.ts) when a reference is first placed or drawn; null before.
  let referenceIndex: ReferenceSnapIndex | null = null;
  let referencePlaced = false;
  let referenceShown = true;
  let referenceNotice = false;
  // EZD-904: the layout's hiding of the model (EZD-905) and the EZ model eye, and the layers whose snap is off.
  let layoutHidden = false;
  let modelEyeOff = false;
  const snapOff = new Set<string>();
  const applyModelHidden = () => {
    const hidden = layoutHidden || modelEyeOff;
    if (disposed || hidden === scene.modelHidden()) return;
    scene.setModelHidden(hidden);
    updateHover(true);
    redraw();
  };
  const noticeListeners = new Set<() => void>();
  const setNotice = (shown: boolean) => {
    if (shown === referenceNotice) return;
    referenceNotice = shown;
    for (const l of [...noticeListeners]) l();
  };
  const referenceLive = () =>
    referencePlaced &&
    referenceShown &&
    referenceFloorOn &&
    !layoutHidden &&
    (referenceIndex?.layerCount() ?? 0) > 0;
  // The snap index as the plan sees it: the cursor goes into the file's inches and the snaps come back placed (a rigid
  // move keeps every distance, so radius and tolerance hold).
  // EZD-912: the index's other methods pass through as they are (they close over its state, not `this`), which keeps
  // this wrapper small in the editor's first download.
  const placedIndexOf = (referenceIndex: ReferenceSnapIndex): ReferenceSnapIndex => ({
    ...referenceIndex,
    // placeReferencePoint and unplaceReferencePoint pass a point through when there is no placement.
    candidates(cursor, radius, kinds) {
      const r = referenceIndex.candidates(unplaceReferencePoint(referencePlacement, cursor), radius, kinds);
      const back = (k: (typeof r)['endpoint']) =>
        k === null ? null : { point: placeReferencePoint(referencePlacement, k.point), dist: k.dist };
      return { endpoint: back(r.endpoint), midpoint: back(r.midpoint), nearest: back(r.nearest) };
    },
    hit: (p, tolerance) =>
      referenceIndex.hit(unplaceReferencePoint(referencePlacement, p), tolerance),
    entityAt(p, tolerance) {
      const e = referenceIndex.entityAt(unplaceReferencePoint(referencePlacement, p), tolerance);
      if (e === null) return e;
      const segments: number[] = [];
      for (let i = 0; i < e.segments.length; i += 2) {
        const q = placeReferencePoint(referencePlacement, { x: e.segments[i]!, y: e.segments[i + 1]! });
        segments.push(q.x, q.y);
      }
      return { ...e, segments };
    },
    // EZD-912: the layers as the file has them, with the placement, so the caller clips in the file's inches.
    shownLayers: () => ({ ...referenceIndex.shownLayers!(), placement: referencePlacement }),
  });
  let placedReferenceIndex: ReferenceSnapIndex | null = null;
  // The index, made on first want (null before the reference module has loaded: then nothing is drawn either).
  const indexNow = (): ReferenceSnapIndex | null => {
    if (referenceIndex === null) {
      referenceIndex = newReferenceIndex();
      if (referenceIndex !== null) placedReferenceIndex = placedIndexOf(referenceIndex);
    }
    return referenceIndex;
  };
  // EZD-903: a click that picks an alignment point, in place of the tool's receiver.
  let picking: PlanPointerReceiver | null = null;
  // EZD-907: after a dragged pickPress, the click the browser sends after the lift is dropped (a new press clears it).
  let dropClick = false;
  // EZD-907: watchers of every canvas click (plan inches), beside whatever receives it.
  const clickWatchers = new Set<(model: Point) => void>();
  const referenceDetail = () =>
    zoomPercent(view.ppi, zoom100()) >= REFERENCE_DETAIL_MIN_ZOOM_PERCENT;
  const referenceDetailStep = () => {
    if (referenceLayers > 0) scene.setReferenceDetail(referenceDetail());
  };
  // EZD-2050: while the zoom moves the reference cache is stretched; once it stops the layers are drawn again,
  // in one more frame only when the cache was drawn at another scale. No reference, no timer and no frame.
  let zoomSettle: ReturnType<typeof setTimeout> | null = null;
  const referenceZoomStep = () => {
    if (referenceLayers === 0) return;
    scene.setReferenceZooming(true);
    if (zoomSettle !== null) clearTimeout(zoomSettle);
    zoomSettle = setTimeout(() => {
      zoomSettle = null;
      if (disposed) return;
      if (scene.setReferenceZooming(false)) redraw();
    }, REFERENCE_ZOOM_SETTLE_MS);
  };

  const setView = (next: PlanView) => {
    if (!Number.isFinite(next.x) || !Number.isFinite(next.y) || !Number.isFinite(next.ppi)) return;
    const ppi = clampPpi(next.ppi, zoom100());
    if (next.x === view.x && next.y === view.y && ppi === view.ppi) return;
    const zoomed = ppi !== view.ppi;
    view = { x: next.x, y: next.y, ppi };
    referenceDetailStep();
    if (zoomed) referenceZoomStep();
    updateCamera();
    updateHover(false);
    redraw();
    for (const l of [...listeners]) l.fn({ ...view });
    if (cursorScreen !== null) emitCursor();
  };

  const emitCursor = () => {
    const model = cursorScreen === null ? null : regionToModel(view, cursorScreen);
    for (const l of [...cursorListeners]) l.fn(model === null ? null : { ...model });
  };

  // The view at `ppi` with the model point under the region centre kept; null without a region size.
  const aboutCentre = (ppi: number): PlanView | null => {
    const size = regionSize();
    if (size === null) return null;
    const c = { x: size.width / 2, y: size.height / 2 };
    const anchor = regionToModel(view, c);
    return { x: anchor.x - c.x / ppi, y: anchor.y + c.y / ppi, ppi };
  };

  const unsubscribe = o.store.subscribe((state, prev) => {
    if (state.objects === prev.objects) return;
    shownFloor = floorOf(state.objects);
    hover.sync(state.objects, shownFloor, state.lastChangedIds, phase);
    const rebuilt = rebuild() > 0;
    const selected = selectedIds.size > 0 ? selectionStep() : false;
    const texted = atlasSet ? textStep() : false;
    const hovered = hoveredId !== null ? hoveredId.toLowerCase() : null;
    const force =
      hovered !== null && state.lastChangedIds.some((id) => id.toLowerCase() === hovered);
    const hoverChanged = updateHover(force);
    if (rebuilt || selected || texted || hoverChanged) redraw();
  });

  // A View or eye change: one rebuild, the hover index in full (its filter version changed), then one redraw.
  const refreshAll = () => {
    const objects = o.store.getState().objects;
    shownFloor = floorOf(objects);
    hover.sync(objects, shownFloor, [], phase);
    const rebuilt = rebuild() > 0;
    const selected = selectedIds.size > 0 ? selectionStep() : false;
    const texted = atlasSet ? textStep() : false;
    const hoverChanged = updateHover(true);
    if (rebuilt || selected || texted || hoverChanged) redraw();
  };
  const unsubscribePhase =
    phase === null
      ? () => {}
      : phase.subscribe(() => {
          if (disposed) return;
          refreshAll();
        });

  // EZD-6001 D-Wire: a switch to another floor redraws as a View change does.
  const unsubscribeFloors =
    o.floors === undefined
      ? () => {}
      : o.floors.subscribe(() => {
          if (disposed) return;
          const next = floorOf(o.store.getState().objects);
          if (next === shownFloor) return;
          refreshAll();
        });

  // EZD-603: the left panel's Height notes switch redraws as a View change does.
  const unsubscribeHeightNotes = heightNotesShown.subscribe(() => {
    if (disposed) return;
    refreshAll();
  });
  // EZD-604: so do the circuit chosen in the electrical left panel and its Home runs chip.
  const unsubscribeCircuitView = circuitView.subscribe(() => {
    if (disposed) return;
    refreshAll();
  });

  const zoomBy = (factor: number) => {
    const size = regionSize();
    if (size === null) return;
    if (clampPpi(view.ppi * factor, zoom100()) === view.ppi) return;
    setView(zoomAt(view, { x: size.width / 2, y: size.height / 2 }, factor, zoom100()));
  };

  const handle: PlanCanvasHandle = {
    getCursor: () => input?.getCursor() ?? null,
    getPixelsPerInch: () => view.ppi,
    getView: () => ({ ...view }),
    setView,
    fit() {
      const size = regionSize();
      if (size !== null) setView(fitView(bounds, size, zoom100()));
    },
    modelToScreen: (p) => modelToRegion(view, p),
    screenToModel: (p) => regionToModel(view, p),
    // EZD-217 Build step 5 (Decided "getViewCenter"): the model point at the region centre.
    getViewCenter() {
      const size = regionSize();
      return size === null ? null : regionToModel(view, { x: size.width / 2, y: size.height / 2 });
    },
    onCameraChange(fn) {
      const entry = { fn };
      listeners.push(entry);
      return () => {
        const i = listeners.indexOf(entry);
        if (i >= 0) listeners.splice(i, 1);
      };
    },
    referenceSnap: () => (referenceLive() ? placedReferenceIndex : null),
    referenceAt: (model, toleranceIn) =>
      referenceLive() && placedReferenceIndex?.hit(model, toleranceIn) === true,
    onContextMenu(fn) {
      const entry = { fn };
      contextMenuListeners.push(entry);
      return () => {
        const i = contextMenuListeners.indexOf(entry);
        if (i >= 0) contextMenuListeners.splice(i, 1);
      };
    },
    onSpaceTap(fn) {
      const entry = { fn };
      spaceTapListeners.push(entry);
      return () => {
        const i = spaceTapListeners.indexOf(entry);
        if (i >= 0) spaceTapListeners.splice(i, 1);
      };
    },
    setPointerReceiver(next) {
      receiver = next;
    },
    zoomIn: () => zoomBy(ZOOM_STEP_FACTOR),
    zoomOut: () => zoomBy(1 / ZOOM_STEP_FACTOR),
    showObject(id) {
      // EZD-214: Show on an object the phase view hides turns its status's eye on first (an eye override).
      const value = [...o.store.getState().objects].find(
        ([k]) => k.toLowerCase() === id.toLowerCase(),
      );
      const status = value?.[1].data.status;
      if (
        phase !== null &&
        phase.setEye !== undefined &&
        (status === 'existing' || status === 'demo' || status === 'new') &&
        !phase.shown(status)
      )
        phase.setEye(status, true);
      if (list === null) return false;
      const want = id.toLowerCase();
      const objectBounds = drawingBounds({
        ...list,
        items: list.items.filter((i) => i.objectId.toLowerCase() === want),
      });
      const size = regionSize();
      if (objectBounds === null || size === null) return false;
      setView(fitView(objectBounds, size, zoom100()));
      return true;
    },
    drawnBounds(id) {
      if (list === null) return null;
      if (drawnBoxes === null) {
        const byId = new Map<string, DrawingList['items']>();
        for (const item of list.items) {
          const k = item.objectId.toLowerCase();
          const items = byId.get(k);
          if (items === undefined) byId.set(k, [item]);
          else items.push(item);
        }
        const boxes = new Map<string, Bounds>();
        for (const [k, items] of byId) {
          const b = drawingBounds({ ...list, items });
          if (b !== null) boxes.set(k, b);
        }
        drawnBoxes = boxes;
      }
      return drawnBoxes.get(id.toLowerCase()) ?? null;
    },
    onDrawn(fn) {
      const entry = { fn };
      drawnListeners.push(entry);
      return () => {
        const i = drawnListeners.indexOf(entry);
        if (i >= 0) drawnListeners.splice(i, 1);
      };
    },
    setHoverMode(next) {
      if ((next !== 'wall' && next !== 'select' && next !== 'off') || next === mode) return;
      mode = next;
      if (updateHover(false)) redraw();
    },
    getHoveredWallId: () => (hoveredFromWall ? hoveredId : null),
    wallAt(screen) {
      if (!Number.isFinite(screen.x) || !Number.isFinite(screen.y)) return null;
      return pickWall(hover.index, regionToModel(view, screen), tolerance());
    },
    setHoverPicker(next) {
      picker = next;
      if (updateHover(false)) redraw();
    },
    setBodyLookup(next) {
      bodyLookup = next;
      const selected = selectionStep();
      const hoverChanged = updateHover(true);
      if (selected || hoverChanged) redraw();
    },
    setOutlineLookup(next) {
      outlineLookup = next;
      const selected = selectionStep();
      const hoverChanged = updateHover(true);
      if (selected || hoverChanged) redraw();
    },
    setSelectedIds(ids) {
      selectedIds = new Set(ids.map((id) => id.toLowerCase()));
      const selected = selectionStep();
      const hoverChanged = updateHover(true);
      if (selected || hoverChanged) redraw();
    },
    getHoveredId: () => hoveredId,
    getScale: () => scale,
    setScale(next) {
      if (!isPlanScale(next) || next === scale) return;
      const ppi = (view.ppi / zoom100()) * zoom100Ppi(next);
      scale = next;
      setView(aboutCentre(ppi) ?? { x: view.x, y: view.y, ppi });
      // EZD-216: paper-size text is a new model size at the new scale.
      refreshAll();
    },
    getZoomPercent: () => zoomPercent(view.ppi, zoom100()),
    setZoomPercent(percent) {
      if (!Number.isFinite(percent)) return;
      const p = Math.min(MAX_ZOOM_PERCENT, Math.max(MIN_ZOOM_PERCENT, percent));
      const ppi = clampPpi((zoom100() * p) / 100, zoom100());
      if (ppi === view.ppi) return;
      const next = aboutCentre(ppi);
      if (next !== null) setView(next);
    },
    cornerConflictAt(model) {
      return cornerConflictMarkerAt(list, model, tolerance()) !== null;
    },
    onCursorChange(fn) {
      const entry = { fn };
      cursorListeners.push(entry);
      return () => {
        const i = cursorListeners.indexOf(entry);
        if (i >= 0) cursorListeners.splice(i, 1);
      };
    },
  };

  const requestAtlas = (createAtlas: () => Promise<HTMLCanvasElement>) => {
    atlasRequested = true;
    createAtlas().then(
      (canvas) => {
        if (disposed) return;
        scene.setAtlas(canvas);
        atlasSet = true;
        if (textStep()) redraw();
      },
      (error: unknown) => {
        report(new Error('plan.glyph_atlas', { cause: error }));
        if (disposed) return;
        textFailed = true;
        for (const l of [...atlasFailedListeners]) l.fn();
      },
    );
  };

  // EZD-903: the point a pick gives: snapped to the reference (in its file's inches) or to the open floor's walls.
  const pickAt = (target: 'reference' | 'model', model: Point): Point => {
    const settings = {
      endpoints: true,
      midpoints: true,
      faces: true,
      angles: false,
      increment: false,
      incrementIn: 1,
    };
    const r = snapPoint(target === 'reference' ? createWallSnapIndex([]) : hover.index, {
      cursor: model,
      pixelsPerInch: view.ppi,
      anchor: null,
      referenceDirection: null,
      settings,
      reference: target === 'reference' && referenceLive() ? placedReferenceIndex : null,
    });
    return target === 'reference'
      ? unplaceReferencePoint(referencePlacement, r.point)
      : { x: r.point.x, y: r.point.y };
  };

  const detachCanvas = () => {
    attachToken += 1;
    if (root !== null && ready) unmountQuietly(root);
    if (ready) root = null;
    ready = false;
  };

  return {
    handle,
    async attachCanvas(canvas) {
      detachCanvas();
      const token = attachToken;
      const created = deps.createRoot(canvas, scene);
      root = created;
      const size = canvasRect
        ? { width: canvasRect.width, height: canvasRect.height }
        : { width: 0, height: 0 };
      try {
        await created.start(size);
      } catch (error) {
        unmountQuietly(created);
        if (root === created) root = null;
        if (token !== attachToken) return 'detached';
        report(error);
        return 'failed';
      }
      if (token !== attachToken) {
        unmountQuietly(created);
        if (root === created) root = null;
        return 'detached';
      }
      ready = true;
      // A size that changed while start was pending reaches the renderer now.
      if (
        canvasRect !== null &&
        (canvasRect.width !== size.width || canvasRect.height !== size.height)
      ) {
        created.resize({ width: canvasRect.width, height: canvasRect.height });
      }
      if (shownScene !== null) created.setScene?.(shownScene);
      updateCamera();
      redraw();
      if (!atlasRequested && deps.createAtlas !== undefined) requestAtlas(deps.createAtlas);
      return 'ready';
    },
    detachCanvas,
    attachSurface(surface) {
      input?.dispose();
      input = null;
      if (surface === null) return;
      input = createPlanInput({
        surface,
        keys: deps.keys ?? window,
        getView: () => view,
        setView,
        getReceiver: () => {
          const r = picking ?? (scene.modelHidden() ? null : receiver);
          if (r === null) {
            dropClick = false;
            return null;
          }
          if (!dropClick && clickWatchers.size === 0) return r;
          return (e) => {
            if (dropClick && (e.kind === 'click' || e.kind === 'down')) {
              dropClick = false;
              if (e.kind === 'click') return;
            }
            if (e.kind === 'click') for (const w of [...clickWatchers]) w(e.model);
            r(e);
          };
        },
        onHover(screen) {
          hoverScreen = screen;
          if (updateHover(false)) redraw();
        },
        getZoom100: zoom100,
        onCursor(screen) {
          cursorScreen = screen;
          emitCursor();
        },
        onSpaceTap() {
          for (const l of [...spaceTapListeners]) l.fn();
        },
        onContextMenu(screen, client) {
          if (scene.modelHidden()) return false;
          let opened = false;
          for (const l of [...contextMenuListeners]) opened = l.fn(screen, client) || opened;
          return opened;
        },
      });
    },
    setCanvasRect(rect) {
      const resized =
        canvasRect === null || canvasRect.width !== rect.width || canvasRect.height !== rect.height;
      canvasRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      if (root === null || !ready) return;
      if (resized) root.resize({ width: rect.width, height: rect.height });
      updateCamera();
      redraw();
    },
    setRegionRect(rect) {
      regionRect = { left: rect.left, top: rect.top, width: rect.width, height: rect.height };
      const size = regionSize();
      if (!fitted && size !== null) {
        fitted = true;
        setView(fitView(bounds, size, zoom100()));
        return;
      }
      updateCamera();
      redraw();
    },
    atlasFailed: () => textFailed,
    subscribeAtlasFailed(fn) {
      const entry = { fn };
      atlasFailedListeners.push(entry);
      return () => {
        const i = atlasFailedListeners.indexOf(entry);
        if (i >= 0) atlasFailedListeners.splice(i, 1);
      };
    },
    setUnderlay(u) {
      if (disposed) return;
      scene.setUnderlay(u);
      underlayCorners = u === null ? null : u.corners.map((c) => ({ x: c.x, y: c.y }));
      // An empty plan shows the whole page, so tracing can start (fit as Fit does, on the page instead).
      const size = regionSize();
      if (u !== null && bounds === null && size !== null) {
        const xs = u.corners.map((c) => c.x);
        const ys = u.corners.map((c) => c.y);
        setView(
          fitView(
            {
              minX: Math.min(...xs),
              minY: Math.min(...ys),
              maxX: Math.max(...xs),
              maxY: Math.max(...ys),
            },
            size,
            zoom100(),
          ),
        );
      }
      redraw();
    },
    underlay: () => (underlayCorners === null ? null : underlayCorners.map((c) => ({ ...c }))),
    setReference(origin) {
      if (disposed) return;
      scene.setReferenceOrigin(origin);
      referenceLayers = 0;
      referenceIndex?.clear();
      referencePlaced = origin !== null;
      if (origin !== null) indexNow()?.setOrigin(origin);
      else setNotice(false);
      redraw();
    },
    addReferenceLayer(layer) {
      if (disposed) return;
      scene.setReferenceDetail(referenceDetail());
      scene.addReferenceLayer(layer);
      const index = layer.snap === undefined ? null : indexNow();
      if (layer.snap !== undefined && index !== null) {
        index.addLayer(layer.name, layer.snap);
        index.setLayerSnap(layer.name, !snapOff.has(layer.name));
      }
      referenceLayers += 1;
      redraw();
    },
    setReferenceShown(shown) {
      if (disposed || shown === referenceShown) return;
      referenceShown = shown;
      scene.setReferenceShown(shown && referenceFloorOn);
      if (!shown) setNotice(false);
      redraw();
    },
    referenceNotice: () => referenceNotice,
    setReferenceNotice: (shown) => setNotice(shown && referenceLive()),
    subscribeReferenceNotice(listener) {
      noticeListeners.add(listener);
      return () => noticeListeners.delete(listener);
    },
    setModelHidden(hidden) {
      layoutHidden = hidden;
      applyModelHidden();
    },
    setModelEye(on) {
      modelEyeOff = !on;
      applyModelHidden();
    },
    setReferenceLayerShown(name, shown) {
      if (disposed) return;
      scene.setReferenceLayerShown(name, shown);
      indexNow()?.setLayerShown(name, shown); // EZD-904: kept for a layer added later
      if (!shown) setNotice(false);
      redraw();
    },
    setReferenceLayerColor(name, color) {
      if (disposed) return;
      scene.setReferenceLayerColor(name, color);
      redraw();
    },
    setReferenceLayerSnap(name, on) {
      if (on) snapOff.delete(name);
      else snapOff.add(name);
      referenceIndex?.setLayerSnap(name, on);
    },
    setReferenceOpacity(opacity) {
      if (disposed) return;
      scene.setReferenceOpacity(opacity);
      redraw();
    },
    referenceLayerDrawn: (name) => ({
      ...scene.referenceLayerDrawn(name),
      opacity: scene.referenceOpacity(),
    }),
    setReferencePlacement(placement) {
      if (disposed) return;
      referencePlacement =
        placement === null
          ? null
          : { x: placement.x, y: placement.y, rotationDeg: placement.rotationDeg };
      scene.setReferencePlacement(referencePlacement);
      redraw();
    },
    referencePlacement: () => (referencePlacement === null ? null : { ...referencePlacement }),
    setReferenceFloor(floorId) {
      if (disposed) return;
      referenceFloor = floorId;
      applyReferenceFloor(o.store.getState().objects);
      redraw();
    },
    referenceOnFloor: () => referenceFloorOn,
    pickAt,
    pickPoint(target, onPick) {
      const mine: PlanPointerReceiver = (e) => {
        if (e.kind !== 'click' || picking !== mine) return;
        picking = null;
        onPick(pickAt(target, e.model));
      };
      picking = mine;
      return () => {
        if (picking === mine) picking = null;
      };
    },
    onPlanClick(watch) {
      clickWatchers.add(watch);
      return () => clickWatchers.delete(watch);
    },
    referenceEntityAt(model, tolerancePx) {
      if (!referenceLive() || !(view.ppi > 0) || referenceIndex === null) return null;
      return referenceIndex.entityAt(
        unplaceReferencePoint(referencePlacement, model),
        tolerancePx / view.ppi,
      );
    },
    pickPress(target, dragPx, onPick) {
      let press: { screen: Point; model: Point } | null = null;
      const mine: PlanPointerReceiver = (e) => {
        if (picking !== mine) return;
        if (e.kind === 'down') press = { screen: e.screen, model: e.model };
        else if (e.kind === 'cancel') press = null;
        else if (e.kind === 'up' && press !== null) {
          const p = press;
          press = null;
          if (Math.hypot(e.screen.x - p.screen.x, e.screen.y - p.screen.y) >= dragPx) {
            picking = null;
            dropClick = true;
            onPick(pickAt(target, p.model), pickAt(target, e.model));
          }
        } else if (e.kind === 'click') {
          picking = null;
          onPick(pickAt(target, e.model), null);
        }
      };
      picking = mine;
      return () => {
        if (picking === mine) picking = null;
      };
    },
    referenceStats: () => ({
      layers: referenceLayers,
      drawCalls: scene.referenceDrawCalls(),
      detail: referenceDetail(),
    }),
    setSurface(next, build) {
      const view = next === 'floor' ? null : build;
      if (next === surface && view === surfaceView) return;
      surface = next;
      surfaceView = view;
      if (!disposed) refreshAll();
    },
    drawn: () => ({
      surface: surfaceView === null ? 'floor' : surface,
      batches: drawnBatches.map((b) => ({ key: b.key, color: { ...b.color }, order: b.order })),
    }),
    drawnTexts: () =>
      (list?.items ?? []).flatMap((i) =>
        i.kind === 'text' ? [{ objectId: i.objectId, text: i.text }] : [],
      ),
    derivedStats: () => derived.stats(),
    stats() {
      const s = root !== null && ready ? root.stats() : { frames: 0, drawCalls: 0 };
      return {
        frames: s.frames,
        drawCalls: s.drawCalls,
        bufferUploads,
        glyphs,
        highlightUploads,
        selectionUploads,
      };
    },
    showScene(view) {
      if (view === shownScene) return;
      shownScene = view;
      if (root === null || !ready) return;
      root.setScene?.(view);
      if (view === null) {
        updateCamera();
        redraw();
      }
    },
    // The root draws nothing (null) before it starts and after it unmounts.
    renderOffscreen: (object, camera, width, height) =>
      root?.renderOffscreen?.(object, camera, width, height) ?? null,
    async captureThumbnail() {
      // EZD-1001a: the thumbnail is of the plan; none is taken while the 3D scene is drawn.
      if (root === null || !ready || shownScene !== null) return null;
      // Loaded on first use so the thumbnail rules stay out of the editor's first download (500,000 byte budget).
      const { thumbnailSource } = await import('../../lib/thumbnail/thumbnail');
      if (root === null || !ready) return null;
      const source = thumbnailSource(canvasRect, regionRect);
      if (source === null || scene.objectCount() === 0) return null;
      return root.captureFrame(source);
    },
    dispose() {
      disposed = true;
      if (zoomSettle !== null) clearTimeout(zoomSettle);
      zoomSettle = null;
      noticeListeners.clear();
      referenceIndex?.clear();
      unsubscribe();
      unsubscribePhase();
      unsubscribeFloors();
      unsubscribeHeightNotes();
      unsubscribeCircuitView();
      input?.dispose();
      input = null;
      detachCanvas();
      listeners.length = 0;
      cursorListeners.length = 0;
      atlasFailedListeners.length = 0;
      spaceTapListeners.length = 0;
      drawnListeners.length = 0;
      scene.dispose();
    },
  };
}
