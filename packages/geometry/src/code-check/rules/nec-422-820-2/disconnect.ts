// EZD-669 (Q-0791; phase-58 EZD-669; vault/build/assumptions/EZD-669.md Settled "Within sight", "Working space
// numbers", "Parts not modeled"; Open rows): the A/C and appliance disconnect (EZD-665 device kind `disconnect`, placed
// by EZD-668) read by the code check. Pure.
// - A disconnect serves the one object its Serves names (disconnectServes). Demolished disconnects serve nothing.
// - Within sight (NE4-036 note, NE4-067 check and note; 110.25): on the unit's floor, the straight line from the
//   disconnect's point to the nearest point of the unit's outline at most 600 in. (50 ft), crossing no wall except
//   through a door or window opening. A disconnect on a wall looks out of the face it is placed on (EZD-630's panel
//   frame): its own wall is not crossed when the line leaves from that face, and a unit behind the face is out of sight.
// - Working space (NE4-067 note; NE2-020 to 022): in front of a disconnect on a wall, 30 in. wide (a disconnect has no
//   Panel width, so the window is 30 in. and slides as a panel's does) and 36 in. deep, with nothing standing in it
//   (EZD-630's floor obstacles: walls, storage, equipment, door swings, the NE2-020 set), clear from the floor to 78 in.
//   (the room's ceiling, soffits and beams; outdoors passes as NE2-022 does). A disconnect on no wall has no front.
import { fixtureOutline } from '../../../fixtures/fixtures';
import { pointInRing } from '../../../rooms/area';
import type { ModelDocument, ModelObject, Point } from '../../../schema';
import { disconnectServes } from '../../../schema/existing-details';
import { add, dot, sub } from '../../../vec';
import {
  WORKING_DEPTH_IN,
  WORKING_HEIGHT_IN,
  WORKING_WIDTH_IN,
  floorObstacles,
  frontBox,
  lowestOver,
  panelFrame,
  wallPieces,
  workingSpaceClear,
  type Panel,
  type PanelFrame,
} from '../nec-100-230-1/panel';
import { devicePoint, live, sameLevel, tol } from '../nec-240-410-3/nec';

export const DISCONNECT_NUMBERS = {
  // NE4-036 note, NE4-067 check (110.25): within sight is visible and not more than 50 ft.
  inSightIn: 600,
  // NE4-067 note: 30 in. wide by 36 in. deep; NE2-022: clear to 6 ft 6 in.
  workingWidthIn: WORKING_WIDTH_IN,
  workingDepthIn: WORKING_DEPTH_IN,
  workingHeightIn: WORKING_HEIGHT_IN,
} as const;
const N = DISCONNECT_NUMBERS;

export type Disconnect = Extract<ModelObject, { type: 'device' }>;

// A line counts as entering a wall only when more than this much of it lies inside the wall's body (touching a face or
// a jamb is not crossing).
const CROSS_IN = 0.01;

export const isDisconnect = (o: ModelObject): o is Disconnect =>
  o.type === 'device' && o.data.attributes.kind === 'disconnect';

/** The live disconnects whose Serves names `unit`, in model order. */
export function disconnectsServing(model: ModelDocument, unit: ModelObject): Disconnect[] {
  return model.objects.filter(
    (d): d is Disconnect => isDisconnect(d) && live(d) && disconnectServes(d.data, [unit]) !== null,
  );
}

/** The object a live disconnect serves, or null. */
export function servedBy(model: ModelDocument, d: ModelObject): ModelObject | null {
  if (!isDisconnect(d) || !live(d)) return null;
  return disconnectServes(d.data, model.objects);
}

// EZD-630's panel frame reads only the point, level, status and id, which a device has in the same places.
// EZD-3013: the frame is read at the disconnect's worked-out place (devicePoint); one with no place has no frame.
const frameOf = (model: ModelDocument, d: Disconnect): PanelFrame | null => {
  const point = devicePoint(model, d);
  if (point === null) return null;
  const placed = { ...d, data: { ...d.data, geometry: { ...d.data.geometry, point } } };
  return panelFrame(model, placed as unknown as Panel);
};

