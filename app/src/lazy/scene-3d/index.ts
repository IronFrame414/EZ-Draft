// EZD-1001a (11 rule 7 "The 3D scene ... separate chunks"; ARCH Entry points and lazy modules `scene-3d/`): the
// perspective 3D scene and its meshes, loaded through lazyModule in ProjectEditor.tsx on the first press of the 3D
// tab. Only files in this folder build 3D meshes.
// EZD-1001c: the scene the editor makes reads its finishes from the catalog (finishes.ts) unless it is given another
// source.
// EZD-1005: the project's scan link becomes the Scan mesh row's reader.
// EZD-1006: `createViews3d` makes the project's saved views for a scene: the list from the camera-views route, and
// the thumbnail of the scene's next frame, 320 px wide, encoded to WebP by the plan thumbnail's worker (EZD-224b).
import { encodeThumbnail } from '../../editor/thumbnail/encode-client';
import { catalogFinishes } from './finishes';
import { projectSelections } from './selection-materials';
import { loadScanMesh } from './scan-mesh';
import { createSavedViews, readViewThumb, type SavedViews } from './saved-views';
import { memoryGuardFor, type GuardedPlan } from './memory';
import { modelLayersFor, type ModelLayerState } from '../../editor/layers/model-layer-state';
import { createScene3d as createScene, type LighterSource, type Scene3d } from './scene';
import { createInspectorPreview, type PreviewDraw } from './preview';
import { previewLink } from '../../editor/inspector/preview-3d';
import type { FeaturePage } from '../../editor/shared/feature-page';
import { createSelectionPick3d, type Pick3d, type PickSelection } from './pick-3d';
import type { RailScreen } from '../../editor/tools/DrawingRail';
import { rail3d } from './rail-3d';
import { createPlaceTool3d, type PlaceTool3d } from './place-tool-3d';
import type { ModelStore } from '../../editor/model/model-store';
import { createOptionView, type OptionView } from './option-view';
import { createOptionCosts, type OptionCosts } from './option-costs';
import { currentOption, optionRequest } from '../../editor/ceiling/make-options';
import { renderRequest } from './render-request';
import { decidedStatuses, optionStatuses } from '../../lib/sends/composer';
import { checkMarkerTargets } from '../../editor/plan/check-markers';

export type {
  DisplayMode,
  Finish3d,
  FinishSource,
  LighterSource,
  Scene3d,
  Scene3dStats,
} from './scene';
// EZD-1004: the section plane's state, as the 3D dev hook reports it.
export type { SectionState } from './section';
export { Scene3dOverlay } from './Scene3dOverlay';
// EZD-1007: the 3D inspector's Finish section, and the session's pick.
export { FinishPanel3d, Inspector3d } from './Finish3d';
export { Part3d } from './Part3d';
export type { Pick3d, Pick3dState } from './pick-3d';
export type { Picked3d, PickSurface } from './scene';
// EZD-1015: Plan's inline error while the shared canvas's context is lost.
export { PlanLost } from './PlanContextLost';
// EZD-1005: the 3D left panel's Layers rows, and the reader of the project's scan mesh for the Scan mesh row.
export { Layers3d, Panel3d } from './Layers3d';
export type { LayerId, LayerState } from './layers';
// EZD-1002: the camera's state, as the 3D dev hook reports it.
export type { CameraState, CubeView, Projection } from './navigation';
export type { SavedView, SavedViews } from './saved-views';
// EZD-1106: what the Render tab's Model view and Current 3D camera use (lazy/render-setup loads this module by import()
// once the scene is made): the 3D pointer surface, the camera as a view keeps it, its mode line and the 3D rail's tools.
export { Navigation3d } from './Navigation3d';
export { modeLineOf, viewCameraOf } from './saved-views';
export { RAIL_3D_TOOLS } from './rail-3d';
// EZD-1013: what the phone 3D viewer (lazy/phone-3d, which loads this module by import()) draws over its viewport:
// the Measure overlay and the saved views list for its bottom sheet.
export { Measure3d } from './Measure3d';
export { SavedViewsList } from './SavedViews';
// EZD-1019: View in AR, for the phone 3D viewer's tool column (lazy/ar-view, loaded by import() where AR Quick Look is).
export { LazyViewInAr } from './Toolbar3d';
// EZD-1118: what Render A/B/C and the iPad Fast render button ask of the Render setup (render-request.ts).
export { renderRequest } from './render-request';
export type { RenderRequest, RenderRequestOption } from './render-request';

