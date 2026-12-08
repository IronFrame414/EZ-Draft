// EZD-1108 (S08 Controls "Direct: Tap surface | Inspector, Step 2; tap in preview | Tap a surface in the preview, pick
// a catalog finish."; vault/build/assumptions/EZD-1108.md Settled "Tap surface + catalog finish": "On a model view it
// stores the 3D-picked object id plus the point"). What is under a tap on a model angle's image: the 3D scene's own
// pick (scene-3d's pickObjects, with its layers, section and hidden objects) from the angle's camera. The scene's
// camera is the 3D tab's; for the one synchronous pick it is put at the angle's camera and then put back, so no frame
// is drawn from it and the 3D tab's navigation never changes. Only a perspective camera is moved this way; an ortho
// angle (or a scene on its ortho camera) gives no object.
import type { Scene3d } from '../scene-3d/scene';
import type { ViewCamera } from '../scene-3d/saved-views';

export type ModelPick = {
  objectId: string;
  surface: string | null;
  point: [number, number, number];
};

/** The pick for a tap at `ndc` (-1..1, y up) on an image of aspect `aspect` drawn from `camera`; null for nothing. */
export type PickModel = (
  camera: ViewCamera,
  ndc: { x: number; y: number },
  aspect: number,
) => ModelPick | null;

type PerspectiveLike = {
  isPerspectiveCamera?: boolean;
  position: { x: number; y: number; z: number; set(x: number, y: number, z: number): unknown };
  up: { x: number; y: number; z: number; set(x: number, y: number, z: number): unknown };
  quaternion: { clone(): unknown; copy(q: never): unknown };
  fov: number;
  aspect: number;
  lookAt(x: number, y: number, z: number): void;
  updateProjectionMatrix(): void;
  updateMatrixWorld(force?: boolean): void;
};

export function scenePicker(scene: Pick<Scene3d, 'camera' | 'pickObjects'>): PickModel {
  return (camera, ndc, aspect) => {
    if (camera.mode === 'ortho') return null;
    const cam = scene.camera as unknown as PerspectiveLike;
    if (cam.isPerspectiveCamera !== true) return null;
    const keep = {
      position: [cam.position.x, cam.position.y, cam.position.z] as const,
      up: [cam.up.x, cam.up.y, cam.up.z] as const,
      quaternion: cam.quaternion.clone(),
      fov: cam.fov,
      aspect: cam.aspect,
    };
    try {
      cam.position.set(...camera.position);
      cam.up.set(...camera.up);
      cam.lookAt(...camera.target);
      cam.fov = camera.fov;
      cam.aspect = aspect > 0 ? aspect : keep.aspect;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld(true);
      const hit = scene.pickObjects(ndc)[0];
      if (hit === undefined) return null;
      return {
        objectId: hit.id,
        surface: hit.surface,
        point: [hit.point.x, hit.point.y, hit.point.z],
      };
    } finally {
      cam.position.set(...keep.position);
      cam.up.set(...keep.up);
      cam.quaternion.copy(keep.quaternion as never);
      cam.fov = keep.fov;
      cam.aspect = keep.aspect;
      cam.updateProjectionMatrix();
      cam.updateMatrixWorld(true);
    }
  };
}

/** A tap's place in the image (its pixels) as the camera's ndc. */
export function ndcOf(at: readonly [number, number], frame: { width: number; height: number }) {
  return { x: (at[0] / frame.width) * 2 - 1, y: 1 - (at[1] / frame.height) * 2 };
}
