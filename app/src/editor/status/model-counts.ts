// EZD-3067 (2.5D build spec "UI requirements > Screen layout": "Status bar: snap, cursor position in feet and inches,
// model counts"; AC-EZD-3067-1): the counts of walls, openings, cabinets and devices on the open floor. Reads the raw
// `data.level` (any case), as EmptyPlanHint does, so no object is parsed. A cabinet is one cabinet box; runs,
// fillers, panels, corners, shelves and trim are not counted (vault/build/assumptions/EZD-3067.md).
import type { Objects } from '../model/patches';

export type ModelCounts = {
  readonly walls: number;
  readonly openings: number;
  readonly cabinets: number;
  readonly devices: number;
};

const KIND: Readonly<Record<string, keyof ModelCounts>> = {
  wall: 'walls',
  opening: 'openings',
  cabinet_box: 'cabinets',
  device: 'devices',
};

// `floorId` undefined counts every floor (an editor without the floor view); null (no floor) counts nothing.
export function modelCounts(objects: Objects, floorId: string | null | undefined): ModelCounts {
  const counts = { walls: 0, openings: 0, cabinets: 0, devices: 0 };
  if (floorId === null) return counts;
  const want = floorId?.toLowerCase();
  for (const value of objects.values()) {
    const kind = KIND[value.type];
    if (kind === undefined) continue;
    if (want !== undefined) {
      const level = (value.data as { level?: unknown } | null)?.level;
      if (typeof level !== 'string' || level.toLowerCase() !== want) continue;
    }
    counts[kind] += 1;
  }
  return counts;
}
