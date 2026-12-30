// EZD-3061 (2.5D build spec "Input and editing > Placement behavior": "Ceiling item: clicking in plan places it at the
// room's ceiling height"; "Model data > Device and fixture" host "wall id, ceiling or floor"; audit decision "Devices
// (reversal 3)"; ticket "A ceiling item stores no height of its own: its height is read from the room's ceiling record
// (EZD-3010) at its point; outside any room it reads the level's default wall height (96"). Floor items sit at 0.";
// vault/build/assumptions/EZD-3061.md): the height a floor or ceiling hosted device is at, read, never stored.
// - Floor host: 0, the floor.
// - Ceiling host: the room on the device's level whose outline holds its point, through roomCeilingRecord. Under a
//   soffit (its outline holds the point) the soffit's underside; a vaulted room the sloped surface over the point;
//   otherwise the record's height. Outside every room, DEFAULT_WALL_HEIGHT_IN (96").
// - Any other device: deviceMountHeight (a wall or run-side host's height, else its own attributes.height).
// Kept out of device-place.ts, which the editor's first download takes, so the ceiling record stays out of it.
import type { ModelObject, Point, RoomData } from '../schema';
import { pointInRing } from '../rooms/area';
import { DEFAULT_WALL_HEIGHT_IN } from '../walls/wall';
import { ceilingHeightAt, ceilingSurface } from '../scene3d/ceiling-mesh';
import { roomCeilingRecord } from '../ceiling/record';
import { deviceMountHeight, type HasDeviceData } from './device-place';

type Room = { id: string; data: RoomData };
const lower = (s: string) => s.toLowerCase();

/** The ceiling height over a plan point on a level: the room's ceiling record there, else 96". */
export function ceilingHeightOver(
  objects: readonly ModelObject[],
  level: string,
  at: Point,
): number {
  const lvl = lower(level);
  const room = objects.find(
    (o): o is Extract<ModelObject, { type: 'room' }> =>
      o.type === 'room' && lower(o.data.level) === lvl && pointInRing(at, o.data.geometry.boundary),
  ) as Room | undefined;
  if (room === undefined) return DEFAULT_WALL_HEIGHT_IN;
  const record = roomCeilingRecord(room, objects);
  const soffit = record.soffits.find((s) => pointInRing(at, s.outline));
  if (soffit !== undefined) return soffit.underside;
  if (record.kind === 'vaulted') {
    const walls = objects.filter(
      (o): o is Extract<ModelObject, { type: 'wall' }> => o.type === 'wall',
    );
    return ceilingHeightAt(ceilingSurface(room, walls), at);
  }
  return record.height;
}

/**
 * The device's centre height above the floor, inches: 0 on a floor host, the ceiling over its point on a ceiling host
 * (ceilingHeightOver), else deviceMountHeight. Null when a ceiling device has no point, or another device no height.
 */
export function hostedDeviceHeight(
  device: HasDeviceData,
  objects: readonly ModelObject[],
): number | null {
  const host = device.data.geometry.host;
  if (host?.kind === 'floor') return 0;
  if (host?.kind === 'ceiling') {
    const p = device.data.geometry.point;
    return p === undefined ? null : ceilingHeightOver(objects, device.data.level, p);
  }
  return deviceMountHeight(device);
}
