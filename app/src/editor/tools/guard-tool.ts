// EZD-647 (Q-0789; phase-57 EZD-647 "Guard (click points along an open edge, double-click to end; snaps to stair sides
// and loft edges)"; AC-EZD-647-1; vault/build/assumptions/EZD-647.md): the Fixtures tool's guard gesture, its snap to
// stairs and lofts, and the object it places. Pure: no React, no DOM.
//
// Each click adds a point; a click on the last point adds nothing (so the two presses of a double-click add one point).
// A double-click or Enter places the guard through its points, two or more; with fewer it drops them. Esc drops the
// points. The guard takes the View's status and the open floor's level, and starts with GUARD_DEFAULTS.
import {
  COMPARISON_TOLERANCE_IN,
  CURRENT_SCHEMA_VERSION,
  parseStoredObject,
  stairOutline,
  type GuardData,
  type ModelObject,
  type ObjectStatus,
  type Point,
  type StairObject,
} from '@ezdraft/geometry';
import type { Change } from '../model/patches';
import { idKey } from '../shared/ids';

/**
 * A new guard's values: 36 in. high (R3-113 check text "At least 36 in. above the walking surface"), balusters; the
 * Code values not set (vault/build/assumptions/EZD-647.md Open "Starting values").
 */
export const GUARD_DEFAULTS: GuardData['attributes'] = {
  height: 36,
  infill: 'balusters',
  largestOpening: null,
  dropHeight: null,
  existingSound: null,
};

export type GuardToolState = { points: readonly Point[]; at: Point | null };

export type GuardInput =
  | { type: 'press'; at: Point }
  | { type: 'move'; at: Point }
  | { type: 'double' }
  | { type: 'enter' }
  | { type: 'cancel' };

/** `place` holds the points of the guard to place. */
export type GuardStep = { state: GuardToolState; place: Point[] | null };

export const initialGuardState = (): GuardToolState => ({ points: [], at: null });

const same = (a: Point, b: Point) =>
  Math.abs(a.x - b.x) <= COMPARISON_TOLERANCE_IN && Math.abs(a.y - b.y) <= COMPARISON_TOLERANCE_IN;

export function reduceGuard(s: GuardToolState, i: GuardInput): GuardStep {
  const none = (state: GuardToolState): GuardStep => ({ state, place: null });
  switch (i.type) {
    case 'cancel':
      return none(initialGuardState());
    case 'move':
      return none({ ...s, at: i.at });
    case 'press': {
      const last = s.points[s.points.length - 1];
      if (last !== undefined && same(last, i.at)) return none({ ...s, at: i.at });
      return none({ points: [...s.points, { x: i.at.x, y: i.at.y }], at: i.at });
    }
    case 'double':
    case 'enter':
      if (s.points.length < 2) return none({ points: [], at: s.at });
      return { state: { points: [], at: s.at }, place: s.points.map((p) => ({ x: p.x, y: p.y })) };
  }
}

/** The lines a guard snaps to on a floor: each stair's two sides and each loft's edges. */
export type GuardSnapTargets = { corners: Point[]; edges: [Point, Point][] };

export function guardSnapTargets(objects: readonly ModelObject[], level: string): GuardSnapTargets {
  const corners: Point[] = [];
  const edges: [Point, Point][] = [];
  for (const o of objects) {
    if (o.type !== 'stair' && o.type !== 'loft') continue;
    if (idKey(o.data.level) !== idKey(level)) continue;
    if (o.type === 'stair') {
      const [bl, br, tr, tl] = stairOutline(o as StairObject);
      corners.push(bl, br, tr, tl);
      edges.push([bl, tl], [br, tr]);
    } else {
      const ring = o.data.geometry.boundary;
      for (let k = 0; k < ring.length; k++) {
        corners.push(ring[k]!);
        edges.push([ring[k]!, ring[(k + 1) % ring.length]!]);
      }
    }
  }
  return { corners, edges };
}

function nearestOn(a: Point, b: Point, c: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / len2));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/**
 * The point a guard click snaps to on a stair side or loft edge within `radiusIn` of `cursor`: a corner first, then
 * the nearest point on an edge; null when none is that near.
 */
export function guardSnap(
  targets: GuardSnapTargets,
  cursor: Point,
  radiusIn: number,
): Point | null {
  const dist = (p: Point) => Math.hypot(p.x - cursor.x, p.y - cursor.y);
  let best: Point | null = null;
  for (const c of targets.corners)
    if (dist(c) <= radiusIn && (best === null || dist(c) < dist(best))) best = c;
  if (best !== null) return { x: best.x, y: best.y };
  for (const [a, b] of targets.edges) {
    const n = nearestOn(a, b, cursor);
    if (dist(n) <= radiusIn && (best === null || dist(n) < dist(best))) best = n;
  }
  return best;
}

/** The change that places a guard through `points`, or null when they are fewer than two. */
export function placeGuard(
  points: readonly Point[],
  ctx: { level: string; newId: () => string; status: ObjectStatus },
): Change | null {
  if (points.length < 2) return null;
  const id = ctx.newId();
  const parsed = parseStoredObject({
    id,
    type: 'guard',
    schema_version: CURRENT_SCHEMA_VERSION,
    data: {
      geometry: { points: points.map((p) => ({ x: p.x, y: p.y })) },
      status: ctx.status,
      level: ctx.level,
      attributes: { ...GUARD_DEFAULTS },
    },
  });
  if (!parsed.ok) return null;
  return {
    id,
    value: {
      type: 'guard',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: parsed.object.data as unknown as Record<string, unknown>,
    },
  };
}
