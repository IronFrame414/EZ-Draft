// EZD-622 (vault/build/assumptions/EZD-622.md Settled rows 1 and 2): the plan geometry the construction chapters
// (2 of 2) rules read: the walls bounding a tub or shower (RC-062, RC-064) and what sits under an attic hatch
// (RC-081). Pure functions of the model; the rules themselves are app-side
// (app/src/lib/code-check/fbc-construction-2-rules.ts).
import { cabinetRunLayout } from '../../../cabinets/elevation';
import type { CabinetRun } from '../../../cabinets/run';
import { fixtureOutline } from '../../../fixtures/fixtures';
import type { ModelObject, Point } from '../../../schema';
import { wallFaceLines, type WallObject } from '../../../walls/wall';
import { add, dot, sub } from '../../../vec';

const lower = (id: string) => id.toLowerCase();
const tol = 1e-6;
// A wall bounds an outline when two of the outline's corners lie within this of one of its faces (as P-037 reads
// the walls of a tub with a shower).
export const BOUND_REACH_IN = 1;

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

const levelOf = (o: ModelObject): string | null => {
  const l = (o.data as { level?: unknown }).level;
  return typeof l === 'string' ? l : null;
};
const sameLevel = (a: ModelObject, b: ModelObject) => {
  const la = levelOf(a);
  const lb = levelOf(b);
  return la !== null && lb !== null && lower(la) === lower(lb);
};
const live = (o: ModelObject) => (o.data as { status?: unknown }).status !== 'demo';

/** The plan outline of a tub, a prefab shower or a tile shower; null for anything else. */
export function tubOrShowerOutline(o: ModelObject): readonly Point[] | null {
  if (o.type === 'tile_shower') return o.data.geometry.footprint;
  if (o.type === 'fixture' && (o.data.attributes.kind === 'tub' || o.data.attributes.kind === 'shower_prefab')) {
    return fixtureOutline(o.data);
  }
  return null;
}

/** The tubs and showers (not demolished, on the wall's floor) the wall bounds: one of its faces runs along an edge. */
export function tubsAndShowersAgainst(wall: WallObject, objects: readonly ModelObject[]): ModelObject[] {
  const { left, right } = wallFaceLines(wall.data);
  return objects.filter((o) => {
    if (!live(o) || !sameLevel(o, wall)) return false;
    const outline = tubOrShowerOutline(o);
    if (outline === null) return false;
    return [left, right].some(
      (f) => outline.filter((c) => distanceToSegment(c, f.start, f.end) <= BOUND_REACH_IN + tol).length >= 2,
    );
  });
}

// Separating axis test for two convex outlines: they overlap when no edge normal of either separates them. Touching
// edges (no shared area) do not count.
function project(outline: readonly Point[], axis: Point): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const p of outline) {
    const d = p.x * axis.x + p.y * axis.y;
    if (d < min) min = d;
    if (d > max) max = d;
  }
  return [min, max];
}
export function convexOverlap(a: readonly Point[], b: readonly Point[]): boolean {
  for (const outline of [a, b]) {
    for (let i = 0; i < outline.length; i++) {
      const p = outline[i] as Point;
      const q = outline[(i + 1) % outline.length] as Point;
      const axis = { x: -(q.y - p.y), y: q.x - p.x };
      const len = Math.hypot(axis.x, axis.y);
      if (len === 0) continue;
      const n = { x: axis.x / len, y: axis.y / len };
      const [amin, amax] = project(a, n);
      const [bmin, bmax] = project(b, n);
      if (amax <= bmin + tol || bmax <= amin + tol) return false;
    }
  }
  return true;
}

type Access = Extract<ModelObject, { type: 'access' }>;

/** An access's plan rectangle: its width along its axis, its depth across it. */
export const accessOutline = (o: Access): readonly Point[] => fixtureOutline(o.data);

// The run's front: the side of its axis away from the host wall's body; for a run off every wall the axis's left
// side (as countertops/trace.ts places base boxes).
function frontOf(run: CabinetRun, objects: readonly ModelObject[]): Point {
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

/**
 * Every member of a cabinet run on the floor, base and upper rows (boxes, fillers, panels, corners and open shelves),
 * as its plan footprint: from the wall face (or the run line) out to its own depth along the run's front.
 */
export function cabinetMemberFootprints(
  objects: readonly ModelObject[],
  level: string,
): { id: string; outline: Point[] }[] {
  const out: { id: string; outline: Point[] }[] = [];
  for (const o of objects) {
    if (o.type !== 'cabinet_run' || lower(String(o.data.level)) !== lower(level)) continue;
    const run = o as CabinetRun;
    const layout = cabinetRunLayout(run, objects);
    const { start, axis } = run.data.geometry;
    const front = frontOf(run, objects);
    const at = (u: number, v: number) => add(add(start, axis, u), front, v);
    for (const slot of [...layout.base, ...layout.upper]) {
      out.push({
        id: slot.id,
        outline: [at(slot.x, 0), at(slot.x + slot.width, 0), at(slot.x + slot.width, slot.depth), at(slot.x, slot.depth)],
      });
    }
  }
  return out;
}

/**
 * What sits under an attic hatch on its floor (RC-081, Settled row 1): the ids of the cabinet run members (base and
 * upper rows: boxes, fillers, panels, corners and open shelves) and the fixtures whose plan outline overlaps the hatch.
 */
export function objectsUnderHatch(hatch: Access, objects: readonly ModelObject[]): string[] {
  const outline = accessOutline(hatch);
  const level = levelOf(hatch);
  const out: string[] = [];
  if (level !== null) {
    for (const f of cabinetMemberFootprints(
      objects.filter((o) => live(o)),
      level,
    )) {
      if (convexOverlap(outline, f.outline)) out.push(f.id);
    }
  }
  for (const o of objects) {
    if (o.type !== 'fixture' || !live(o) || !sameLevel(o, hatch)) continue;
    if (convexOverlap(outline, fixtureOutline(o.data))) out.push(o.id);
  }
  return out;
}