function nearestOnOutline(p: Point, outline: readonly Point[]): Point {
  if (pointInRing(p, outline)) return p;
  let best = outline[0] as Point;
  let bestD = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i] as Point;
    const b = outline[(i + 1) % outline.length] as Point;
    const ab = sub(b, a);
    const len2 = dot(ab, ab);
    const t = len2 <= 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / len2));
    const q = add(a, ab, t);
    const d = Math.hypot(q.x - p.x, q.y - p.y);
    if (d < bestD) {
      bestD = d;
      best = q;
    }
  }
  return best;
}

// The length of the segment a-b inside a convex polygon (Cyrus-Beck clipping), either winding.
function lengthInside(a: Point, b: Point, poly: readonly Point[]): number {
  if (poly.length < 3) return 0;
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i] as Point;
    const q = poly[(i + 1) % poly.length] as Point;
    area += p.x * q.y - q.x * p.y;
  }
  const sign = area >= 0 ? 1 : -1;
  const d = sub(b, a);
  let t0 = 0;
  let t1 = 1;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i] as Point;
    const q = poly[(i + 1) % poly.length] as Point;
    const e = sub(q, p);
    // Inward normal of the edge.
    const n = { x: -e.y * sign, y: e.x * sign };
    const num = dot(n, sub(a, p));
    const den = dot(n, d);
    if (Math.abs(den) < 1e-12) {
      if (num < 0) return 0;
      continue;
    }
    const t = -num / den;
    if (den > 0) t0 = Math.max(t0, t);
    else t1 = Math.min(t1, t);
    if (t0 >= t1) return 0;
  }
  return (t1 - t0) * Math.hypot(d.x, d.y);
}

/** Within sight of the unit: same floor, at most 600 in. to its outline, no wall crossed but through an opening. */
export function inSight(model: ModelDocument, d: Disconnect, unit: ModelObject): boolean {
  if (!sameLevel(d, unit)) return false;
  if (unit.type !== 'hvac' && unit.type !== 'fixture') return false;
  const outline = fixtureOutline(unit.data);
  const p = devicePoint(model, d);
  if (p === null) return false;
  const target = nearestOnOutline(p, outline);
  if (Math.hypot(target.x - p.x, target.y - p.y) > N.inSightIn + tol) return false;
  const frame = frameOf(model, d);
  let from = p;
  if (frame !== null) {
    // Seen from the face it is placed on: a unit behind that face is out of sight.
    if (dot(sub(target, frame.face), frame.front) < -tol) return false;
    from = frame.face;
  }
  for (const w of model.objects) {
    if (w.type !== 'wall' || !live(w) || !sameLevel(w, d)) continue;
    for (const piece of wallPieces(w, model.objects, true))
      if (lengthInside(from, target, piece) > CROSS_IN) return false;
  }
  return true;
}

/** A live disconnect serving `unit` within sight of it, or null. */
export function disconnectInSight(model: ModelDocument, unit: ModelObject): Disconnect | null {
  return disconnectsServing(model, unit).find((d) => inSight(model, d, unit)) ?? null;
}

export type WorkingSpace = 'clear' | 'floor' | 'height' | 'ceiling_unknown';

/** The disconnect's working space: clear, something on the floor in it, a low ceiling over it, or no ceiling height. */
export function disconnectWorkingSpace(model: ModelDocument, d: Disconnect): WorkingSpace {
  const frame = frameOf(model, d);
  if (frame === null) return 'clear';
  const asPanel = d as unknown as Panel;
  if (!workingSpaceClear(asPanel, frame, floorObstacles(model, asPanel, frame), () => true)) return 'floor';
  if (frame.room === null) return 'clear';
  const low = lowestOver(model, frame.room, frame, frontBox(frame, N.workingWidthIn, N.workingDepthIn));
  if (low === null) return 'ceiling_unknown';
  return low >= N.workingHeightIn - tol ? 'clear' : 'height';
}
