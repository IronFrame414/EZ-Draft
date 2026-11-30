// EZD-511 (S05 Controls "Acoustical grid"; board S05Ceiling laundry grid in thin lines; AC-EZD-511-1): each grid on a
// shown room draws its mains and cross tees in thin lines clipped to the room, and its start point as a small circle,
// under everything else on the ceiling. Moved from rcp-list.ts (EZD-1917).
import {
  actBorderWarnings,
  actGridLayout,
  actGridSegments,
  pointInRing,
  type DrawingItem,
  type DrawingLayer,
  type Point,
} from '@ezdraft/geometry';
import type { Objects } from '../../model/patches';
import { gridsOn, HALF_TILE } from './parts/shared';
import type { CeilingDrawer } from './types';

/** EZD-511: the start mark's radius and the box it picks by, in model inches. */
export const ACT_START_MARK_IN = 3;

/** The parts of segment a-b inside the ring (a room outline), in order. */
export function clipToRing(a: Point, b: Point, ring: readonly Point[]): [Point, Point][] {
  const ts = [0, 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    const ex = q.x - p.x;
    const ey = q.y - p.y;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-12) continue;
    const t = ((p.x - a.x) * ey - (p.y - a.y) * ex) / den;
    const u = ((p.x - a.x) * dy - (p.y - a.y) * dx) / den;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
  }
  ts.sort((x, y) => x - y);
  const at = (t: number): Point => ({ x: a.x + dx * t, y: a.y + dy * t });
  const out: [Point, Point][] = [];
  for (let i = 0; i + 1 < ts.length; i++) {
    if (ts[i + 1]! - ts[i]! < 1e-9) continue;
    if (pointInRing(at((ts[i]! + ts[i + 1]!) / 2), ring)) out.push([at(ts[i]!), at(ts[i + 1]!)]);
  }
  return out;
}

/**
 * The grids on the shown rooms: mains and cross tees clipped to the room, and the start mark. A grid whose override
 * leaves a border under the minimum is on the flagged layer (as the EZD-505 beam warning).
 */
export function actGridItems(
  objects: Objects,
  level: string,
  rooms: ReadonlySet<string>,
  minShare: number = HALF_TILE,
): DrawingItem[] {
  const items: DrawingItem[] = [];
  for (const { grid, room } of gridsOn(objects, level, rooms)) {
    const layout = actGridLayout(grid.data, room.data, minShare);
    const layer: DrawingLayer =
      actBorderWarnings(grid.data, layout).length > 0 ? 'flagged' : 'rooms';
    for (const [a, b] of actGridSegments(layout))
      for (const [from, to] of clipToRing(a, b, room.data.geometry.boundary))
        items.push({ kind: 'line', role: 'dimension', layer, objectId: grid.id, from, to });
    items.push({
      kind: 'arc',
      role: 'beyond',
      layer,
      objectId: grid.id,
      center: layout.start,
      radius: ACT_START_MARK_IN,
      startAngle: 0,
      endAngle: Math.PI * 2,
    });
  }
  return items;
}

export const drawer: CeilingDrawer = {
  id: 'act-grid',
  order: 400,
  draw: ({ objects, level, rooms, actMinShare }) =>
    actGridItems(objects, level, rooms, actMinShare),
};
