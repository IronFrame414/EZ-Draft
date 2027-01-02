// EZD-3051 (2.5D build spec "Input and editing > Editing": "Clicking selects; the inspector shows editable fields for
// the selection"; "Dragging moves along the host (... devices on the wall face ...)"; "Undo and redo cover every model
// change, including drags as one step"; "Placement behavior": a device "is then dragged to adjust offset and height in
// 1" steps"; AC-EZD-3051-1 to -4): Select in the Elevation screen, outside React.
// - A press picks the drawn device or wall fixture whose centre is nearest the pointer, within PICK_IN, and selects
//   it on the session's selection (the store the inspector reads); a press on no device clears the selection.
// - A press on a wall-hosted device, while the viewer may edit, starts a drag. Once the pointer has moved DRAG_PX on
//   screen, each move gives the device's place (faceDragPlace: offset and height each to the nearest 1", held inside
//   the face), which the elevation draws in place of the stored one (previewModel); the model is not touched.
// - The release writes the place once, as one change (one undo step), when it differs from where the device started.
//   Only the host's offset and height change: the kind and every other field stay as they are, so a GFCI dragged off
//   a counter stays a GFCI at the dragged height (the over-counter rule runs at placement only).
// - Esc during a drag (cancel) drops it: the device goes back and the release writes nothing.
// Wall fixtures (a shower head or handle, stored by plan point) are selected but not dragged
// (vault/build/assumptions/EZD-3051.md).
// - The session's selection keeps only ids its pick index holds, and a wall device with no stored plan point enters
//   the index only once the hosted-device pick module has loaded (editor/selection/pick-index.ts, EZD-3013). The drag
//   loads that module when the Elevation screen makes it (the index's own load of it then resolves at once), and a
//   press before the load lands selects again once it has, unless another press came after, so a device placed a
//   moment earlier is still selected. The load lives here, not in pick-index, which is in the editor's first download.
// - EZD-3054 (ticket record: select and drag "work the same on a run side"): a device on a side of an island or
//   peninsula run drags the same way, in the side's frame (face-offset.ts runSideDragFace: offsets from the viewer's
//   left end of the cabinets, held to their length, the height held under the counter).
import type { ModelObject, Point } from '@ezdraft/geometry';
import {
  faceDragPlace,
  type ElevationFace,
  type FaceDevice,
  type FacePlace,
} from '@ezdraft/geometry/elevations';
import type { ModelStore } from '../../editor/model/model-store';
import type { Change, Objects } from '../../editor/model/patches';

// The hosted-device pick module, loaded once; `hostedIn` once it is in.
let hostedLoad: Promise<unknown> | null = null;
let hostedIn = false;
const loadHostedPick = (): Promise<unknown> =>
  (hostedLoad ??= import('../../editor/electrical/hosted-device-pick').then(() => {
    hostedIn = true;
  }));

/** How near (elevation inches) a press must be to a device's centre to pick it: its symbol's radius and a margin. */
export const PICK_IN = 6;
/**
 * EZD-2229 (audit 2027-01-02 P4; 11 Non-functional requirements, iPad touch targets at least 44 px): a finger picks
 * within half the touch target, 22 screen pixels, of a device's centre at any zoom.
 */
export const TOUCH_PICK_PX = 22;

/**
 * The pick tolerance in elevation inches for a press by `pointerType` with `pxPerIn` screen pixels per inch: PICK_IN
 * for a mouse or pen; for a touch the larger of PICK_IN and TOUCH_PICK_PX at the current zoom.
 */
export function pickToleranceIn(pointerType: string, pxPerIn: number | null): number {
  if (pointerType !== 'touch' || pxPerIn === null || !(pxPerIn > 0)) return PICK_IN;
  return Math.max(PICK_IN, TOUCH_PICK_PX / pxPerIn);
}

/** Screen pixels the pointer moves before a press on a device becomes a drag. */
export const DRAG_PX = 6;

