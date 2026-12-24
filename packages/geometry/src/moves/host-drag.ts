// EZD-3070 (2.5D build spec "Input and editing > Editing": "Dragging moves along the host (cabinets and openings along
// their wall, devices on the wall face, island cabinets and ceiling items freely)"; AC-EZD-3070-1 to -3;
// vault/build/assumptions/EZD-3070.md): a Plan drag of a hosted item changes only its offset along its host. The
// pointer is projected on the wall's inside-face line (the wall's stored line, EZD-3015), however far from the wall it
// is, and the offset is kept inside the face's inside length (walls/frame.ts wallInsideRange): a drag past the wall's
// end stops with the item's edge at the inside end. A wall cabinet's drop keeps EZD-3019's zone rule: a drop on a spot
// a cabinet in its zone holds goes to the nearest free side, and with no free side wide enough it returns to its start.
// (cabinets/placement.ts is not used: it carries the editor's message keys, which every page would then load.)
// A cabinet on an island or peninsula run moves its plan position freely. Pure: never mutates its input.
import { cabinetsOnWall, type CabinetOnWall } from '../cabinets/hosting';
import { cabinetOnWallHeights, tallTakesUpperZone, type ZoneSpan } from '../cabinets/zones';
import type { CabinetRunMember } from '../cabinets/run';
import { moveDevicePlace } from '../electrical/device-move';
import type { HasDeviceData } from '../electrical/device-place';
import type { ModelObject, Point } from '../schema';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { clamp } from '../vec';
import { offsetOfPoint, pointAtOffset, wallInsideRange } from '../walls/frame';
import { wallLength, type WallObject } from '../walls/wall';

const tol = COMPARISON_TOLERANCE_IN;
const lower = (s: string) => s.toLowerCase();

const wallsOf = (objects: readonly ModelObject[], level: string): WallObject[] =>
  objects.filter(
    (o): o is WallObject => o.type === 'wall' && lower(o.data.level) === lower(level),
  );

const findWall = (objects: readonly ModelObject[], id: string): WallObject | undefined =>
  objects.find((o): o is WallObject => o.type === 'wall' && lower(o.id) === lower(id));

// The face's inside range, else the whole wall (a zero-length wall has none).
function insideRange(
  wall: WallObject,
  side: 'left' | 'right' | undefined,
  objects: readonly ModelObject[],
): readonly [number, number] {
  return (
    wallInsideRange(wall, side, wallsOf(objects, wall.data.level)) ?? [
      0,
      wallLength(wall.data.geometry),
    ]
  );
}

/**
 * A device moved by `delta` in a Plan drag (moveDevicePlace): a wall device slides along its face, its offset kept
 * inside the face's inside length, and keeps its height; a run-side device slides along its side; a floor, ceiling or
 * unhosted device (a ceiling light) moves its point freely. Null when it stays where it is.
 */
export function dragDevice<T extends HasDeviceData>(
  device: T,
  objects: readonly ModelObject[],
  delta: Point,
): T | null {
  const host = device.data.geometry.host;
  const moved = moveDevicePlace(device, objects, delta);
  if (host?.kind !== 'wall') return moved;
  const wall = findWall(objects, host.wallId);
  if (wall === undefined) return moved;
  // Projected along the wall, however far the pointer is from it.
  const from = pointAtOffset(wall, host.offset, host.side);
  const along = offsetOfPoint(wall, { x: from.x + delta.x, y: from.y + delta.y });
  const [lo, hi] = insideRange(wall, host.side, objects);
  const offset = Math.max(0, clamp(along, lo, hi));
  if (Math.abs(offset - host.offset) <= tol) return null;
  return {
    ...device,
    data: { ...device.data, geometry: { host: { ...host, offset } } },
  } as T;
}

/**
 * A cabinet run member moved by `delta` in a Plan drag, or null when it stays where it is (no geometry, host not in
 * the model, no room at the drop, or the same place). A wall-hosted member: its new start offset is its old one plus
 * the delta's part along the wall, kept inside the face's inside length; a spot a cabinet in its zone holds moves it to
 * the nearest free side (itself left out), and with none wide enough it returns to its start. A member on an island or peninsula
 * run that has its own position moves it by the delta.
 */
