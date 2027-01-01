// EZD-3147 (2.5D build spec "Flow of one render" step 1; "Screen layout": the left panel shows "cameras in Render";
// AC-EZD-3147-2, -3; vault/build/assumptions/EZD-3147.md): the Cameras panel's picks as cameras, pure.
// - A saved view gives its stored camera (the camera-views route's), a preset or the Current 3D view its own.
// - The 3D tab's camera is kept when the Render canvas first draws the scene (the canvas then turns the shared camera
//   to the pick) and put back when the canvas goes, so the 3D tab keeps its own camera and Current 3D view gives the
//   3D tab's camera as it was, not the pick shown here.
// - The render path: bundle renders (the Cameras panel, Quality and Render) unless the page asked for the AI path
//   (editor/features/render.tsx: only with dev hooks and `render=ai` in the address), which is kept for its tests
//   (Angle, Style and Generate; decision "3. AI render code" "Leave it switched off").
import { createValueStore, type ValueStore } from '../../editor/shared/value-store';
import type { SavedCamera } from '../scene-3d/navigation';
import type { SavedView, ViewCamera } from '../scene-3d/saved-views';
import type { Angle, RenderSetupState } from './angle';

export type RenderPath = 'bundle' | 'ai';

/** The setup's path; a setup with none is a bundle render's. */
export function renderPathOf(s: Pick<RenderSetupState, 'path'>): RenderPath {
  return s.path === 'ai' ? 'ai' : 'bundle';
}

/** The angle's camera: an unsaved camera's own, a saved view's stored one; none for a photo or a view not listed. */
export function cameraOfAngle(
  angle: Angle | null,
  views: readonly Pick<SavedView, 'id' | keyof ViewCamera>[],
): ViewCamera | null {
  if (angle === null || angle.kind === 'photo') return null;
  if (angle.kind === 'camera') return angle.camera;
  const v = views.find((x) => x.id === angle.cameraViewId);
  if (v === undefined) return null;
  return {
    mode: v.mode,
    position: v.position,
    target: v.target,
    up: v.up,
    fov: v.fov,
    halfHeight: v.halfHeight,
    eyeHeight: v.eyeHeight,
  };
}

/** A camera as the 3D navigation restores it (scene-3d/saved-views.ts savedCameraOf; not imported: lazy module). */
export function savedCameraFrom(view: ViewCamera): SavedCamera {
  return {
    projection: view.mode === 'ortho' ? 'ortho' : 'perspective',
    position: view.position,
    target: view.target,
    up: view.up,
    fov: view.fov,
    halfHeight: view.mode === 'ortho' ? view.halfHeight : null,
    walk: view.mode === 'walk' && view.eyeHeight !== null ? { eyeHeight: view.eyeHeight } : null,
  };
}

/** Whether the angle is this pick (for the panel's pressed state). */
export function isPicked(
  angle: Angle | null,
  pick: { view: string } | { preset: string } | 'current3d',
): boolean {
  if (angle === null) return false;
  if (pick === 'current3d') return angle.kind === 'camera' && angle.source === 'current3d';
  if ('view' in pick) return angle.kind === 'view' && angle.cameraViewId === pick.view;
  return angle.kind === 'camera' && angle.source === 'preset' && angle.presetId === pick.preset;
}

const tabCameras = new WeakMap<ValueStore<RenderSetupState>, ValueStore<ViewCamera | null>>();

/** The 3D tab's camera as it was when the Render canvas took the scene; null until then. One per page's setup. */
export function tabCameraFor(setup: ValueStore<RenderSetupState>): ValueStore<ViewCamera | null> {
  let s = tabCameras.get(setup);
  if (s === undefined) {
    s = createValueStore<ViewCamera | null>(null);
    tabCameras.set(setup, s);
  }
  return s;
}
