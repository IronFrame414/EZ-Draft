// EZD-3071 (2.5D build spec "Input and editing > Tools by view", 3D: "place on a face: click a wall face to place a
// device at its default height, then drag on the face"; audit decision "Devices (reversal 3)" (a wall-hosted device
// has an offset and a height on the wall); AC-EZD-3071-1 to -3; vault/build/assumptions/EZD-3071.md): the 3D place on
// a face tool's model work, pure (no three, no React).
// - A click on a wall's face places a wall-hosted device (EZD-3008 geometry.host) on that face, at the click's offset
//   along the wall from its start and the kind's default mounting height (EZD-3022), not the click's height; a duplex
//   or GFCI receptacle over a counter takes the over-counter rule and its notice, as the plan toolbar and elevation do
//   (EZD-3023 receptaclePlacement).
// - A press on a wall-hosted device starts a drag on its face: the ray under the pointer meets the face's vertical
//   plane, and the device's offset and height change by the movement along the wall and up, each rounded to 1" (the
//   step the spec gives for elevation drags), from where the drag started. The device stays on its wall and face. The
//   drag makes one change, so one undo step.
import {
  CURRENT_SCHEMA_VERSION,
  offsetOfPoint,
  parseStoredObject,
  pointAtOffset,
  wallDirection,
  wallLength,
  type DeviceKind,
  type ModelObject,
  type ObjectStatus,
  type Point,
  type WallObject,
} from '@ezdraft/geometry';
import { deviceHostAllowed, receptaclePlacement } from '@ezdraft/geometry/electrical';
import { formatInches } from '../../lib/catalog/catalog';
import type { MessageParams } from '../../lib/messages';
import type { MessageKey } from '../../server/messages/catalog';
import { counterObjects } from '../../editor/electrical/device-toolbar';
import type { Change, Objects } from '../../editor/model/patches';
import { sameId } from '../../editor/shared/ids';

export type Xyz = { x: number; y: number; z: number };
export type Ray = { origin: Xyz; dir: Xyz };
type WallSide = 'left' | 'right';

// The drag's step (spec "Elevation drags snap to 1""), and the lowest height a dragged device keeps.
export const FACE_DRAG_STEP_IN = 1;
const MIN_HEIGHT_IN = 1;

const parse = (id: string, v: { type: string; schemaVersion: number; data: Record<string, unknown> }) => {
  const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
  return r.ok ? r.object : null;
};

function find(objects: Objects, id: string, type: string): [string, ModelObject] | null {
  for (const [k, v] of objects) {
    if (!sameId(k, id)) continue;
    if (v.type !== type) return null;
    const o = parse(k, v);
    return o === null ? null : [k, o];
  }
  return null;
}

const roundStep = (n: number) => Math.round(n / FACE_DRAG_STEP_IN) * FACE_DRAG_STEP_IN;

export type FacePlacement = {
  change: Change;
  /** The placement notice when a rule changed what was clicked (the over-counter rule). */
  message: { key: MessageKey; params: MessageParams } | null;
};

/**
 * The device a click on wall `wallId`'s `side` face at model point `at` places, or null when the wall is not in the
 * model or the kind may not sit on a wall. The offset is the click's foot along the wall from its start, held to the
 * wall's length. The height is the kind's default (the project's Defaults, `mounting`), or for a receptacle over a
 * counter the over-counter height as a GFCI; a kind with no default height takes the click's height above its floor
 * (`clickHeight`), to 1".
 */
export function placeOnFace(input: {
  objects: Objects;
  wallId: string;
  side: WallSide;
  at: Point;
  clickHeight: number;
  kind: DeviceKind;
  mounting: Readonly<Record<string, unknown>> | null | undefined;
  newId: () => string;
  status: ObjectStatus;
}): FacePlacement | null {
  const { objects, kind } = input;
  if (!deviceHostAllowed(kind, 'wall')) return null;
  const found = find(objects, input.wallId, 'wall');
  if (found === null) return null;
  const [wallId, model] = found;
  const wall = model as WallObject;
  const level = wall.data.level;
  const length = wallLength(wall.data.geometry);
  const offset = Math.min(Math.max(0, offsetOfPoint(wall, input.at)), length);
  const placed = receptaclePlacement({
    objects: counterObjects(objects, level),
    defaults: input.mounting,
    host: { kind: 'wall', wallId, side: input.side },
    offset,
    kind,
  });
  const height = placed.height ?? Math.max(MIN_HEIGHT_IN, roundStep(input.clickHeight));
  const id = input.newId();
  const data = {
    geometry: { host: { kind: 'wall', wallId, side: input.side, offset, height } },
    status: input.status,
    level,
    attributes: { kind: placed.kind },
  };
  if (parse(id, { type: 'device', schemaVersion: CURRENT_SCHEMA_VERSION, data }) === null) return null;
  return {
    change: { id, value: { type: 'device', schemaVersion: CURRENT_SCHEMA_VERSION, data } },
    message:
      placed.message === null
        ? null
        : {
            key: 'office.ceiling.device.over_counter',
            params: { height: formatInches(placed.message.height) },
          },
  };
}

