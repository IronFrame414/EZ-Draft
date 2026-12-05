// EZD-632 (vault/build/assumptions/EZD-632.md Settled "NE2-092 to 105 receptacle placement", "NE2-111, 114, 116 counts
// and distances"): the plan readings the receptacle-placement rules share. The wall line of a room, cut into wall
// spaces; the wall line of a countertop piece; the plan outline and height of each cabinet box; a countertop's top
// height; and a shape's minimum bounding rectangle. Distances along a line are measured exactly (no sampling), so a
// fixture on a 1/16 in. boundary is decided as the catalog's number says. Pure.
import { cabinetRunLayout } from '../../../cabinets/elevation';
import type { CabinetRun } from '../../../cabinets/run';
import { pointInRing } from '../../../rooms/area';
import type { ModelDocument, ModelObject, Point } from '../../../schema';
import { add, cross, dot, sub } from '../../../vec';
import { wallFaceLines } from '../../../walls/wall';
import { live, sameId, sameLevel, tol } from '../nec-240-410-3/nec';

export type Piece = Extract<ModelObject, { type: 'countertop_piece' }>;
export type Interval = readonly [number, number];

// ---------------------------------------------------------------------------------------------------------------
// Lines measured by length along them (a room's wall line, a countertop's wall line).

export type Line = { pts: readonly Point[]; closed: boolean; cum: readonly number[]; length: number };

export function makeLine(pts: readonly Point[], closed: boolean): Line {
  const cum: number[] = [0];
  const n = closed ? pts.length : pts.length - 1;
  for (let i = 0; i < n; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    cum.push(cum[i]! + Math.hypot(b.x - a.x, b.y - a.y));
  }
  return { pts, closed, cum, length: cum[cum.length - 1]! };
}

const segCount = (l: Line) => (l.closed ? l.pts.length : l.pts.length - 1);
const segOf = (l: Line, i: number): [Point, Point] => [l.pts[i]!, l.pts[(i + 1) % l.pts.length]!];

/** The nearest point of the line to p: its length along the line and its distance. */
export function project(l: Line, p: Point): { s: number; dist: number; seg: number } {
  let best = { s: 0, dist: Infinity, seg: 0 };
  for (let i = 0; i < segCount(l); i++) {
    const [a, b] = segOf(l, i);
    const d = sub(b, a);
    const len2 = dot(d, d);
    const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), d) / len2));
    const q = add(a, d, t);
    const dist = Math.hypot(p.x - q.x, p.y - q.y);
    if (dist < best.dist - 1e-9) best = { s: l.cum[i]! + t * Math.sqrt(len2), dist, seg: i };
  }
  return best;
}

/** Distance from p to the line's segment i, and p's length along the line when projected onto that segment. */
function onSegment(l: Line, i: number, p: Point): { s: number; t: number; dist: number; len: number } {
  const [a, b] = segOf(l, i);
  const d = sub(b, a);
  const len = Math.hypot(d.x, d.y);
  const t = len === 0 ? 0 : dot(sub(p, a), d) / len;
  const tc = Math.max(0, Math.min(len, t));
  const q = len === 0 ? a : add(a, d, tc / len);
  return { s: l.cum[i]! + tc, t, dist: Math.hypot(p.x - q.x, p.y - q.y), len };
}

/** The stretch of the line an outline lies along: on each segment the outline comes within `near` of, its shadow. */
export function shadow(l: Line, outline: readonly Point[], near: number): Interval[] {
  const out: Interval[] = [];
  for (let i = 0; i < segCount(l); i++) {
    const hits = outline.map((p) => onSegment(l, i, p));
    const len = hits[0]?.len ?? 0;
    if (len === 0) continue;
    const close = distanceOutlineToSegment(outline, ...segOf(l, i));
    if (close > near + tol) continue;
    const lo = Math.max(0, Math.min(...hits.map((h) => h.t)));
    const hi = Math.min(len, Math.max(...hits.map((h) => h.t)));
    if (hi - lo > tol) out.push([l.cum[i]! + lo, l.cum[i]! + hi]);
  }
  return out;
}

