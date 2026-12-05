// EZD-648 (Q-0789; vault/build/assumptions/EZD-648.md Settled "Open side and drop height"; R3-112, R3-113, R3-114,
// EB-039, EB-042): what the guard rules read off the model. An open side is an edge of a stair, loft or ramp that is
// not along a wall and not under a guard. Its drop is the loft's clear height below, the stair's rise at that point,
// or the ramp's rise. Each edge is walked in short pieces; a piece is along a wall when its middle is within the
// wall's thickness of the wall's line (the wall line is its inside face, as the alteration scope's border rule), and
// under a guard when its middle is within GUARD_REACH_IN of the guard's line on the same floor. Pure.
import { stairOutline, type StairObject } from '../fixtures/stair-drawing';
import type { ModelDocument, ModelObject, Point } from '../schema';
import { stairWalkingHeight } from './stair-area';

type Guard = Extract<ModelObject, { type: 'guard' }>;
type Loft = Extract<ModelObject, { type: 'loft' }>;
type Ramp = Extract<ModelObject, { type: 'ramp' }>;
type Wall = Extract<ModelObject, { type: 'wall' }>;
export type GuardedObject = StairObject | Loft | Ramp;

/** A guard is required above this drop, in inches (R3-112: more than 30 in.). */
export const GUARD_DROP_IN = 30;
/** A piece of an edge is under a guard when the guard's line is this close to it, in inches. */
export const GUARD_REACH_IN = 3;
/** The length of the pieces an edge is walked in, in inches. */
export const OPEN_SIDE_STEP_IN = 6;
// A piece is along a wall when its middle is within the wall's thickness of the wall line, plus this.
const WALL_TOLERANCE_IN = 0.5;
const tol = 1e-6;

const lower = (s: string) => s.toLowerCase();
const statusOf = (o: ModelObject): unknown => (o.data as { status?: unknown }).status;
const levelOf = (o: ModelObject): string => lower(String((o.data as { level?: unknown }).level ?? ''));
const isLive = (o: ModelObject) => statusOf(o) !== 'demo';

export const isGuardedObject = (o: ModelObject): o is GuardedObject =>
  o.type === 'stair' || o.type === 'loft' || o.type === 'ramp';

function toSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}
const toLine = (p: Point, pts: readonly Point[]): number => {
  let best = Infinity;
  for (let i = 0; i + 1 < pts.length; i++) best = Math.min(best, toSegment(p, pts[i] as Point, pts[i + 1] as Point));
  return best;
};

/** The edges that may be open: a loft's every edge, a stair's two sides, a ramp's two sides. */
export function candidateEdges(o: GuardedObject): { from: Point; to: Point }[] {
  const ring = (pts: readonly Point[], pairs: readonly [number, number][]) =>
    pairs.map(([i, j]) => ({ from: pts[i] as Point, to: pts[j] as Point }));
  if (o.type === 'loft') {
    const b = o.data.geometry.boundary;
    return b.map((p, i) => ({ from: p, to: b[(i + 1) % b.length] as Point }));
  }
  // The stair outline and the ramp boundary are bottom-left, bottom-right, top-right, top-left: sides 1-2 and 3-0.
  const pts = o.type === 'stair' ? stairOutline(o) : o.data.geometry.boundary;
  return ring(pts, [
    [1, 2],
    [3, 0],
  ]);
}

/** The drop at `p` on an edge of `o`: the loft's clear height below, the stair's rise there, the ramp's rise. */
export function dropAt(o: GuardedObject, p: Point): number {
  if (o.type === 'loft') return o.data.attributes.clearHeightBelow;
  if (o.type === 'ramp') return o.data.attributes.rise;
  return stairWalkingHeight(o, p);
}

const wallsOn = (model: ModelDocument, level: string): Wall[] =>
  model.objects.filter((w): w is Wall => w.type === 'wall' && isLive(w) && levelOf(w) === level);
const guardsOn = (model: ModelDocument, level: string): Guard[] =>
  model.objects.filter((g): g is Guard => g.type === 'guard' && isLive(g) && levelOf(g) === level);

const alongWall = (p: Point, walls: readonly Wall[]) =>
  walls.some(
    (w) =>
      toSegment(p, w.data.geometry.start, w.data.geometry.end) <=
      w.data.attributes.thickness + WALL_TOLERANCE_IN,
  );
const underGuard = (p: Point, guards: readonly Guard[]) =>
  guards.some((g) => toLine(p, g.data.geometry.points) <= GUARD_REACH_IN + tol);

/** The middles of the pieces an edge is walked in. */
function pieces(from: Point, to: Point): Point[] {
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  const n = Math.max(1, Math.ceil(len / OPEN_SIDE_STEP_IN - tol));
  const out: Point[] = [];
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    out.push({ x: from.x + (to.x - from.x) * t, y: from.y + (to.y - from.y) * t });
  }
  return out;
}

/**
 * The largest drop at a piece of an open side of `o` that has no guard (R3-112), or 0 when every open piece is under
 * a guard or along a wall.
 */
export function unguardedDrop(model: ModelDocument, o: GuardedObject): number {
  const level = levelOf(o);
  const walls = wallsOn(model, level);
  const guards = guardsOn(model, level);
  let worst = 0;
  for (const e of candidateEdges(o))
    for (const p of pieces(e.from, e.to)) {
      if (alongWall(p, walls) || underGuard(p, guards)) continue;
      worst = Math.max(worst, dropAt(o, p));
    }
  return worst;
}

/** The middles of the pieces of a guard's line. */
const guardPieces = (g: Guard): Point[] => {
  const pts = g.data.geometry.points;
  const out: Point[] = [];
  for (let i = 0; i + 1 < pts.length; i++) out.push(...pieces(pts[i] as Point, pts[i + 1] as Point));
  return out;
};

/** The live stairs, lofts and ramps on the guard's floor that it runs along, with the drop under it on each. */
function guardHosts(model: ModelDocument, g: Guard): { host: GuardedObject; drop: number; all: boolean }[] {
  const level = levelOf(g);
  const ps = guardPieces(g);
  const out: { host: GuardedObject; drop: number; all: boolean }[] = [];
  for (const o of model.objects) {
    if (!isGuardedObject(o) || !isLive(o) || levelOf(o) !== level) continue;
    const edges = candidateEdges(o);
    let drop = 0;
    let on = 0;
    for (const p of ps) {
      if (!edges.some((e) => toSegment(p, e.from, e.to) <= GUARD_REACH_IN + tol)) continue;
      on++;
      drop = Math.max(drop, dropAt(o, p));
    }
    if (on > 0) out.push({ host: o, drop, all: on === ps.length });
  }
  return out;
}

/** The drop under a guard: its typed drop height, else the largest drop of the open sides it runs along, else null. */
export function guardDrop(model: ModelDocument, g: Guard): number | null {
  if (g.data.attributes.dropHeight !== null) return g.data.attributes.dropHeight;
  const hosts = guardHosts(model, g);
  return hosts.length === 0 ? null : Math.max(...hosts.map((h) => h.drop));
}

/** The guard runs, along its whole line, on the open side of a stair (R3-113 34 in., R3-114 4 3/8 in.). */
export const guardOnStair = (model: ModelDocument, g: Guard): boolean =>
  guardHosts(model, g).some((h) => h.host.type === 'stair' && h.all);