type SceneInput = Parameters<typeof createScene>[0];

// The editor entry hands over its controllers and the scan link as they are (the entry's size, EZD-423): the scene
// reads the routed store, the phase and the floors from them here.
// EZD-1015: `memory` is the session's memory guard (memory.ts), which holds the lighter mode.
export function createScene3d(
  c: {
    readonly routed: SceneInput['store'];
    readonly phase: SceneInput['phase'];
    // EZD-1022: the editor's floor view, which a 3D pick on another floor opens.
    readonly floors:
      (NonNullable<SceneInput['floors']> & { setOpenFloor?(id: string | null): void }) | undefined;
  },
  scanUrl?: string | null,
  memory?: LighterSource | null,
  // EZD-3042: the session's shared model layer state (editor/layers/model-layer-state.ts).
  modelLayers?: ModelLayerState,
  // EZD-3133: the project whose selections the scene draws with finishes on; without it none is drawn.
  projectId?: string | null,
): Scene3d {
  return createScene({
    store: c.routed,
    phase: c.phase,
    floors: c.floors,
    finishes: catalogFinishes(),
    selections: projectId == null ? null : projectSelections(projectId),
    scan: scanUrl == null ? null : () => loadScanMesh(scanUrl),
    memory: memory ?? null,
    ...(modelLayers === undefined ? {} : { modelLayers }),
  });
}

export function createViews3d(scene: Scene3d, projectId: string): SavedViews {
  return createSavedViews({
    projectId,
    navigation: scene.navigation,
    capture: async () => {
      const image = await scene.afterFrame(readViewThumb);
      const encoded = await encodeThumbnail(image);
      return encoded?.bytes ?? null;
    },
  });
}

// EZD-1015: what the 3D feature keeps for the editor (features/scene-3d.tsx): the scene and its saved views once 3D
// was pressed, and whether the shared canvas's context is lost.
export type Scene3dOwn = {
  readonly scene: Scene3d | null;
  readonly views?: SavedViews | null;
  readonly lost?: boolean;
  // EZD-1007: what is picked in the scene.
  readonly pick?: Pick3d | null;
  // EZD-1007: whether something is picked now (the inspector place follows it).
  readonly picked?: boolean;
  // EZD-1008: the standard rail's use on the 3D screen (rail-3d.ts), made again when the 3D Measure turns on or off.
  readonly rail?: RailScreen;
  // EZD-1010: the current design option and the model the scene shows (option-view.ts), the project's option cost
  // lines, and whether the model has options (the 3D inspector then shows Design options).
  readonly options?: OptionView;
  readonly costs?: OptionCosts;
  readonly hasOptions?: boolean;
  // EZD-3071: the 3D place on a face tool (place-tool-3d.ts), on its rail button.
  readonly place?: PlaceTool3d | null;
};

// EZD-1015: the feature's one call once this module is in (after the first input, or on the first press of 3D):
// the session's memory guard starts listening; with `opened` the scene and its saved views are made, lighter from
// the start after a context loss. `set` is told the scene, the views and whether the context is lost, now and when
// the loss starts or ends. Returns the stop (the scene and views are disposed; the guard keeps its state).
// EZD-1017: with the scene, the inspectors' preview, drawn through the plan's offscreen draw (the shared renderer), and
// the link the inspectors read (`previewLink`): the preview, `want` (the feature makes the scene) and `open` (the
// camera on the ids, then the 3D tab pressed as the header does).
// EZD-3036 (vault/build/assumptions/EZD-3036.md): the Plan shares these eyes and starts Demo as its Phase Demo eye, so
// the first time the 3D view is shown in the session Demo is turned off (AC-EZD-3042-3, spec "3D view": 3D shows the
// proposed condition); later the Plan and 3D keep whatever the user sets. A scene made only for the inspector's preview
// does not count. Without the page (tests) the scene's making counts as shown.
const demoTurnedOff = new WeakSet<object>();
function demoOffWhen3dShown(
  session: object,
  page: Pick<FeaturePage, 'view'> | undefined,
): () => void {
  const check = () => {
    if (demoTurnedOff.has(session) || (page !== undefined && page.view.get() !== '3d')) return;
    demoTurnedOff.add(session);
    modelLayersFor(session).set('demo', { visible: false });
  };
  check();
  return page === undefined || demoTurnedOff.has(session) ? () => {} : page.view.subscribe(check);
}