export function dragCabinet(
  cabinet: CabinetRunMember,
  objects: readonly ModelObject[],
  delta: Point,
): CabinetRunMember | null {
  if (!Number.isFinite(delta.x) || !Number.isFinite(delta.y)) return null;
  const g = cabinet.data.geometry;
  if (g === undefined) return null;
  const host = g.host;
  if (host.kind === 'run') {
    const p = g.position;
    if (p === undefined || Math.hypot(delta.x, delta.y) <= tol) return null;
    return {
      ...cabinet,
      data: { ...cabinet.data, geometry: { ...g, position: { x: p.x + delta.x, y: p.y + delta.y } } },
    } as CabinetRunMember;
  }
  const wall = findWall(objects, host.wallId);
  if (wall === undefined) return null;
  const width = cabinet.data.attributes.width;
  const from = pointAtOffset(wall, g.offset, host.side);
  const along = offsetOfPoint(wall, { x: from.x + delta.x, y: from.y + delta.y });
  const [lo, hi] = insideRange(wall, host.side, objects);
  const start = clamp(along, lo, Math.max(lo, hi - width));
  const self = lower(cabinet.id);
  const onFace = cabinetsOnWall(objects, wall.id, host.side);
  const me: CabinetOnWall = onFace.find((c) => lower(c.cabinet.id) === self) ?? {
    cabinet,
    offset: g.offset,
    group: 'base',
  };
  const spans = zoneObstacles(
    me,
    onFace.filter((c) => lower(c.cabinet.id) !== self),
    objects,
  );
  const placed = nearestFree(start, width, spans, lo, hi);
  if (placed === null) return null;
  const offset = Math.max(0, placed);
  if (Math.abs(offset - g.offset) <= tol) return null;
  return {
    ...cabinet,
    data: { ...cabinet.data, geometry: { ...g, offset } },
  } as CabinetRunMember;
}

const isFloor = (c: CabinetOnWall) => c.group !== 'wall';

// The spans along the face the dragged cabinet must keep clear of, by EZD-3019's zones: floor against floor, wall
// cabinet against wall cabinet, and a tall cabinet against a wall cabinet whose bottom is below its top.
function zoneObstacles(
  me: CabinetOnWall,
  others: readonly CabinetOnWall[],
  objects: readonly ModelObject[],
): ZoneSpan[] {
  const mine = cabinetOnWallHeights(me, objects);
  return others
    .filter((c) => {
      if (isFloor(c) === isFloor(me)) return true;
      if (me.group === 'tall' && c.group === 'wall')
        return tallTakesUpperZone(mine, cabinetOnWallHeights(c, objects));
      if (me.group === 'wall' && c.group === 'tall')
        return tallTakesUpperZone(cabinetOnWallHeights(c, objects), mine);
      return false;
    })
    .map((c): ZoneSpan => [c.offset, c.offset + c.cabinet.data.attributes.width]);
}

const overlaps = (s: number, width: number, spans: readonly ZoneSpan[]): boolean =>
  spans.some(([a, b]) => Math.min(s + width, b) - Math.max(s, a) > tol);

// The start itself when it is clear; else the nearest start in a free stretch of [lo, hi] wide enough, which lies
// against what it overlapped; null when there is none.
function nearestFree(
  start: number,
  width: number,
  spans: readonly ZoneSpan[],
  lo: number,
  hi: number,
): number | null {
  if (!overlaps(start, width, spans)) return start;
  const sorted = [...spans].sort((a, b) => a[0] - b[0]);
  const gaps: ZoneSpan[] = [];
  let at = lo;
  for (const [a, b] of sorted) {
    if (a > at) gaps.push([at, Math.min(a, hi)]);
    at = Math.max(at, b);
  }
  if (at < hi) gaps.push([at, hi]);
  let best: number | null = null;
  for (const [a, b] of gaps) {
    if (b - a < width - tol) continue;
    const s = Math.min(Math.max(start, a), b - width);
    if (best === null || Math.abs(s - start) < Math.abs(best - start) - tol) best = s;
  }
  return best;
}
