// EZD-3013 (vault/build/assumptions/EZD-3013.md "How moving a wall or run-side device changes it"): moving a device's
// plan place. Apart from device-place.ts so the editor's first download, which places devices but does not move
// them, does not take this code (CLAUDE.md rule 11; e2e EZD-2080).
import type { DeviceData, ModelObject, Point } from '../schema';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { add, dot } from '../vec';
import { offsetOfPoint, pointAtOffset } from '../walls/frame';
import { wallLength, type WallObject } from '../walls/wall';
import { findObject, runFront, type HasDeviceData } from './device-place';

/**
 * The device after its plan place moves by `delta`, or null when it stays where it is. A wall-hosted device slides
 * along its wall: its offset becomes the new place's foot on the wall, at least 0 and at most the wall's length; it
 * keeps no point. A run-side device slides along its side the same way (front and back along the run's axis, the ends
 * toward the front), at least 0. A floor, ceiling or unhosted device moves its point. A device whose host is not in
 * `objects` moves its point when it has one.
 */
export function moveDevicePlace<T extends HasDeviceData>(
  device: T,
  objects: readonly ModelObject[],
  delta: Point,
): T | null {
  const g = device.data.geometry;
  const host = g.host;
  const withGeometry = (geometry: DeviceData['geometry']): T =>
    ({ ...device, data: { ...device.data, geometry } }) as T;
  const movePoint = () =>
    g.point === undefined ? null : withGeometry({ ...g, point: add(g.point, delta) });
  if (host === undefined || host.kind === 'floor' || host.kind === 'ceiling') return movePoint();
  if (host.kind === 'wall') {
    const wall = findObject(objects, host.wallId);
    if (wall === undefined || wall.type !== 'wall') return movePoint();
    const w = wall as WallObject;
    const from = pointAtOffset(w, host.offset, host.side);
    const along = offsetOfPoint(w, add(from, delta));
    const offset = Math.min(Math.max(0, along), wallLength(w.data.geometry));
    if (Math.abs(offset - host.offset) <= COMPARISON_TOLERANCE_IN) return null;
    return withGeometry({ host: { ...host, offset } });
  }
  const run = findObject(objects, host.runId);
  if (run === undefined || run.type !== 'cabinet_run') return movePoint();
  // EZD-3054: the offset runs left to right for a viewer outside the side (device-place.ts devicePlanPoint): along the
  // axis on the back, against it on the front, toward the front on the right end, toward the back on the left end.
  const axis = run.data.geometry.axis;
  const front = runFront(run, objects);
  const neg = (p: Point): Point => ({ x: -p.x, y: -p.y });
  const dir =
    host.side === 'back' ? axis : host.side === 'front' ? neg(axis) : host.side === 'right' ? front : neg(front);
  const offset = Math.max(0, host.offset + dot(delta, dir));
  if (Math.abs(offset - host.offset) <= COMPARISON_TOLERANCE_IN) return null;
  return withGeometry({ host: { ...host, offset } });
}
