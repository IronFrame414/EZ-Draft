// EZD-1912 (editor consolidation plan 5.2 job 1; AC-EZD-1912-1): builds the editor's controllers for one open
// session and disposes them, moved unchanged out of ProjectEditor. Build order: scale, phase, routed, layers, derived,
// floors, plan, drawing, selection, edit, Assistant loader, versions. Dispose order: versions, Assistant loader,
// drawing detaches selection, edit, selection, scale listener, scale, phase, drawing, plan. The caller disposes the
// session itself after `dispose`.
import { bindingsOf } from '../../lib/defaults/shortcut-keys';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { DEFAULT_PLAN_SCALE, isPlanScale, savePlanScale } from '../../lib/plan/plan-scale';
import { objectShownBy, phaseViewOf, savePhaseView } from '../../lib/plan/phase-view';
import type { MessageKey } from '../../server/messages/catalog';
import {
  createAssistantLoader,
  type AssistantLoader,
  type AssistantSessionModule,
} from '../assistant/assistant-loader';
import type { ConfirmChoice, ConfirmOptions } from '../../components/states/confirm-controller';
import type { SurfaceSetting } from '../ceiling/surface';
import { createModelDerived, type ModelDerived } from '../derived/model-derived';
import { createEditController, type EditController } from '../edit/edit-controller';
import type { EditorSession } from '../editor-session';
import { createFloorView, type FloorView } from '../floors/floors';
import {
  createLayerSetting,
  plumbingOnWithFixturesTool,
  type LayerSetting,
} from '../layers/layer-setting';
import { modelLayersFor } from '../layers/model-layer-state';
import { createRoutedStore, type RoutedStore } from '../model/routed-store';
import { openFloorId } from '../plan/batches';
import { createPlanController, type PlanController } from '../plan/controller';
import { createGlyphAtlas } from '../plan/glyph-atlas-canvas';
import type { PlanPointerReceiver } from '../plan/input';
import { createPlanRoot } from '../plan/render-root';
import {
  createSelectionController,
  shareReceiver,
  type SelectionController,
} from '../selection/selection-controller';
import { createPhaseSetting, type PhaseSetting } from '../status/phase-setting';
import {
  createOriginalLayoutSetting,
  type OriginalLayoutSetting,
} from '../status/original-layout-setting';
import { originalLayoutOf, postOriginalLayout } from '../../lib/plan/original-layout';
import {
  createScaleSetting,
  deviceSnapSettings,
  trackSnapHold,
  type ScaleSetting,
} from '../status/view-settings';
import { ceilingAware, receiverRouter } from '../tools/beam-tool';
import type { DrawingController } from '../tools/drawing-controller';
import { createDrawingShell } from '../tools/drawing-shell';
import { newObjectId } from '../tools/object-change';
import { createVersionView, type VersionView } from '../versions/version-view';

// EZD-423 (11 Budgets editor download size): the drawing engine behind the entry's drawing shell.
const drawingEngine = lazyModule(() => import('../../lazy/drawing-engine'));

export type EditorControllers = {
  plan: PlanController;
  drawing: DrawingController;
  selection: SelectionController;
  edit: EditController;
  scale: ScaleSetting;
  phase: PhaseSetting;
  // EZD-3038b: the Original layout step; the status of the next object drawn reads from it.
  originalLayout: OriginalLayoutSetting;
  layers: LayerSetting;
  derived: ModelDerived;
  assistant: AssistantLoader | null;
  floors: FloorView;
  routed: RoutedStore;
  versions: VersionView;
  // EZD-505: puts the Beam tool's receiver in front of the drawing and selection receivers.
  toolRoute: (r: PlanPointerReceiver | null) => void;
};

export type CreateControllersDeps = {
  projectId: string;
  session: EditorSession;
  // EZD-505: selection leaves ceiling items out on Floor.
  surface: SurfaceSetting;
  onMessage: (key: MessageKey) => void;
  // EZD-5604b: the Assistant session loads with the panel's lazy module on the first press.
  loadAssistant: () => Promise<AssistantSessionModule>;
  // EZD-3024: the page's confirm dialog; Delete of a wall that hosts items asks through it first.
  confirm?: (options: ConfirmOptions) => Promise<ConfirmChoice>;
};

