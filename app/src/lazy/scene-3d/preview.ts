// EZD-1017 (phase-10.md EZD-1017: "drawn once when the selection settles (300 ms after the last change) and shown as a
// still image; redrawn only when the selection or its geometry changes; uses the shared renderer, no second WebGL
// context and no frame loop"; vault/build/assumptions/EZD-1017.md Settled "Shared renderer while on Plan"): the
// inspector's 3D preview. The 3D scene (made once, kept current from the routed store) is drawn into the shared
// renderer's offscreen target (EZD-813 `renderOffscreen`) with a camera on the selection, and the pixels go to the
// inspector as image rows. Nothing asks for a frame of the shown canvas, and no timer runs while nothing changes.
import { Box3, PerspectiveCamera, Sphere, Vector3, type Camera, type Object3D } from 'three';
import { toImageRows, type OffscreenPixels } from '../../editor/details/detail-offscreen';
import type { Objects } from '../../editor/model/patches';
import { createListeners } from '../../editor/shared/value-store';
import {
  PREVIEW_SETTLE_MS,
  type InspectorPreview,
  type PreviewState,
} from '../../editor/inspector/preview-3d';
import { FIT_MARGIN, FOV_DEG, HOME_DIRECTION, type Navigation } from './navigation';

// The board's preview box is 300 x 180 CSS px (S03Plan: the 336 px inspector less 18 px each side, 180 px tall); the
// still is drawn at twice that, so it stays sharp on a 2x screen (vault/build/assumptions/EZD-1017.md Open).
export const PREVIEW_WIDTH = 600;
export const PREVIEW_HEIGHT = 360;
// The smallest radius the camera frames, in inches (the 3D home view's, navigation.ts).
const MIN_RADIUS_IN = 12;
const NEAR = 1;
const FAR = 100000;

export type PreviewDraw = (
  object: Object3D,
  camera: Camera,
  width: number,
  height: number,
) => OffscreenPixels | null;

type Source = { getState(): { objects: Objects }; subscribe(listener: () => void): () => void };

export type PreviewScene = {
  readonly object: Object3D;
  meshOf(id: string): Object3D | undefined;
  readonly navigation: Pick<Navigation, 'restore'>;
};

// The camera pose that frames `box`: from the 3D home direction (south-west, above), far enough that the box's sphere
// fits the vertical field of view, so the frame holds whatever the canvas's aspect (wider than tall here).
export function previewPose(box: Box3): { position: Vector3; target: Vector3 } {
  const sphere = box.getBoundingSphere(new Sphere());
  const radius = Math.max(sphere.radius, MIN_RADIUS_IN);
  const distance = (radius / Math.sin((FOV_DEG * Math.PI) / 360)) * FIT_MARGIN;
  const dir = new Vector3(...HOME_DIRECTION).normalize();
  return {
    position: sphere.center.clone().addScaledVector(dir, distance),
    target: sphere.center.clone(),
  };
}

const NONE: PreviewState = { image: null, geometry: null };

export function createInspectorPreview(o: {
  scene: PreviewScene;
  store: Source;
  draw: PreviewDraw;
  settleMs?: number;
}): InspectorPreview {
  const settle = o.settleMs ?? PREVIEW_SETTLE_MS;
  const listeners = createListeners();
  let ids: readonly string[] = [];
  let key = '';
  // The selected objects as last drawn: a store change redraws only when one of these is another object now.
  let seen: readonly unknown[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  let state: PreviewState = NONE;
  let draws = 0;
  let disposed = false;

  const tell = () => listeners.notify();
  const objectsOf = (list: readonly string[]) => {
    const objects = o.store.getState().objects;
    return list.map((id) => objects.get(id));
  };
  const schedule = () => {
    if (timer !== null) clearTimeout(timer);
    timer = setTimeout(drawNow, settle);
  };

  // The box of the selected objects' meshes; empty when none has one.
  const boxOf = (list: readonly string[]): Box3 => {
    const box = new Box3();
    o.scene.object.updateMatrixWorld(true);
    for (const id of list) {
      const mesh = o.scene.meshOf(id);
      if (mesh !== undefined) box.expandByObject(mesh);
    }
    return box;
  };

  function drawNow() {
    timer = null;
    if (disposed || ids.length === 0) return;
    const box = boxOf(ids);
    if (box.isEmpty()) {
      state = { image: null, geometry: false };
      tell();
      return;
    }
    const { position, target } = previewPose(box);
    const camera = new PerspectiveCamera(FOV_DEG, PREVIEW_WIDTH / PREVIEW_HEIGHT, NEAR, FAR);
    camera.up.set(0, 0, 1);
    camera.position.copy(position);
    camera.lookAt(target);
    camera.updateMatrixWorld(true);
    const pixels = o.draw(o.scene.object, camera, PREVIEW_WIDTH, PREVIEW_HEIGHT);
    // The canvas is not ready (or was lost): nothing drawn; the next change tries again.
    if (pixels === null) return;
    draws += 1;
    state = {
      image: { width: pixels.width, height: pixels.height, data: toImageRows(pixels) },
      geometry: true,
    };
    tell();
  }

  const off = o.store.subscribe(() => {
    if (ids.length === 0) return;
    const now = objectsOf(ids);
    if (now.every((x, i) => x === seen[i])) return;
    seen = now;
    schedule();
  });

  return {
    setIds(next) {
      const k = next.join(' ');
      if (disposed || k === key) return;
      key = k;
      ids = [...next];
      seen = objectsOf(ids);
      if (timer !== null) clearTimeout(timer);
      timer = null;
      // The last still stays until the new selection's own is drawn (no flash of an empty box).
      if (ids.length > 0) schedule();
      else {
        state = NONE;
        tell();
      }
    },
    state: () => state,
    subscribe: (listener) => listeners.add(listener),
    draws: () => draws,
    focus(list) {
      const box = boxOf(list);
      if (box.isEmpty()) return;
      const { position, target } = previewPose(box);
      o.scene.navigation.restore({
        projection: 'perspective',
        position: [position.x, position.y, position.z],
        target: [target.x, target.y, target.z],
        up: [0, 0, 1],
        fov: FOV_DEG,
        halfHeight: null,
      });
    },
    dispose() {
      disposed = true;
      off();
      if (timer !== null) clearTimeout(timer);
      timer = null;
      listeners.clear();
    },
  };
}