function distancePointToSegment(p: Point, a: Point, b: Point): number {
  const d = sub(b, a);
  const len2 = dot(d, d);
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), d) / len2));
  const q = add(a, d, t);
  return Math.hypot(p.x - q.x, p.y - q.y);
}
function segmentsCross(a: Point, b: Point, c: Point, d: Point): boolean {
  const d1 = cross(sub(b, a), sub(c, a));
  const d2 = cross(sub(b, a), sub(d, a));
  const d3 = cross(sub(d, c), sub(a, c));
  const d4 = cross(sub(d, c), sub(b, c));
  return d1 * d2 < 0 && d3 * d4 < 0;
}
function distanceOutlineToSegment(outline: readonly Point[], a: Point, b: Point): number {
  let best = Infinity;
  for (let i = 0; i < outline.length; i++) {
    const p = outline[i]!;
    const q = outline[(i + 1) % outline.length]!;
    if (segmentsCross(p, q, a, b)) return 0;
    best = Math.min(best, distancePointToSegment(p, a, b), distancePointToSegment(a, p, q), distancePointToSegment(b, p, q));
  }
  if (pointInRing(a, outline) || pointInRing(b, outline)) return 0;
  return best;
}

// ---------------------------------------------------------------------------------------------------------------
// Intervals.