export function createControllers({
  projectId,
  session,
  surface,
  onMessage,
  loadAssistant,
  confirm,
}: CreateControllersDeps): { controllers: EditorControllers; dispose: () => void } {
  const loaded = session.model.project.planScale;
  const scale = createScaleSetting({
    scale: isPlanScale(loaded) ? loaded : DEFAULT_PLAN_SCALE,
    canEdit: session.model.viewer.canEdit,
    save: (s) => savePlanScale(projectId, s),
  });
  // EZD-214 (03 Q-0664): the View starts from the project's phase_default; a view-only switch saves nothing.
  const phase = createPhaseSetting({
    view: phaseViewOf(session.model.project.phaseDefault),
    canEdit: session.model.viewer.canEdit,
    save: (v) => savePhaseView(projectId, v),
  });
  // EZD-3038b (decision row 2, Josh 2026-12-19; AC-EZD-3038b-1): what new work is drawn as now comes from the Original
  // layout step, not the stored View: existing until it is set and while it is reopened, new once set.
  const originalLayout = createOriginalLayoutSetting({
    layout: originalLayoutOf(session.model.project.originalLayout),
    canEdit: session.model.viewer.canEdit,
    post: (action) => postOriginalLayout(projectId, action),
    flush: async () => {
      const sync = session.sync;
      if (sync === null) return true;
      await sync.flush();
      const status = sync.getState().status;
      return status === 'idle' || status === 'saved';
    },
  });
  // EZD-5605 D-Who gets which store: the canvas and the editing controllers use the routed store, which is
  // the model store except while an Assistant preview is adjusted.
  const routed = createRoutedStore(session.store);
  const layers = createLayerSetting(phase);
  const derived = createModelDerived(routed);
  const floors = createFloorView();
  const plan = createPlanController(
    { store: routed, scale: scale.get(), phase: layers, derived, floors },
    { createRoot: createPlanRoot, createAtlas: createGlyphAtlas },
  );
  // EZD-3036 (vault/build/assumptions/EZD-3036.md): the ten model layer eyes are the session's one store, keyed by the
  // plan controller as the 3D scene's (model-layer-state.ts), so Plan and 3D show the same layers. EZD-3037a
  // (AC-EZD-3037a-2): every layer starts on, Demo too, whatever view the project stored (the session store starts Demo
  // off for 3D, model-layer-state.ts, so the Plan turns it on).
  const modelLayers = modelLayersFor(plan);
  modelLayers.set('demo', { visible: true });
  layers.attachModelLayers(modelLayers, () => routed.getState().objects);
  const router = receiverRouter(plan.handle.setPointerReceiver);
  const slots = shareReceiver(router.base);
  const unsubscribeScale = scale.subscribe(() => plan.handle.setScale(scale.get()));
  // EZD-222: the tools read the company key map on every key, so a resync applies at once.
  const shortcutKeys = () => bindingsOf(session.defaults.get()['keyboard_shortcuts']);
  // EZD-423: the drawing engine loads on the first input in the page or the first tool asked for.
  const drawing = createDrawingShell(
    {
      handle: { ...plan.handle, setPointerReceiver: slots.drawing },
      store: routed,
      viewer: session.model.viewer,
      onMessage,
      // EZD-3025: every snap is off while the snap-off key is held.
      snapSettings: () => deviceSnapSettings.effective(),
      // EZD-3036 (AC-EZD-3036-4): snaps read the layer filter (overlay and model layer eyes; EZD-3037a: no Phase eyes); a new object
      // takes the Original layout step's status (EZD-3038b).
      phase: {
        version: () => layers.version(),
        shown: (status) => layers.shown(status),
        shownObject: (type, status, kind, id) => objectShownBy(layers, type, status, kind, id),
        subscribe: (listener) => layers.subscribe(listener),
        newObjectStatus: () => originalLayout.newObjectStatus(),
      },
      ipadDrawing: () => session.model.viewer.ipadDrawing ?? 'finger',
      floors,
      keys: shortcutKeys,
      // EZD-3003: new walls take the project's wall height; EZD-3058: a new island run its island base height (each its
      // own value, else the company's). Both are read from these Defaults in the drawing engine (controller/core.ts), so
      // the editor's first load stays small (EZD-2080).
      defaults: () => session.defaults.get(),
      // EZD-2037 (Q-0916): sketch strokes are saved with the project on the markup layer.
      sketchSave: { projectId, lockEpoch: () => session.model.lockEpoch },
    },
    { load: () => drawingEngine.load(), inputs: window },
  );
  const selection = createSelectionController({
    handle: plan.handle,
    store: routed,
    drawing,
    setReceiver: slots.selection,
    claim: drawing.claimSelectPointer,
    phase: ceilingAware(layers.selectable, surface),
    floors,
    keys: shortcutKeys,
    // EZD-902 (S11 States "Read-only reference"): a Select click that picks nothing but lands on a reference line
    // shows the read-only notice; any other click takes it away.
    onClick: (model, toleranceIn, picked) =>
      plan.setReferenceNotice(!picked && plan.handle.referenceAt?.(model, toleranceIn) === true),
  });
  // EZD-902 (S03 "Overlay: Architect DXF"): the overlay eye shows and hides the reference and its snaps.
  const unsubscribeReferenceEye = layers.subscribe(() =>
    plan.setReferenceShown(layers.get().referenceEye),
  );
  drawing.attachSelection(selection);
  // EZD-3041 (AC-EZD-3041-3): choosing the Fixtures tool turns the Plumbing layer on.
  const unsubscribeFixturesTool = plumbingOnWithFixturesTool(drawing, layers);
  const edit = createEditController({
    store: routed,
    selection,
    drawing,
    handle: plan.handle,
    canEdit: session.model.viewer.canEdit,
    newStatus: () => originalLayout.newObjectStatus(),
    floors,
    keys: shortcutKeys,
    confirm,
  });
  // EZD-5603a Decided "Editor wiring": one Assistant session per page load, editors only. Made after the
  // controllers, which read Adjust through it.
  const sync = session.sync;
  const assistant: AssistantLoader | null =
    sync === null
      ? null
      : createAssistantLoader(
          {
            projectId,
            sync,
            getFloorId: () =>
              openFloorId(session.store.getState().objects, floors.getState().chosenId),
            getSelectedIds: () => selection.getUi().ids,
            getNewStatus: () => originalLayout.newObjectStatus(),
            // EZD-5604b D-Editor: the preview watches the open model store; nothing in it is saved.
            preview: {
              model: session.store,
              newId: newObjectId,
              adjust: {
                routed,
                selection,
                drawing,
                lockEpoch: session.model.lockEpoch,
                onMessage,
              },
            },
          },
          loadAssistant,
        );
  // EZD-122: a version open read-only points the routed store at its objects.
  const versions = createVersionView({
    projectId,
    routed,
    base: session.store,
    reset: () => {
      drawing.selectTool(null);
      selection.clear();
    },
  });
  // EZD-3025: holding Alt (Option on a Mac) turns snapping off.
  const stopSnapHold = trackSnapHold(deviceSnapSettings, window);
  const dispose = () => {
    stopSnapHold();
    versions.dispose();
    assistant?.dispose();
    drawing.attachSelection(null);
    unsubscribeFixturesTool();
    edit.dispose();
    selection.dispose();
    unsubscribeScale();
    unsubscribeReferenceEye();
    scale.dispose();
    phase.dispose();
    originalLayout.dispose();
    drawing.dispose();
    plan.dispose();
  };
  return {
    controllers: {
      plan,
      drawing,
      selection,
      edit,
      scale,
      phase,
      originalLayout,
      layers,
      derived,
      assistant,
      floors,
      routed,
      versions,
      toolRoute: router.tool,
    },
    dispose,
  };
}
