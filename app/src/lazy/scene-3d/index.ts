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
import { createScene3d as createScene, type Scene3d } from './scene';

export type { DisplayMode, Finish3d, FinishSource, Scene3d, Scene3dStats } from './scene';
// EZD-1004: the section plane's state, as the 3D dev hook reports it.
export type { SectionState } from './section';
export { Scene3dOverlay } from './Scene3dOverlay';
// EZD-1005: the 3D left panel's Layers rows, and the reader of the project's scan mesh for the Scan mesh row.
export { Layers3d, Panel3d } from './Layers3d';
export type { LayerId, LayerState } from './layers';
// EZD-1002: the camera's state, as the 3D dev hook reports it.
export type { CameraState, CubeView, Projection } from './navigation';
export type { SavedView, SavedViews } from './saved-views';

type SceneInput = Parameters<typeof createScene>[0];

// The editor entry hands over its controllers and the scan link as they are (the entry's size, EZD-423): the scene
// reads the routed store, the phase and the floors from them here.
export function createScene3d(
  c: {
    readonly routed: SceneInput['store'];
    readonly phase: SceneInput['phase'];
    readonly floors: SceneInput['floors'];
  },
  scanUrl?: string | null,
): Scene3d {
  return createScene({
    store: c.routed,
    phase: c.phase,
    floors: c.floors,
    finishes: catalogFinishes(),
    scan: scanUrl == null ? null : () => loadScanMesh(scanUrl),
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
