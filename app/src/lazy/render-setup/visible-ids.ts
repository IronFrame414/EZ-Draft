// EZD-1115 (phase-11 EZD-1115 "At render request, store visible_object_ids from an object-id pass of the guide image
// (for an unaligned site-photo render, the ids of every object in the photo's room)"; vault/build/assumptions/
// EZD-1115.md Settled "visible_object_ids at request": "Model view or aligned photo: an object-id pass of the guide
// camera in the browser; unaligned photo: objects in the photo's room, or every object when it has no room"; Open rows
// "Id pass grid", "No scene at Generate"). The ids the Generate press sends; the server keeps only the project's own.
//
// The pass: the 3D scene's own pick (scene-3d's pickObjects, with its layers, section and hidden objects) at every
// point of a grid over the image, from the guide camera, every object each pick lists (the nearest wall, floor or
// ceiling and what stands in front of it). The scene's camera is put at the guide camera once for the whole grid and
// then put back, so no frame is drawn from it (model-pick.ts precedent). A site photo has no room in EZ Draft, so an
// unaligned photo sends every object; so does an angle with no camera to pass from (no scene loaded, or ortho).
import type { Objects } from '../../editor/model/patches';
import type { Scene3d } from '../scene-3d/scene';
import type { ViewCamera } from '../scene-3d/saved-views';
import { alignmentFor } from './alignment';
import type { RenderSetupState } from './angle';

/** The grid of picks over the image (columns by rows); a point every 2.5% of the width and about 4% of the height. */
export const ID_PASS_GRID = { cols: 40, rows: 24 } as const;

/** The aspect of a model angle's guide image when the pass runs (the image is drawn later, at its own size). */
export const MODEL_GUIDE_ASPECT = 16 / 9;

/** The ids under each grid point's centre, as `pick(ndc)` lists them; sorted, no repeats. */
export function gridIds(
  pick: (ndc: { x: number; y: number }) => readonly { id: string }[],
  grid: { cols: number; rows: number } = ID_PASS_GRID,
): string[] {
  const ids = new Set<string>();
  for (let r = 0; r < grid.rows; r++) {
    for (let c = 0; c < grid.cols; c++) {
      const x = ((c + 0.5) / grid.cols) * 2 - 1;
      const y = 1 - ((r + 0.5) / grid.rows) * 2;
      for (const hit of pick({ x, y })) ids.add(hit.id);
    }
  }
  return [...ids].sort();
}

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

/** The pass over the scene from `camera`; null when it cannot run (an ortho angle or an ortho scene camera). */
export function sceneIdPass(
  scene: Pick<Scene3d, 'camera' | 'pickObjects'>,
  camera: ViewCamera,
  aspect: number,
  grid: { cols: number; rows: number } = ID_PASS_GRID,
): string[] | null {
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
    return gridIds((ndc) => scene.pickObjects(ndc), grid);
  } finally {
    cam.position.set(...keep.position);
    cam.up.set(...keep.up);
    cam.quaternion.copy(keep.quaternion as never);
    cam.fov = keep.fov;
    cam.aspect = keep.aspect;
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld(true);
  }
}

/** Every object of the model, sorted. */
export function allObjectIds(objects: Objects | null): string[] {
  return objects === null ? [] : [...objects.keys()].sort();
}

export type VisibleIdsDeps = {
  scene: Pick<Scene3d, 'camera' | 'pickObjects'> | null;
  objects: Objects | null;
  /** A saved view's camera, null when it is not loaded. */
  viewCamera(cameraViewId: string): ViewCamera | null;
};

/** The ids for the setup's angle at the Generate press; [] with no angle. */
export function visibleObjectIds(s: RenderSetupState, d: VisibleIdsDeps): string[] {
  const angle = s.angle;
  if (angle === null) return [];
  let camera: ViewCamera | null;
  let aspect = MODEL_GUIDE_ASPECT;
  if (angle.kind === 'camera') camera = angle.camera;
  else if (angle.kind === 'view') camera = d.viewCamera(angle.cameraViewId);
  else {
    const aligned = alignmentFor(s);
    camera = aligned?.camera ?? null;
    if (aligned !== null && aligned.image.height > 0) aspect = aligned.image.width / aligned.image.height;
  }
  const pass = camera === null || d.scene === null ? null : sceneIdPass(d.scene, camera, aspect);
  return pass ?? allObjectIds(d.objects);
}
