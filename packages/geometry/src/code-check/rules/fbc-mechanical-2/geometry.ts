// EZD-625 (vault/build/assumptions/EZD-625.md Settled "M-100 and G-090 cooking clearance"; catalog M-086, M-088,
// M-100): the plan geometry the Mechanical (2 of 2) rules read. Pure functions of the model; the rules themselves are
// app-side (app/src/lib/code-check/rule-sets/fbc-mechanical-2.ts).
// - M-100: the wall (upper row) cabinet boxes whose plan footprint lies over a range or cooktop outline, and the height
//   of the lowest one's underside above the floor (the cabinet elevation's own heights, cabinetRunLayout).
// - M-086, M-088: the least plan distance between two outlines (a return grille and a cooking or fuel appliance).
import { cabinetRunLayout } from '../../../cabinets/elevation';
import { fixtureOutline } from '../../../fixtures/fixtures';
import type { ModelObject, Point } from '../../../schema';
import { wallFaceLines } from '../../../walls/wall';
import { doorSymbol } from '../../../openings/door-symbol';
import { add, dot, sub } from '../../../vec';

const lower = (id: string) => id.toLowerCase();
const tol = 1e-6;

type Rect = Extract<ModelObject, { type: 'fixture' } | { type: 'hvac' }>;
type Run = Extract<ModelObject, { type: 'cabinet_run' }>;

const levelOf = (o: ModelObject): string | null => {
  const l = (o.data as { level?: unknown }).level;
  return typeof l === 'string' ? l : null;
};
const statusOf = (o: ModelObject): unknown => (o.data as { status?: unknown }).status;

/** The plan outline of a fixture or hvac object (its width along `axis`, its depth across). */
export const rectOutline = (o: Rect): Point[] => fixtureOutline(o.data);

// The run's front: the side of its axis away from the host wall's body; for a run off every wall the axis's left side
// (as countertops/trace.ts reads it, whose helper is private).
function frontOf(run: Run, objects: readonly ModelObject[]): Point {
  const { start, axis, hostWallId } = run.data.geometry;
  const left = { x: -axis.y, y: axis.x };
  if (hostWallId === null) return left;
  const host = objects.find((o) => o.type === 'wall' && lower(o.id) === lower(hostWallId));
  if (host === undefined || host.type !== 'wall') return left;
  const faces = wallFaceLines(host.data);
  const centre = {
    x: (faces.left.start.x + faces.left.end.x + faces.right.start.x + faces.right.end.x) / 4,
    y: (faces.left.start.y + faces.left.end.y + faces.right.start.y + faces.right.end.y) / 4,
  };
  return dot(sub(centre, start), left) > 0 ? { x: -left.x, y: -left.y } : left;
}

// Separating-axis test for two convex outlines: true when they share area (touching edges do not count).
function convexOverlap(a: readonly Point[], b: readonly Point[]): boolean {
  for (const poly of [a, b]) {
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i] as Point;
      const q = poly[(i + 1) % poly.length] as Point;
      const n = { x: -(q.y - p.y), y: q.x - p.x };
      if (n.x === 0 && n.y === 0) continue;
      const pa = a.map((v) => dot(v, n));
      const pb = b.map((v) => dot(v, n));
      const len = Math.hypot(n.x, n.y);
      if (Math.min(...pa) >= Math.max(...pb) - tol * len || Math.min(...pb) >= Math.max(...pa) - tol * len) return false;
    }
  }
  return true;
}

export type CabinetOver = {
  // The member id of the lowest upper cabinet box over the outline.
  id: string;
  // Its underside, inches above the floor.
  bottom: number;
  // Whether that box is New.
  isNew: boolean;
};

/**
 * M-100: the upper-row cabinet boxes (not demolished) on the outline's floor whose plan footprint overlaps the outline,
 * lowest first. Empty when no wall cabinet box hangs over it.
 */
export function cabinetsOver(outline: readonly Point[], level: string, objects: readonly ModelObject[]): CabinetOver[] {
  return upperBoxesOver(outline, level, objects, 0)
    .map(({ id, bottom, isNew }) => ({ id, bottom, isNew }))
    .sort((x, y) => x.bottom - y.bottom);
}

// The upper-row boxes (not demolished) on the floor whose plan footprint overlaps the outline, each with its footprint
// reaching `backReach` in. behind the run's back (into the wall it hangs on).
function upperBoxesOver(
  outline: readonly Point[],
  level: string,
  objects: readonly ModelObject[],
  backReach: number,
): (CabinetOver & { footprint: Point[] })[] {
  const out: (CabinetOver & { footprint: Point[] })[] = [];
  const byId = new Map(objects.map((o) => [lower(o.id), o]));
  for (const run of objects) {
    if (run.type !== 'cabinet_run' || lower(run.data.level) !== lower(level)) continue;
    const layout = cabinetRunLayout(run, objects);
    const front = frontOf(run, objects);
    const { start, axis } = run.data.geometry;
    const at = (u: number, v: number) => add(add(start, axis, u), front, v);
    for (const s of layout.upper) {
      if (s.kind !== 'box') continue;
      const member = byId.get(lower(s.id));
      if (member === undefined || statusOf(member) === 'demo') continue;
      const footprint = [at(s.x, 0), at(s.x + s.width, 0), at(s.x + s.width, s.depth), at(s.x, s.depth)];
      if (!convexOverlap(footprint, outline)) continue;
      const reach = [at(s.x, -backReach), at(s.x + s.width, -backReach), at(s.x + s.width, s.depth), at(s.x, s.depth)];
      out.push({ id: s.id, bottom: s.bottom, isNew: statusOf(member) === 'new', footprint: reach });
    }
  }
  return out;
}

