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
import { loadScanMesh } from './scan-mesh';
import { createSavedViews, readViewThumb, type SavedViews } from './saved-views';
import { memoryGuardFor, type GuardedPlan } from './memory';
import { createScene3d as createScene, type LighterSource, type Scene3d } from './scene';

export type { DisplayMode, Finish3d, FinishSource, LighterSource, Scene3d, Scene3dStats } from './scene';
// EZD-1004: the section plane's state, as the 3D dev hook reports it.
export type { SectionState } from './section';
export { Scene3dOverlay } from './Scene3dOverlay';
// EZD-1012: the 3D tab's rail (Select and Measure).
export { Rail3d } from './Measure3d';
// EZD-1015: Plan's inline error while the shared canvas's context is lost.
export { PlanLost } from './PlanContextLost';
// EZD-1005: the 3D left panel's Layers rows, and the reader of the project's scan mesh for the Scan mesh row.
export { Layers3d, Panel3d } from './Layers3d';
export type { LayerId, LayerState } from './layers';
// EZD-1002: the camera's state, as the 3D dev hook reports it.
export type { CameraState, CubeView, Projection } from './navigation';
export type { SavedView, SavedViews } from './saved-views';

type SceneInput = Parameters<typeof createScene>[0];

// The editor entry hands over its controllers and the scan link as they are (the entry's size, EZD-423): the scene
// reads the routed store, the phase and the floors from them here.
// EZD-1015: `memory` is the session's memory guard (memory.ts), which holds the lighter mode.
export function createScene3d(
  c: {
    readonly routed: SceneInput['store'];
    readonly phase: SceneInput['phase'];
    readonly floors: SceneInput['floors'];
  },
  scanUrl?: string | null,
  memory?: LighterSource | null,
): Scene3d {
  return createScene({
    store: c.routed,
    phase: c.phase,
    floors: c.floors,
    finishes: catalogFinishes(),
    scan: scanUrl == null ? null : () => loadScanMesh(scanUrl),
    memory: memory ?? null,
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
};

// EZD-1015: the feature's one call once this module is in (after the first input, or on the first press of 3D):
// the session's memory guard starts listening; with `opened` the scene and its saved views are made, lighter from
// the start after a context loss. `set` is told the scene, the views and whether the context is lost, now and when
// the loss starts or ends. Returns the stop (the scene and views are disposed; the guard keeps its state).
export function attach(
  c: Parameters<typeof createScene3d>[0] & { readonly plan: GuardedPlan },
  scanUrl: string | null | undefined,
  projectId: string,
  opened: boolean,
  set: (own: Scene3dOwn) => void,
): () => void {
  const guard = memoryGuardFor(c.plan);
  const stopWatch = guard.watch();
  const scene = opened ? createScene3d(c, scanUrl, guard) : null;
  const views = scene === null ? null : createViews3d(scene, projectId);
  void views?.load();
  let lost = guard.lost();
  // Nothing to tell yet when 3D was not pressed and the context is there: no React commit for the idle load, which
  // the first pan may start (11 rule 4 "a pan makes no commit"; EZD-207a B3).
  if (scene !== null || lost) set({ scene, views, lost });
  const off = guard.subscribe(() => {
    if (guard.lost() === lost) return;
    lost = guard.lost();
    set({ scene, views, lost });
  });
  return () => {
    off();
    stopWatch();
    views?.dispose();
    scene?.dispose();
  };
}