export function merge(list: readonly Interval[]): Interval[] {
  const sorted = [...list].filter(([a, b]) => b > a).sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [];
  for (const [a, b] of sorted) {
    const last = out[out.length - 1];
    if (last !== undefined && a <= last[1] + 1e-9) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

/** `from` less every interval of `cut`. */
export function subtract(from: readonly Interval[], cut: readonly Interval[]): Interval[] {
  let rest: Interval[] = merge(from);
  for (const [c0, c1] of merge(cut)) {
    const next: Interval[] = [];
    for (const [a, b] of rest) {
      if (c1 <= a || c0 >= b) next.push([a, b]);
      else {
        if (c0 > a) next.push([a, c0]);
        if (c1 < b) next.push([c1, b]);
      }
    }
    rest = next;
  }
  return rest.filter(([a, b]) => b - a > tol);
}

const lengthOf = (list: readonly Interval[]) => list.reduce((s, [a, b]) => s + (b - a), 0);
export const covers = (list: readonly Interval[], s: number) => list.some(([a, b]) => s >= a - tol && s <= b + tol);

/**
 * The farthest any point of `required` lies from the nearest of `at`, measured along a stretch: a straight stretch
 * [lo, hi] or, when `loop` is given, a closed one of that length (measured either way round). 0 when nothing is
 * required; Infinity when something is and there is no receptacle.
 */
export function farthest(required: readonly Interval[], at: readonly number[], loop?: number): number {
  if (lengthOf(required) <= tol) return 0;
  if (at.length === 0) return Infinity;
  const rs = [...at].sort((a, b) => a - b);
  const d = (x: number) =>
    rs.reduce((m, r) => {
      const raw = Math.abs(x - r);
      return Math.min(m, loop === undefined ? raw : Math.min(raw, loop - raw));
    }, Infinity);
  const candidates: number[] = [];
  for (const [a, b] of required) candidates.push(a, b);
  for (let i = 0; i + 1 < rs.length; i++) candidates.push((rs[i]! + rs[i + 1]!) / 2);
  if (loop !== undefined) candidates.push((((rs[rs.length - 1]! + rs[0]! + loop) / 2) % loop + loop) % loop);
  let worst = 0;
  for (const x of candidates) if (covers(required, x)) worst = Math.max(worst, d(x));
  return worst;
}

// ---------------------------------------------------------------------------------------------------------------
// A room's wall line and its wall spaces (NE2-093, 094).

export type WallSpace = { from: number; to: number };
export type RoomLine = {
  line: Line;
  // Where the line is broken (doors, fixed cabinets with no countertop, stationary appliances), merged, in [0, length).
  breaks: Interval[];
  // The stretches between breaks; one closed space when nothing breaks the line.
  spaces: WallSpace[];
  closed: boolean;
};

/** Cuts a closed line of length L by break intervals (any values, wrapping allowed) into its spaces. */
export function spacesOf(length: number, raw: readonly Interval[]): { breaks: Interval[]; spaces: WallSpace[]; closed: boolean } {
  const parts: Interval[] = [];
  for (const [a, b] of raw) {
    if (b - a >= length) return { breaks: [[0, length]], spaces: [], closed: false };
    const a0 = ((a % length) + length) % length;
    const b0 = a0 + (b - a);
    if (b0 <= length) parts.push([a0, b0]);
    else parts.push([a0, length], [0, b0 - length]);
  }
  const breaks = merge(parts);
  if (breaks.length === 0) return { breaks, spaces: [{ from: 0, to: length }], closed: true };
  const spaces: WallSpace[] = [];
  for (let i = 0; i < breaks.length; i++) {
    const end = breaks[i]![1];
    const next = i + 1 < breaks.length ? breaks[i + 1]![0] : breaks[0]![0] + length;
    if (next - end > tol) spaces.push({ from: end, to: next });
  }
  return { breaks, spaces, closed: false };
}

/** A position on the closed line, put in the frame of the space (which may run past `length`). */
export const inSpace = (sp: WallSpace, s: number, length: number): number | null => {
  for (const x of [s, s + length]) if (x >= sp.from - tol && x <= sp.to + tol) return x;
  return null;
};

// ---------------------------------------------------------------------------------------------------------------
// Cabinets (EZD-402): each box's plan outline and its height above the floor.

export type CabinetPlan = { id: string; row: 'base' | 'upper'; tall: boolean; outline: Point[]; bottom: number; top: number };

function frontOf(run: CabinetRun, objects: readonly ModelObject[]): Point {
  // As countertops/trace.ts: the side of the run axis away from its host wall's body; for a run off every wall the
  // axis's left side.
  const { start, axis, hostWallId } = run.data.geometry;
  const left = { x: -axis.y, y: axis.x };
  if (hostWallId === null) return left;
  const host = objects.find((o) => o.type === 'wall' && sameId(o.id, hostWallId));
  if (host === undefined || host.type !== 'wall') return left;
  const f = wallFaceLines(host.data);
  const c = {
    x: (f.left.start.x + f.left.end.x + f.right.start.x + f.right.end.x) / 4,
    y: (f.left.start.y + f.left.end.y + f.right.start.y + f.right.end.y) / 4,
  };
  return dot(sub(c, start), left) > 0 ? { x: -left.x, y: -left.y } : left;
}

const plans = new WeakMap<ModelDocument, CabinetPlan[]>();
/** Every live cabinet member's plan outline and height, base and upper rows. */
export function cabinetPlans(model: ModelDocument): (CabinetPlan & { level: string })[] {
  const cached = plans.get(model) as (CabinetPlan & { level: string })[] | undefined;
  if (cached !== undefined) return cached;
  const out: (CabinetPlan & { level: string })[] = [];
  for (const o of model.objects) {
    if (o.type !== 'cabinet_run') continue;
    const layout = cabinetRunLayout(o, model.objects);
    const front = frontOf(o, model.objects);
    const { start, axis } = o.data.geometry;
    const at = (u: number, v: number) => add(add(start, axis, u), front, v);
    for (const s of [...layout.base, ...layout.upper]) {
      const member = model.objects.find((m) => sameId(m.id, s.id));
      if (member === undefined || !live(member)) continue;
      out.push({
        id: s.id,
        level: o.data.level,
        row: s.row,
        tall: s.boxType === 'tall',
        outline: [at(s.x, 0), at(s.x + s.width, 0), at(s.x + s.width, s.depth), at(s.x, s.depth)],
        bottom: s.row === 'base' ? 0 : s.bottom,
        top: s.top,
      });
    }
  }
  plans.set(model, out);
  return out;
}

const centroid = (pts: readonly Point[]): Point => ({
  x: pts.reduce((s, p) => s + p.x, 0) / pts.length,
  y: pts.reduce((s, p) => s + p.y, 0) / pts.length,
});

// S04 Height: 34 1/2 in. base boxes, used for a top with no base box drawn under it (assumptions EZD-632).
export const BASE_BOX_HEIGHT_IN = 34.5;

/** The countertop's top height: the tallest base box under it plus the piece's thickness (Settled row, EZD-411). */
export function pieceTop(model: ModelDocument, piece: Piece): number {
  let box = 0;
  for (const c of cabinetPlans(model)) {
    if (c.row !== 'base' || c.tall || !sameId(c.level, piece.data.level)) continue;
    if (pointInRing(centroid(c.outline), piece.data.geometry.outline)) box = Math.max(box, c.top);
  }
  return (box > 0 ? box : BASE_BOX_HEIGHT_IN) + piece.data.attributes.thickness;
}

/** A base cabinet with no countertop over it (a tall box, or a base box no piece covers) on the object's level. */
export function bareCabinets(model: ModelDocument, self: ModelObject): Point[][] {
  const pieces = model.objects.filter((o): o is Piece => o.type === 'countertop_piece' && live(o) && sameLevel(o, self));
  return cabinetPlans(model)
    .filter((c) => c.row === 'base' && sameId(c.level, (self.data as { level: string }).level))
    .filter((c) => c.tall || !pieces.some((p) => pointInRing(centroid(c.outline), p.data.geometry.outline)))
    .map((c) => c.outline);
}

// ---------------------------------------------------------------------------------------------------------------
// Countertop pieces (EZD-411, 413).

/** A wall edge is one standing against a wall; a seam edge (kind wall, with a seam id) is a joint, not a wall. */
const isWallEdge = (piece: Piece, i: number) => {
  const e = piece.data.attributes.edges[i];
  return e !== undefined && e.kind === 'wall' && e.seamId === undefined;
};

/** The piece's wall lines: each run of consecutive wall edges, as an open line. */
export function counterLines(piece: Piece): Line[] {
  const pts = piece.data.geometry.outline;
  const n = pts.length;
  const wall = pts.map((_, i) => isWallEdge(piece, i));
  if (wall.every(Boolean)) return [makeLine([...pts, pts[0]!], false)];
  // Start just after an edge that is not a wall edge, so no run is split.
  const startAt = wall.findIndex((w) => !w);
  const out: Line[] = [];
  let run: Point[] = [];
  for (let k = 1; k <= n; k++) {
    const i = (startAt + k) % n;
    if (wall[i]) {
      if (run.length === 0) run.push(pts[i]!);
      run.push(pts[(i + 1) % n]!);
    } else if (run.length > 0) {
      out.push(makeLine(run, false));
      run = [];
    }
  }
  if (run.length > 0) out.push(makeLine(run, false));
  return out;
}

export type PieceKind = 'wall' | 'island' | 'peninsula';
/** Island: no wall edge. Peninsula: its only wall edge is a short end (no longer than the piece is deep). */
export function pieceKind(piece: Piece): PieceKind {
  const pts = piece.data.geometry.outline;
  const walls = pts.map((_, i) => i).filter((i) => isWallEdge(piece, i));
  if (walls.length === 0) return 'island';
  if (walls.length === 1) {
    const i = walls[0]!;
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    if (Math.hypot(b.x - a.x, b.y - a.y) <= minRect(pts).short + tol) return 'peninsula';
  }
  return 'wall';
}

/** The piece's outer end (a peninsula): the outline edge whose middle is farthest from its wall edge. */
export function outerEnd(piece: Piece): [Point, Point] | null {
  const pts = piece.data.geometry.outline;
  const w = pts.findIndex((_, i) => isWallEdge(piece, i));
  if (w < 0) return null;
  const wa = pts[w]!;
  const wb = pts[(w + 1) % pts.length]!;
  let best: [Point, Point] | null = null;
  let bd = -1;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!;
    const b = pts[(i + 1) % pts.length]!;
    const d = distancePointToSegment(centroid([a, b]), wa, wb);
    if (d > bd) {
      bd = d;
      best = [a, b];
    }
  }
  return best;
}

export const distanceToSegment = distancePointToSegment;

export type Cutout = NonNullable<Piece['data']['attributes']['cutouts']>[number];
export function cutoutOutline(c: Cutout): Point[] {
  const n = { x: -c.axis.y, y: c.axis.x };
  const at = (u: number, v: number) => add(add(c.center, c.axis, u), n, v);
  const w = c.width / 2;
  const d = c.depth / 2;
  return [at(-w, -d), at(w, -d), at(w, d), at(-w, d)];
}

/** The overhang of the piece's edge nearest to p (EZD-411 edges, one per outline side). */
export function overhangNear(piece: Piece, p: Point): number {
  const pts = piece.data.geometry.outline;
  let best = 0;
  let bd = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const d = distancePointToSegment(p, pts[i]!, pts[(i + 1) % pts.length]!);
    if (d < bd) {
      bd = d;
      best = piece.data.attributes.edges[i]?.overhang ?? 0;
    }
  }
  return best;
}

