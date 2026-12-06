// EZD-647 (Q-0789; Q-0705 "standard drafting marks"; phase-57 EZD-647 "guard a line with a short tick every 12 in.";
// AC-EZD-647-1; vault/build/assumptions/EZD-647.md Open "Guard plan symbol"): the plan drawing of one guard, its move.
// Pure.
//
// A guard is a line through its points. Ticks cross it every GUARD_TICK_SPACING_IN measured along the line from its
// first point, at right angles to the segment they fall on, GUARD_TICK_IN long and centred on the line; none at the
// first point and none at or past the last one.
import type { DrawingItem } from '../drawing/types';
import type { ModelObject, Point } from '../schema';

export type GuardObject = Extract<ModelObject, { type: 'guard' }>;

/** The tick spacing along the guard, in inches (phase-57 EZD-647). */
export const GUARD_TICK_SPACING_IN = 12;
/** A tick's full length across the guard line, in inches (vault/build/assumptions/EZD-647.md Open). */
export const GUARD_TICK_IN = 6;

/** The guard's length along its points, in inches. */
export function guardLengthIn(points: readonly Point[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++)
    total += Math.hypot(points[i]!.x - points[i - 1]!.x, points[i]!.y - points[i - 1]!.y);
  return total;
}

/** The ticks of a guard line, first point first: one every GUARD_TICK_SPACING_IN strictly inside the line. */
export function guardTicks(points: readonly Point[]): { from: Point; to: Point }[] {
  const out: { from: Point; to: Point }[] = [];
  const total = guardLengthIn(points);
  const half = GUARD_TICK_IN / 2;
  let start = 0;
  let next = GUARD_TICK_SPACING_IN;
  for (let i = 1; i < points.length && next < total - 1e-9; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len === 0) continue;
    const ux = (b.x - a.x) / len;
    const uy = (b.y - a.y) / len;
    while (next <= start + len + 1e-9 && next < total - 1e-9) {
      const s = next - start;
      const c = { x: a.x + ux * s, y: a.y + uy * s };
      out.push({
        from: { x: c.x + uy * half, y: c.y - ux * half },
        to: { x: c.x - uy * half, y: c.y + ux * half },
      });
      next += GUARD_TICK_SPACING_IN;
    }
    start += len;
  }
  return out;
}

/** The plan items of one guard, on its status layer, in the beyond weight: each segment, then each tick. */
export function guardItems(o: GuardObject): DrawingItem[] {
  const base = { layer: o.data.status, objectId: o.id, kind: 'line', role: 'beyond' } as const;
  const pts = o.data.geometry.points;
  const items: DrawingItem[] = [];
  for (let i = 1; i < pts.length; i++)
    items.push({ ...base, from: { ...pts[i - 1]! }, to: { ...pts[i]! } });
  for (const t of guardTicks(pts)) items.push({ ...base, from: t.from, to: t.to });
  return items;
}

/** The guard moved by `d`, every point. */
export function moveGuard(o: GuardObject, d: Point): GuardObject {
  return {
    ...o,
    data: {
      ...o.data,
      geometry: { points: o.data.geometry.points.map((p) => ({ x: p.x + d.x, y: p.y + d.y })) },
    },
  };
}
