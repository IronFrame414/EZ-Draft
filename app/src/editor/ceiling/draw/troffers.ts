// EZD-511 (S05 Recessed light "in ACT areas, troffers snap into tiles"; vault/build/assumptions.md EZD-511
// "Troffers"): the recessed lights in a room with a grid, each drawn as the tile it sits in (outline and an inset
// lens) in place of the can, over the grids. rcpList works the troffers out before it reads the floor list (a light
// with one leaves its can out); this drawer adds those the floor list holds, flagged as the can would be. Moved from
// rcp-list.ts (EZD-1917).
import {
  actGridLayout,
  actTileAt,
  pointInRing,
  type DrawingItem,
  type Point,
} from '@ezdraft/geometry';
import { devicePlanPoint } from '@ezdraft/geometry/electrical';
import { levelModelObjects } from '../../inspector/inspector-edits';
import type { Objects } from '../../model/patches';
import { gridsOn, HALF_TILE, STATUS_LAYER } from './parts/shared';
import type { CeilingDrawer } from './types';

/** EZD-511: the troffer's lens, inset from the tile's edges, in model inches. */
export const TROFFER_INSET_IN = 2;

/** Each ACT room light's troffer items, keyed by the light's id (lower case). */
export function trofferItems(
  objects: Objects,
  level: string,
  minShare: number = HALF_TILE,
): Map<string, DrawingItem[]> {
  const out = new Map<string, DrawingItem[]>();
  const grids = gridsOn(objects, level, null);
  if (grids.length === 0) return out;
  const layouts = grids.map(({ grid, room }) => ({
    ring: room.data.geometry.boundary,
    layout: actGridLayout(grid.data, room.data, minShare),
  }));
  const onLevel = levelModelObjects(objects, level);
  for (const o of onLevel) {
    if (o.type !== 'device' || o.data.attributes.kind !== 'recessed_light') continue;
    // EZD-3013: the light's plan point (devicePlanPoint); one with none has no troffer.
    const p = devicePlanPoint(o, onLevel);
    if (p === null) continue;
    const hit = layouts.find((g) => pointInRing(p, g.ring));
    if (hit === undefined) continue;
    const tile = actTileAt(hit.layout, p);
    if (tile === null) continue;
    const layer = STATUS_LAYER[o.data.status] ?? 'new';
    const c = tile.center;
    const inset = tile.corners.map((q) => {
      const d = Math.hypot(q.x - c.x, q.y - c.y);
      const k = d === 0 ? 0 : Math.max(0, d - TROFFER_INSET_IN * Math.SQRT2) / d;
      return { x: c.x + (q.x - c.x) * k, y: c.y + (q.y - c.y) * k };
    });
    const ring = (pts: readonly Point[], role: 'beyond' | 'hidden'): DrawingItem[] =>
      pts.map((from, i) => ({
        kind: 'line' as const,
        role,
        layer,
        objectId: o.id,
        from,
        to: pts[(i + 1) % pts.length]!,
      }));
    out.set(o.id.toLowerCase(), [...ring(tile.corners, 'beyond'), ...ring(inset, 'beyond')]);
  }
  return out;
}

export const drawer: CeilingDrawer = {
  id: 'troffers',
  order: 500,
  draw: ({ troffers, trofferShown, flagged }) => {
    const items: DrawingItem[] = [];
    for (const [key, list] of troffers)
      if (trofferShown.has(key))
        items.push(
          ...(flagged.has(key) ? list.map((i) => ({ ...i, layer: 'flagged' as const })) : list),
        );
    return items;
  },
};