/**
 * EZD-667 (vault/build/assumptions/EZD-667.md Settled "NE3-156 dedicated space"): the plan footprints of the upper
 * cabinet boxes over an outline (a microwave's), each reaching `backReach` in. behind the run into its wall, so a
 * receptacle drawn on the wall behind the box lies inside.
 */
export function upperBoxFootprintsOver(
  outline: readonly Point[],
  level: string,
  objects: readonly ModelObject[],
  backReach: number,
): Point[][] {
  return upperBoxesOver(outline, level, objects, backReach).map((b) => b.footprint);
}

/** M-100: the lowest upper cabinet box over a range or cooktop, or null when none hangs over it. */
export function lowestCabinetOver(unit: Rect, objects: readonly ModelObject[]): CabinetOver | null {
  const level = levelOf(unit);
  if (level === null) return null;
  return cabinetsOver(rectOutline(unit), level, objects)[0] ?? null;
}

const segmentDistance = (p: Point, a: Point, b: Point): number => {
  const ab = sub(b, a);
  const len2 = dot(ab, ab);
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), ab) / len2));
  const c = add(a, ab, t);
  return Math.hypot(p.x - c.x, p.y - c.y);
};

/** M-086, M-088: the least plan distance between two convex outlines (inches); 0 when they overlap or touch. */
export function outlineGap(a: readonly Point[], b: readonly Point[]): number {
  if (convexOverlap(a, b)) return 0;
  let best = Infinity;
  for (const [from, to] of [
    [a, b],
    [b, a],
  ] as const)
    for (const p of from)
      for (let i = 0; i < to.length; i++)
        best = Math.min(best, segmentDistance(p, to[i] as Point, to[(i + 1) % to.length] as Point));
  return best;
}

// ---------------------------------------------------------------------------------------------------------------
// EZD-657 (catalog M-098, M1804.4: "Doors may not swing within 12 in. horizontally of a vent terminal"): the plan
// distance from a point to the area a door's leaf sweeps, the quarter circle of the EZD-204b door symbol. 0 when the
// point lies inside it; else the least distance to its two leaf positions and its arc.

/** The quarter circle a door's leaf sweeps (DoorSymbol's hinge, radius and angles, degrees counter-clockwise). */
export type SwingSector = { hinge: Point; radius: number; startAngle: number; endAngle: number };

const angleIn = (deg: number, s: SwingSector) => {
  let a = deg;
  while (a < s.startAngle) a += 360;
  while (a >= s.startAngle + 360) a -= 360;
  return a <= s.endAngle;
};
const rayEnd = (s: SwingSector, deg: number): Point => ({
  x: s.hinge.x + s.radius * Math.cos((deg * Math.PI) / 180),
  y: s.hinge.y + s.radius * Math.sin((deg * Math.PI) / 180),
});
function toSegment(p: Point, a: Point, b: Point): number {
  const d = sub(b, a);
  const len2 = dot(d, d);
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), d) / len2));
  const q = add(a, d, t);
  return Math.hypot(p.x - q.x, p.y - q.y);
}

/** M-098: the plan distance (inches) from a point to a door's swing area; 0 inside it. */
export function pointToSwing(p: Point, s: SwingSector): number {
  const r = Math.hypot(p.x - s.hinge.x, p.y - s.hinge.y);
  const deg = (Math.atan2(p.y - s.hinge.y, p.x - s.hinge.x) * 180) / Math.PI;
  const within = r <= tol || angleIn(deg, s);
  if (within && r <= s.radius + tol) return 0;
  const legs = Math.min(
    toSegment(p, s.hinge, rayEnd(s, s.startAngle)),
    toSegment(p, s.hinge, rayEnd(s, s.endAngle)),
  );
  return within ? Math.min(legs, r - s.radius) : legs;
}

/** M-098: the swing area of a door (an opening of kind door with a swing), drawn on its host wall; null for a window
 * or a door with no swing, or one whose host wall is not in the model. */
export function doorSwingSector(door: ModelObject, objects: readonly ModelObject[]): SwingSector | null {
  if (door.type !== 'opening') return null;
  const hostId = door.data.geometry.hostWallId;
  const host =
    hostId === null
      ? null
      : (objects.find((o): o is Extract<ModelObject, { type: 'wall' }> => o.type === 'wall' && lower(o.id) === lower(hostId)) ??
        null);
  if (hostId !== null && host === null) return null;
  const s = doorSymbol(door, host);
  return s === null ? null : { hinge: s.hinge, radius: s.radius, startAngle: s.startAngle, endAngle: s.endAngle };
}