// ---------------------------------------------------------------------------------------------------------------
// Minimum bounding rectangle (NE2-114's hallway length; a countertop piece's depth).

function hull(points: readonly Point[]): Point[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const half = (list: Point[]) => {
    const h: Point[] = [];
    for (const p of list) {
      while (h.length >= 2 && cross(sub(h[h.length - 1]!, h[h.length - 2]!), sub(p, h[h.length - 2]!)) <= 0) h.pop();
      h.push(p);
    }
    h.pop();
    return h;
  };
  return [...half(pts), ...half([...pts].reverse())];
}

/** The sides of the smallest-area rectangle holding the outline: `long` and `short`. */
export function minRect(outline: readonly Point[]): { long: number; short: number } {
  const h = hull(outline);
  let best = { area: Infinity, long: 0, short: 0 };
  for (let i = 0; i < h.length; i++) {
    const a = h[i]!;
    const b = h[(i + 1) % h.length]!;
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len === 0) continue;
    const u = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    const v = { x: -u.y, y: u.x };
    const us = h.map((p) => dot(p, u));
    const vs = h.map((p) => dot(p, v));
    const w = Math.max(...us) - Math.min(...us);
    const d = Math.max(...vs) - Math.min(...vs);
    if (w * d < best.area - 1e-9) best = { area: w * d, long: Math.max(w, d), short: Math.min(w, d) };
  }
  return { long: best.long, short: best.short };
}