/** Where a ray meets the vertical plane through `point` with plan normal `normal`; null when it runs along it. */
export function rayOnPlane(ray: Ray, point: Xyz, normal: Point): Xyz | null {
  const denom = ray.dir.x * normal.x + ray.dir.y * normal.y;
  if (Math.abs(denom) < 1e-9) return null;
  const t = ((point.x - ray.origin.x) * normal.x + (point.y - ray.origin.y) * normal.y) / denom;
  if (!(t > 0)) return null;
  return {
    x: ray.origin.x + ray.dir.x * t,
    y: ray.origin.y + ray.dir.y * t,
    z: ray.origin.z + ray.dir.z * t,
  };
}

export type FaceDrag = {
  readonly deviceId: string;
  readonly wallId: string;
  readonly side: WallSide;
  readonly offset: number;
  readonly height: number;
  /** Where the drag started on the face's plane, model inches. */
  readonly from: Xyz;
  /** The wall's direction and the face's plan normal. */
  readonly along: Point;
  readonly normal: Point;
  readonly length: number;
};

/**
 * The drag a press on device `deviceId` starts, with `ray` the ray under the press; null when the device is not
 * wall-hosted, its wall is not in the model, or the ray misses the face's plane.
 */
export function startFaceDrag(objects: Objects, deviceId: string, ray: Ray): FaceDrag | null {
  const device = find(objects, deviceId, 'device');
  if (device === null) return null;
  const host = (device[1].data as { geometry: { host?: unknown } }).geometry.host as
    | { kind: 'wall'; wallId: string; side: WallSide; offset: number; height: number }
    | { kind: string }
    | undefined;
  if (host === undefined || host.kind !== 'wall') return null;
  const h = host as { wallId: string; side: WallSide; offset: number; height: number };
  const wallFound = find(objects, h.wallId, 'wall');
  if (wallFound === null) return null;
  const wall = wallFound[1] as WallObject;
  const u = wallDirection(wall);
  if (u === null) return null;
  const normal = { x: -u.y, y: u.x };
  const on = pointAtOffset(wall, h.offset, h.side);
  const from = rayOnPlane(ray, { x: on.x, y: on.y, z: 0 }, normal);
  if (from === null) return null;
  return {
    deviceId: device[0],
    wallId: wallFound[0],
    side: h.side,
    offset: h.offset,
    height: h.height,
    from,
    along: u,
    normal,
    length: wallLength(wall.data.geometry),
  };
}

/**
 * The device's offset and height for a drag that moved by `delta` on the face (model inches): the offset by the move
 * along the wall and the height by the move up, each rounded to 1" from where the drag started; the offset held
 * between the wall's start and end, the height at least 1".
 */
export function faceDragPlace(drag: FaceDrag, delta: Xyz): { offset: number; height: number } {
  const along = delta.x * drag.along.x + delta.y * drag.along.y;
  return {
    offset: Math.min(Math.max(0, drag.offset + roundStep(along)), drag.length),
    height: Math.max(MIN_HEIGHT_IN, drag.height + roundStep(delta.z)),
  };
}

/** The drag's place for the ray under the pointer now; null when the ray misses the face's plane. */
export function faceDragAt(drag: FaceDrag, ray: Ray): { offset: number; height: number } | null {
  const p = rayOnPlane(ray, drag.from, drag.normal);
  if (p === null) return null;
  return faceDragPlace(drag, { x: p.x - drag.from.x, y: p.y - drag.from.y, z: p.z - drag.from.z });
}

/** The one change a drag that ends at `place` makes; null when the device did not move or is gone. */
export function faceDragChange(
  objects: Objects,
  drag: FaceDrag,
  place: { offset: number; height: number },
): Change | null {
  if (place.offset === drag.offset && place.height === drag.height) return null;
  let key: string | null = null;
  for (const k of objects.keys()) if (sameId(k, drag.deviceId)) key = k;
  const value = key === null ? undefined : objects.get(key);
  if (key === null || value === undefined) return null;
  const g = value.data.geometry as { host: Record<string, unknown> };
  const data = {
    ...value.data,
    geometry: { ...g, host: { ...g.host, offset: place.offset, height: place.height } },
  };
  if (parse(key, { ...value, data }) === null) return null;
  return { id: key, value: { ...value, data } };
}

/** One object under a 3D click (scene.ts Picked3d, as this file reads it). */
export type FaceHit = { id: string; type: string; surface: string | null; point: Xyz };

const dist = (a: Xyz, b: Xyz) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * The wall face a click is on: the wall face among `hits` when it is the nearest of them to the eye (so a click on a
 * cabinet or a device in front of a wall places nothing), with the click's model point. Null otherwise.
 */
export function wallFaceHit(
  hits: readonly FaceHit[],
  eye: Xyz,
): { wallId: string; side: WallSide; point: Xyz } | null {
  const face = hits.find((h) => h.type === 'wall' && (h.surface === 'left' || h.surface === 'right'));
  if (face === undefined) return null;
  const d = dist(face.point, eye);
  if (hits.some((h) => h !== face && dist(h.point, eye) < d)) return null;
  return { wallId: face.id, side: face.surface as WallSide, point: face.point };
}

/** The device under a press: the nearest hit when it is a device. */
export function deviceHit(hits: readonly FaceHit[], eye: Xyz): string | null {
  let best: FaceHit | null = null;
  for (const h of hits) if (best === null || dist(h.point, eye) < dist(best.point, eye)) best = h;
  return best !== null && best.type === 'device' ? best.id : null;
}
