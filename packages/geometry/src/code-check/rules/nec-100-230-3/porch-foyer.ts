// EZD-670 (Q-0791; vault/build/assumptions/EZD-670.md Settled "NE2-108 within 4 in. of the dwelling and accessible",
// "NE2-115 wall space and area"): the plan readings NE2-108 (porch) and NE2-115 (foyer) add to the slot. Pure.
import { outlineAreaSqIn, pointInRing } from '../../../rooms/area';
import type { ModelDocument, ModelObject, Point } from '../../../schema';
import { distanceToEdge, live, sameId, sameLevel, tol, type Room } from '../nec-240-410-3/nec';

type Wall = Extract<ModelObject, { type: 'wall' }>;

// As the alteration scope's border test (../../scope.ts): an outline edge parallel to the wall, its middle within the
// wall's thickness of the wall's line (outlines are on the inside finished faces, Q-0559).
const BORDER_TOLERANCE_IN = 0.01;
const PARALLEL_SIN_TOLERANCE = 0.02;

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

/** The room has an outline edge along the wall. */
function borders(wall: Wall, room: Room): boolean {
  const { start, end } = wall.data.geometry;
  const wx = end.x - start.x;
  const wy = end.y - start.y;
  const wLen = Math.hypot(wx, wy);
  if (wLen === 0) return false;
  const reach = wall.data.attributes.thickness + BORDER_TOLERANCE_IN;
  const ring = room.data.geometry.boundary;
  return ring.some((a, i) => {
    const b = ring[(i + 1) % ring.length] as Point;
    const ex = b.x - a.x;
    const ey = b.y - a.y;
    const eLen = Math.hypot(ex, ey);
    if (eLen === 0 || Math.abs(ex * wy - ey * wx) / (eLen * wLen) > PARALLEL_SIN_TOLERANCE) return false;
    return distanceToSegment({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, start, end) <= reach;
  });
}

/**
 * NE2-108 "within 4 in. horizontally of the dwelling": one of the porch's edges lies along a live wall that also bounds
 * another room (not a Porch or lanai room) on its floor.
 */
export function porchAlongDwelling(model: ModelDocument, porch: Room): boolean {
  const others = model.objects.filter(
    (o): o is Room =>
      o.type === 'room' && live(o) && sameLevel(o, porch) && !sameId(o.id, porch.id) && o.data.attributes.roomType !== 'porch_lanai',
  );
  if (others.length === 0) return false;
  return model.objects.some(
    (w): w is Wall => w.type === 'wall' && live(w) && sameLevel(w, porch) && borders(w, porch) && others.some((r) => borders(w, r)),
  );
}

/** A point inside the room's outline or on its edge (NE2-108: a receptacle accessible from the porch). */
export const insideOrOnEdge = (p: Point, room: Room) =>
  pointInRing(p, room.data.geometry.boundary) || distanceToEdge(p, room.data.geometry.boundary) <= tol;

/** The room's floor area in square feet, from its outline (NE2-115), unrounded. */
export const roomAreaExactSqFt = (room: Room) => outlineAreaSqIn(room.data.geometry.boundary) / 144;
