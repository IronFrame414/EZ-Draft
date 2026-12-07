// EZD-1107 (vault/build/assumptions/EZD-1107.md Settled "Align to model" "Four handles on four room corners of the
// model overlay"; Open "Which room and which four corners"): the four model corners the Align to model handles stand
// for. The room is the largest one on the floor shown (any floor when none is); its four corners are the boundary
// points nearest the four corners of its bounding box, in boundary order, on the floor's level (z). The rest of its
// boundary is the overlay's outline.
import { parseStoredObject, roomAreaSqFt, type Point } from '@ezdraft/geometry';
import type { Objects } from '../../editor/model/patches';
import type { Xyz } from './alignment';

export type AlignRoom = {
  readonly id: string;
  readonly name: string;
  /** The four corners, in boundary order. */
  readonly corners: readonly Xyz[];
  /** The whole boundary on the level, for the outline. */
  readonly outline: readonly Xyz[];
};

/** The four boundary points nearest the corners of the boundary's box, in boundary order (fewer when it has fewer). */
export function fourCorners(boundary: readonly Point[]): Point[] {
  if (boundary.length <= 4) return [...boundary];
  const xs = boundary.map((p) => p.x);
  const ys = boundary.map((p) => p.y);
  const box = [
    { x: Math.min(...xs), y: Math.min(...ys) },
    { x: Math.max(...xs), y: Math.min(...ys) },
    { x: Math.max(...xs), y: Math.max(...ys) },
    { x: Math.min(...xs), y: Math.max(...ys) },
  ];
  const picked = new Set<number>();
  for (const b of box) {
    let best = -1;
    let bestD = Infinity;
    boundary.forEach((p, i) => {
      if (picked.has(i)) return;
      const d = Math.hypot(p.x - b.x, p.y - b.y);
      if (d < bestD) {
        bestD = d;
        best = i;
      }
    });
    if (best >= 0) picked.add(best);
  }
  return [...picked].sort((a, b) => a - b).map((i) => boundary[i]!);
}

/** The room the handles stand for, or null when the model has none. */
export function alignRoom(objects: Objects, floorId: string | null, level: number): AlignRoom | null {
  const floor = floorId?.toLowerCase() ?? null;
  let best: { id: string; name: string; boundary: readonly Point[]; area: number } | null = null;
  for (const [id, v] of objects) {
    if (v.type !== 'room') continue;
    const r = parseStoredObject({ id, type: v.type, schema_version: v.schemaVersion, data: v.data });
    if (!r.ok || r.object.type !== 'room') continue;
    const room = r.object;
    if (floor !== null && room.data.level.toLowerCase() !== floor) continue;
    const boundary = room.data.geometry.boundary;
    const area = roomAreaSqFt(boundary);
    if (best === null || area > best.area)
      best = { id, name: room.data.attributes.name, boundary, area };
  }
  if (best === null) return null;
  const corners = fourCorners(best.boundary);
  if (corners.length !== 4) return null;
  const lift = (p: Point): Xyz => [p.x, p.y, level];
  return { id: best.id, name: best.name, corners: corners.map(lift), outline: best.boundary.map(lift) };
}
