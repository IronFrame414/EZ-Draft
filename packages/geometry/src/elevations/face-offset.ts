// EZD-3049 (2.5D build spec "Input and editing > Placement behavior": "Device in elevation: clicking the wall places the
// item at the click's offset and its default height, not the click's height"; AC-EZD-3049-3): the offset along the
// wall that an elevation x stands for, the inverse of the face frame (EZD-3016) faceDevices draws with. On a face that
// is not mirrored the offset is x; on a mirrored one it is inside length - x. An x outside the face's inside length
// (0 to insideLength, ends included) is on no part of the wall face and gives null. The click's y is not read.
import type { CabinetRun } from '../cabinets/run';
import { deviceHostAllowed } from '../electrical/device-kinds';
import { receptaclePlacement } from '../electrical/mounting';
import type { DeviceKind, DeviceRunSide, ModelObject, ObjectStatus } from '../schema';
import type { ElevationFace } from './faces';
import { runSideElevation, type RunSideElevation } from './run-side-elevation';

/** The offset (inches from the wall's start along its line) under elevation x on `face`; null outside the face. */
export function faceOffsetAt(
  face: Pick<ElevationFace, 'frame' | 'insideLength'>,
  x: number,
): number | null {
  if (!Number.isFinite(x) || x < 0 || x > face.insideLength) return null;
  // x = frame.offset + frame.along * offset, with along 1 or -1 (+ 0 stores 0, never -0).
  return (x - face.frame.offset) * face.frame.along + 0;
}

// EZD-3051 (2.5D build spec "Input and editing > Placement behavior": "It is then dragged to adjust offset and height
// in 1" steps"; "Editing": "Dragging moves ... devices on the wall face"; AC-EZD-3051-1, -3): where a drag on `face`
// puts a wall device that started at (offset, height) when the pointer has moved (dx, dy) elevation inches (x left to
// right for the viewer, y up). The offset moves with dx through the face's frame (against it on a mirrored face) and
// the height with dy; each is rounded to the nearest 1" and then held inside the face: the offset from 0 to the inside
// length (ends included, so a drag past the end stops at the inside length even when it is not a whole inch), the
// height from 1" up to the last whole inch below the wall's height (vault/build/assumptions/EZD-3051.md).

/** A wall device's place on its face: inches along the wall's line from its start, and height to centre. */
export type FacePlace = { readonly offset: number; readonly height: number };

/** The place a drag of (dx, dy) elevation inches gives a device that started at `start` on `face`. */
export function faceDragPlace(
  face: Pick<ElevationFace, 'frame' | 'insideLength' | 'height'>,
  start: FacePlace,
  dx: number,
  dy: number,
): FacePlace {
  const offset = Math.round(start.offset + dx * face.frame.along);
  const height = Math.round(start.height + dy);
  const top = Math.max(1, Math.ceil(face.height) - 1);
  return {
    offset: Math.min(face.insideLength, Math.max(0, offset)) + 0,
    height: Math.min(top, Math.max(1, height)),
  };
}

// EZD-3054 (decision "Spec Q9": "devices are placed on an island or peninsula side in its elevation the same way as on
// a wall; the device's host is the run and the side"; ticket record; AC-EZD-3054-1, -4;
// vault/build/assumptions/EZD-3054.md): placing on a side of an island or peninsula run. The offset is measured from
// the cabinets' end at the viewer's left (RunSideElevation.cabinetStart), so x = cabinetStart + offset, from 0 to the
// cabinets' length (ends included); the overhang past either end and the click's y are not read. The height is the
// kind's mounting default (receptaclePlacement with a run side host: the over-counter rule does not apply there, the
// device is on the cabinet side below the counter). A peninsula's attached end, a wall run, a missing run, a kind
// that may not sit on a run side or one with no default height is refused (null).

/** The offset along the run side under elevation x; null off the cabinets' length. */
export function runSideOffsetAt(
  side: Pick<RunSideElevation, 'cabinetStart' | 'cabinetLength'>,
  x: number,
): number | null {
  if (!Number.isFinite(x)) return null;
  const offset = x - side.cabinetStart;
  return offset < 0 || offset > side.cabinetLength ? null : offset + 0;
}

/**
 * The face frame a run side device drags in (faceDragPlace): offsets from the viewer's left end of the cabinets, not
 * mirrored, held to the cabinets' length; the height held below the counter's underside (the drawing's top when there
 * is no counter).
 */
export function runSideDragFace(
  side: Pick<RunSideElevation, 'cabinetStart' | 'cabinetLength' | 'counters' | 'top'>,
): Pick<ElevationFace, 'frame' | 'insideLength' | 'height'> {
  const under = side.counters.length === 0 ? side.top : Math.min(...side.counters.map((c) => c.bottom));
  return {
    frame: { offset: side.cabinetStart, along: 1 },
    insideLength: side.cabinetLength,
    height: under,
  };
}

/** A device placed on a run side: its stored data (geometry, status, level, attributes), unparsed. */
export type RunSideDeviceData = {
  readonly geometry: {
    readonly host: {
      readonly kind: 'run_side';
      readonly runId: string;
      readonly side: DeviceRunSide;
      readonly offset: number;
      readonly height: number;
    };
  };
  readonly status: ObjectStatus;
  readonly level: string;
  readonly attributes: { readonly kind: DeviceKind };
};

/** The device of `kind` placed on `host` (a run and side) at `offset`; null when the placement is refused. */
export function runSideDevicePlacement(input: {
  readonly objects: readonly ModelObject[];
  readonly host: { readonly runId: string; readonly side: DeviceRunSide };
  readonly offset: number;
  readonly kind: DeviceKind;
  readonly defaults: Readonly<Record<string, unknown>> | null | undefined;
  readonly status: ObjectStatus;
}): RunSideDeviceData | null {
  const { objects, host, offset, kind } = input;
  if (!deviceHostAllowed(kind, 'run_side') || !Number.isFinite(offset)) return null;
  const run = objects.find(
    (o): o is CabinetRun => o.type === 'cabinet_run' && o.id.toLowerCase() === host.runId.toLowerCase(),
  );
  if (run === undefined) return null;
  // Null for a wall run and for a peninsula's attached end (it has no elevation).
  const drawn = runSideElevation(objects, run.id, host.side);
  if (drawn === null || offset < 0 || offset > drawn.cabinetLength) return null;
  const placed = receptaclePlacement({
    objects,
    defaults: input.defaults,
    host: { kind: 'run_side' },
    offset,
    kind,
  });
  if (placed.height === null) return null;
  return {
    geometry: {
      host: { kind: 'run_side', runId: run.id, side: host.side, offset: offset + 0, height: placed.height },
    },
    status: input.status,
    level: run.data.level,
    attributes: { kind: placed.kind },
  };
}
