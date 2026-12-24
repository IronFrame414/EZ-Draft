// EZD-3103 (2.5D build spec "Takeoff > Finish and fixture quantities": "Ceiling: floor area; vaulted ceilings use
// their sloped area"; AC-EZD-3103-1 to -3; vault/build/assumptions/EZD-3103.md): a room's ceiling area in square
// inches, from its one ceiling record (EZD-3010). A flat, soffit or tray ceiling is the floor area (the room
// outline's area). A vaulted ceiling (vaulted or single slope, with a ridge above its low height) is the area of its
// sloped planes: the plan area on each side of the ridge line, stretched by that side's slope, sqrt(run^2 + rise^2) /
// run, where run is the side's distance from the ridge line to its farthest point and rise is the high height less
// the low height (the surface the 3D ceiling and the wall tops use, scene3d/ceiling-mesh.ts ceilingSurface). A side
// with no run (a single slope's ridge on an edge) has no area.
import type { ModelObject, Point, RoomData } from '../schema';
import { outlineAreaSqIn } from '../rooms/area';
import { ceilingSurface } from '../scene3d/ceiling-mesh';
import { roomCeilingRecord } from './record';

type Room = { id: string; data: RoomData };
type Wall = Extract<ModelObject, { type: 'wall' }>;

const TOL = 1e-9;

// The part of a ring where `side(p) >= 0` (Sutherland-Hodgman against one line).
function clipRing(ring: readonly Point[], side: (p: Point) => number): Point[] {
  const out: Point[] = [];
  for (let i = 0; i < ring.length; i++) {
    const a = ring[i]!;
    const b = ring[(i + 1) % ring.length]!;
    const sa = side(a);
    const sb = side(b);
    if (sa >= 0) out.push(a);
    if ((sa >= 0) !== (sb >= 0)) {
      const t = sa / (sa - sb);
      out.push({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
    }
  }
  return out;
}

/** The room's ceiling area in square inches: the floor area, or a vault's sloped area. */
export function ceilingAreaSqIn(room: Room, objects: readonly ModelObject[]): number {
  const ring = room.data.geometry.boundary;
  const floor = outlineAreaSqIn(ring);
  const record = roomCeilingRecord(room, objects);
  if (record.kind !== 'vaulted' || record.vault === null) return floor;
  const walls = objects.filter((o): o is Wall => o.type === 'wall');
  const s = ceilingSurface(room, walls);
  if (s.kind !== 'sloped') return floor;
  const rise = s.ridge - s.low;
  const along = (p: Point) => p.x * s.normal.x + p.y * s.normal.y - s.at;
  let area = 0;
  for (const [sign, run] of [
    [1, s.hi],
    [-1, -s.lo],
  ] as const) {
    if (run <= TOL) continue;
    const plan = outlineAreaSqIn(clipRing(ring, (p) => sign * along(p)));
    area += (plan * Math.hypot(run, rise)) / run;
  }
  return area;
}