/** The drawn device or fixture nearest `p` within `tolerance` inches; null when none is that near. */
export function pickFaceDevice(
  devices: readonly FaceDevice[],
  p: Point,
  tolerance: number = PICK_IN,
): FaceDevice | null {
  let best: FaceDevice | null = null;
  let bestD = tolerance;
  for (const d of devices) {
    const dist = Math.hypot(d.center.x - p.x, d.center.y - p.y);
    if (dist <= bestD) {
      best = d;
      bestD = dist;
    }
  }
  return best;
}

type WallHost = { kind: 'wall' | 'run_side'; offset: number; height: number } & Record<string, unknown>;

/**
 * The model's key for `id` (ids match without case) and its wall or run side host (EZD-3054); null when it is not a
 * wall or run side device.
 */
function wallDevice(objects: Objects, id: string): { key: string; host: WallHost } | null {
  for (const [key, v] of objects) {
    if (key.toLowerCase() !== id.toLowerCase()) continue;
    if (v.type !== 'device') return null;
    const host = (v.data.geometry as { host?: unknown } | undefined)?.host as WallHost | undefined;
    if (
      (host?.kind !== 'wall' && host?.kind !== 'run_side') ||
      typeof host.offset !== 'number' ||
      typeof host.height !== 'number'
    )
      return null;
    return { key, host };
  }
  return null;
}

/** The one change that moves device `id` to `place`; null when it is not a wall or run side device or is there. */
export function dragChange(objects: Objects, id: string, place: FacePlace): Change | null {
  const found = wallDevice(objects, id);
  if (found === null) return null;
  const { key, host } = found;
  if (host.offset === place.offset && host.height === place.height) return null;
  const v = objects.get(key)!;
  const geometry = v.data.geometry as Record<string, unknown>;
  return {
    id: key,
    value: {
      ...v,
      data: { ...v.data, geometry: { ...geometry, host: { ...host, ...place } } },
    },
  };
}

/** `model` with device `id` drawn at `place` (the drag's preview); the model itself is not changed. */
export function previewModel(
  model: readonly ModelObject[],
  id: string,
  place: FacePlace,
): ModelObject[] {
  return model.map((o) => {
    if (o.type !== 'device' || o.id.toLowerCase() !== id.toLowerCase()) return o;
    const host = o.data.geometry.host;
    if (host?.kind !== 'wall' && host?.kind !== 'run_side') return o;
    return {
      ...o,
      data: { ...o.data, geometry: { ...o.data.geometry, host: { ...host, ...place } } },
    } as ModelObject;
  });
}

export type DeviceDragDeps = {
  readonly store: Pick<ModelStore, 'getState' | 'applyEdit'>;
  readonly selection: { select(ids: readonly string[]): void; clear(): void };
};

/** The drag in progress: the device, where it started, and where it is now (null until the pointer moved DRAG_PX). */
export type DeviceDragPreview = { readonly id: string; readonly place: FacePlace };

export type DeviceDrag = {
  /**
   * A press at elevation point `p` (screen point `screen`) on `face` among the drawn `devices`: selects what it hits
   * (or clears the selection) and, when `mayEdit` and it is a wall device, starts a drag. Returns the id it hit.
   * `tolerance` is the pick distance in inches (pickToleranceIn; PICK_IN when left out).
   */
  press(
    face: DragFace,
    devices: readonly FaceDevice[],
    p: Point,
    screen: Point,
    mayEdit: boolean,
    tolerance?: number,
  ): string | null;
  /** The pointer is at elevation point `p` (screen point `screen`): the drag's place, or null while there is none. */
  move(p: Point, screen: Point): DeviceDragPreview | null;
  /** The pointer is up: writes the drag's place as one change when it moved the device. The id moved, or null. */
  release(): string | null;
  /** Esc: drops the drag in progress, the model unchanged. True when there was one. */
  cancel(): boolean;
  /** The drag's place now, or null. */
  preview(): DeviceDragPreview | null;
};