export function attach(
  c: Parameters<typeof createScene3d>[0] & {
    // EZD-1010: the routed store's edits, which the current option's model passes on (option-view.ts).
    readonly routed: ModelStore;
    readonly plan: GuardedPlan & { readonly renderOffscreen?: PreviewDraw };
    readonly selection?: PickSelection | null;
  },
  scanUrl: string | null | undefined,
  projectId: string,
  opened: boolean,
  set: (own: Scene3dOwn) => void,
  page?: Pick<FeaturePage, 'view' | 'viewPressed'> & Partial<Pick<FeaturePage, 'checkResults'>>,
  setOpened?: (opened: true) => void,
): () => void {
  const guard = memoryGuardFor(c.plan);
  const stopWatch = guard.watch();
  const stopDemo = opened || page !== undefined ? demoOffWhen3dShown(c.plan, page) : () => {};
  // EZD-1010: the scene shows the routed model with the current option's patches applied (Plan keeps the working copy).
  const options = opened ? createOptionView(c.routed) : null;
  const costs = options === null ? null : createOptionCosts(projectId);
  const scene =
    options === null
      ? null
      : createScene3d(
          { routed: options.store, phase: c.phase, floors: c.floors },
          scanUrl,
          guard,
          modelLayersFor(c.plan),
          projectId,
        );
  const views = scene === null ? null : createViews3d(scene, projectId);
  void views?.load();
  const plan = c.plan;
  const preview =
    scene === null || plan.renderOffscreen === undefined
      ? null
      : createInspectorPreview({
          scene,
          store: c.routed,
          draw: (object, camera, width, height) =>
            plan.renderOffscreen!(object, camera, width, height),
        });
  const mine =
    page === undefined || setOpened === undefined
      ? null
      : {
          preview,
          want: () => setOpened(true),
          open(ids: readonly string[]) {
            preview?.focus(ids);
            page.viewPressed.notify('3d');
            page.view.set('3d');
          },
        };
  if (mine !== null) previewLink.set(mine);
  // EZD-1011: Make options on the RCP asks for its group (make-options.ts `optionRequest`). Without the option view
  // yet (3D not pressed), the request presses 3D and stays for the attach that makes the view; with it, the group is
  // opened, the option selected, the camera put on the beam set and the 3D tab shown.
  const takeRequest = () => {
    const req = optionRequest.get();
    if (req === null || mine === null) return;
    if (options === null) {
      mine.want();
      page?.viewPressed.notify('3d');
      page?.view.set('3d');
      return;
    }
    optionRequest.set(null);
    options.openGroup(req.groupId);
    if (req.optionId !== null) options.select(req.optionId);
    mine.open(req.ids);
  };
  const offRequest = optionRequest.subscribe(takeRequest);
  takeRequest();
  // EZD-1011: the current option and the model it shows, for the RCP's Beam finish (Settled "Beam finish becomes the
  // selection item of the current option").
  // EZD-1214 (assumptions EZD-1214 Settled "After approval"): an option of a group a signed approval decided is read
  // only, so it is not offered to the Beam finish (which then writes the working model).
  const publishOption = () => {
    const o = options?.getChoice().option ?? null;
    const decided = o !== null && decidedStatuses(optionStatuses.get(), o.data.groupId) !== null;
    currentOption.set(
      options === null || o === null || decided
        ? null
        : { groupId: o.data.groupId, optionId: o.id, label: o.data.label, store: options.store },
    );
  };
  const offCurrent = options?.subscribe(publishOption);
  const offDecided = optionStatuses.subscribe(publishOption);
  publishOption();
  // EZD-1118: Render A/B/C and the iPad Fast render button ask for the Render setup (render-request.ts); the Render
  // tab is shown, and its setup takes the request.
  const offRender = renderRequest.subscribe(() => {
    const req = renderRequest.get();
    if (req === null || req.projectId !== projectId || page === undefined) return;
    page.viewPressed.notify('render');
    page.view.set('render');
  });
  // EZD-1007: the pick, kept as one with the editor's selection (pick-3d.ts).
  const linked =
    scene === null
      ? null
      : createSelectionPick3d({
          scene,
          selection: c.selection ?? null,
          // EZD-1022: a pick on another floor opens that floor first.
          openFloorOf: (id) => {
            const level = c.routed.getState().objects.get(id)?.data.level;
            if (typeof level === 'string') c.floors?.setOpenFloor?.(level);
          },
        });
  const pick = linked?.pick ?? null;
  // EZD-3117 (AC-EZD-3117-2, -3): the markers of the check run the list shows (the page's results, set by the check),
  // replaced by each new run; the scene keeps them on their objects through edits.
  const checkResults = page?.checkResults;
  const showMarks = () => scene?.checkMarkers.set(checkMarkerTargets(checkResults?.get() ?? []));
  const offMarks = scene === null || checkResults === undefined ? undefined : checkResults.subscribe(showMarks);
  if (offMarks !== undefined) showMarks();
  // EZD-3071: the place on a face tool, with the scene; it and Measure are never on together.
  const place = scene === null ? null : createPlaceTool3d();
  let lost = guard.lost();
  // Nothing to tell yet when 3D was not pressed and the context is there: no React commit for the idle load, which
  // the first pan may start (11 rule 4 "a pan makes no commit"; EZD-207a B3).
  // The pick is told only with a scene.
  // EZD-1008: and the rail with the scene.
  const hasOptions = () => (options?.getChoice().groups.length ?? 0) > 0;
  const withPick = (own: Scene3dOwn): Scene3dOwn => {
    const railed =
      scene === null || options === null || costs === null
        ? own
        : {
            ...own,
            rail: rail3d(scene.measure, page, place ?? undefined),
            options,
            costs,
            hasOptions: hasOptions(),
            place,
          };
    return pick === null ? railed : { ...railed, pick, picked: pick.get().picked !== null };
  };
  let measureOn = false;
  const offMeasure = scene?.measure.subscribe(() => {
    if (scene.measure.on() === measureOn) return;
    measureOn = scene.measure.on();
    if (measureOn) place?.set(false);
    set(withPick({ scene, views, lost }));
  });
  let placeOn = false;
  const offPlace = place?.subscribe(() => {
    if (place.on() === placeOn) return;
    placeOn = place.on();
    if (placeOn) scene?.measure.set(false);
    set(withPick({ scene, views, lost }));
  });
  let wasPicked = false;
  const offPick = pick?.subscribe(() => {
    const now = pick.get().picked !== null;
    if (now === wasPicked) return;
    wasPicked = now;
    set(withPick({ scene, views, lost }));
  });
  let hadOptions = hasOptions();
  const offOptions = options?.subscribe(() => {
    if (hasOptions() === hadOptions) return;
    hadOptions = hasOptions();
    set(withPick({ scene, views, lost }));
  });
  if (scene !== null || lost) set(withPick({ scene, views, lost }));
  const off = guard.subscribe(() => {
    if (guard.lost() === lost) return;
    lost = guard.lost();
    set(withPick({ scene, views, lost }));
  });
  return () => {
    offMarks?.();
    offMeasure?.();
    offPlace?.();
    offPick?.();
    offOptions?.();
    offRequest();
    offCurrent?.();
    offDecided();
    offRender();
    // A request the Render setup never took goes with the scene it was drawn from.
    if (renderRequest.get()?.projectId === projectId) renderRequest.set(null);
    if (options !== null) currentOption.set(null);
    linked?.stop();
    off();
    stopWatch();
    stopDemo();
    // Taken back a task later unless the next attach (the scene made on a preview's ask, or on a press of 3D) has put
    // its own, so the inspectors' boxes stay mounted through the swap.
    if (mine !== null)
      setTimeout(() => {
        if (previewLink.get() === mine) previewLink.set(null);
      }, 0);
    preview?.dispose();
    views?.dispose();
    scene?.dispose();
    options?.dispose();
  };
}
