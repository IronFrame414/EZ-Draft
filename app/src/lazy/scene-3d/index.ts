// EZD-1001a (11 rule 7 "The 3D scene ... separate chunks"; ARCH Entry points and lazy modules `scene-3d/`): the
// perspective 3D scene and its meshes, loaded through lazyModule in ProjectEditor.tsx on the first press of the 3D
// tab. Only files in this folder build 3D meshes.
// EZD-1001c: the scene the editor makes reads its finishes from the catalog (finishes.ts) unless it is given another
// source.
import { catalogFinishes } from './finishes';
import { createScene3d as createScene, type Scene3d } from './scene';

export type { DisplayMode, Finish3d, FinishSource, Scene3d, Scene3dStats } from './scene';
// EZD-1004: the section plane's state, as the 3D dev hook reports it.
export type { SectionState } from './section';
export { Scene3dOverlay } from './Scene3dOverlay';
// EZD-1002: the camera's state, as the 3D dev hook reports it.
export type { CameraState, CubeView, Projection } from './navigation';

export function createScene3d(o: Parameters<typeof createScene>[0]): Scene3d {
  return createScene({ ...o, finishes: o.finishes ?? catalogFinishes() });
}