/** EZD-3054: what a drag reads of the face it is on: a wall face, or a run side's frame (runSideDragFace). */
export type DragFace = Pick<ElevationFace, 'frame' | 'insideLength' | 'height'>;

type Press = {
  readonly face: DragFace;
  readonly id: string;
  readonly start: FacePlace;
  readonly p0: Point;
  readonly s0: Point;
  dragging: boolean;
  place: FacePlace | null;
};

export function createDeviceDrag(deps: DeviceDragDeps): DeviceDrag {
  let press: Press | null = null;
  // Each press's number: a select held for the pick module is made only if no press came after it.
  let presses = 0;
  void loadHostedPick().catch(() => {});
  const previewOf = (): DeviceDragPreview | null =>
    press === null || press.place === null ? null : { id: press.id, place: press.place };
  return {
    press(face, devices, p, screen, mayEdit, tolerance = PICK_IN) {
      press = null;
      const n = ++presses;
      const hit = pickFaceDevice(devices, p, tolerance);
      if (hit === null) {
        deps.selection.clear();
        return null;
      }
      deps.selection.select([hit.objectId]);
      if (!hostedIn) {
        const id = hit.objectId;
        // After the load, one task more, so the index's own reaction to it has put the device in first.
        void loadHostedPick()
          .then(() => new Promise((done) => setTimeout(done, 0)))
          .then(() => {
            if (n === presses) deps.selection.select([id]);
          })
          .catch(() => {});
      }
      const found = mayEdit ? wallDevice(deps.store.getState().objects, hit.objectId) : null;
      if (found !== null)
        press = {
          face,
          id: found.key,
          start: { offset: found.host.offset, height: found.host.height },
          p0: p,
          s0: screen,
          dragging: false,
          place: null,
        };
      return hit.objectId;
    },
    move(p, screen) {
      if (press === null) return null;
      if (!press.dragging && Math.hypot(screen.x - press.s0.x, screen.y - press.s0.y) < DRAG_PX)
        return null;
      press.dragging = true;
      press.place = faceDragPlace(press.face, press.start, p.x - press.p0.x, p.y - press.p0.y);
      return previewOf();
    },
    release() {
      const done = press;
      press = null;
      if (done === null || done.place === null) return null;
      const change = dragChange(deps.store.getState().objects, done.id, done.place);
      if (change === null) return null;
      deps.store.applyEdit([change]);
      return done.id;
    },
    cancel() {
      const had = press !== null && press.dragging;
      press = null;
      return had;
    },
    preview: previewOf,
  };
}

// EZD-3056 (2.5D build spec "UI requirements > Accessibility": "Every action has a keyboard path"; ticket record: "with
// a device selected, the arrow keys move it 1" along the wall or in height per press (each press one undo step)";
// AC-EZD-3056-2): the arrow keys on a selected device, in the face's frame as a drag is (faceDragPlace): Right is
// +1" of elevation x (the stored offset goes the face's way, so it falls on a mirrored face), Up is +1" of height,
// held inside the face as a drag is.

/** The elevation x and height steps of an arrow key; null for any other key. */
export function arrowStep(key: string): { dx: number; dy: number } | null {
  switch (key) {
    case 'ArrowRight':
      return { dx: 1, dy: 0 };
    case 'ArrowLeft':
      return { dx: -1, dy: 0 };
    case 'ArrowUp':
      return { dx: 0, dy: 1 };
    case 'ArrowDown':
      return { dx: 0, dy: -1 };
    default:
      return null;
  }
}

/** The one change an arrow key makes to wall or run side device `id` on `face`; null for no move. */
export function nudgeChange(objects: Objects, face: DragFace, id: string, key: string): Change | null {
  const step = arrowStep(key);
  if (step === null) return null;
  const found = wallDevice(objects, id);
  if (found === null) return null;
  const start = { offset: found.host.offset, height: found.host.height };
  return dragChange(objects, id, faceDragPlace(face, start, step.dx, step.dy));
}
