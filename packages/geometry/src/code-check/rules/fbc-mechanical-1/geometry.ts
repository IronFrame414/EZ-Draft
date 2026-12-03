// EZD-624 (vault/build/assumptions/EZD-624.md Settled rows 1 and 2): the plan geometry the Mechanical (1 of 2) rules
// read. Pure functions of the model; the rules themselves are app-side
// (app/src/lib/code-check/rule-sets/fbc-mechanical-1.ts).
// - M-004: the 30 x 30 in. working space on the front side of an air handler or water heater (the fixture/hvac axis
//   rule: depth runs to the left of `axis`, the front faces the other way), clear of walls, base cabinets and fixtures.
//   It may slide along the front face while still spanning it. A door hosted on a wall leaves its width open.
// - M-005: a unit's clearances to the outline of the room that holds it (sides, back) and the room's width along it.
// - M-050: the stud depth of a wall (its stud layers).
import { cabinetFootprints } from '../../../countertops/trace';
import { fixtureOutline } from '../../../fixtures/fixtures';
import { isWallFixtureKind } from '../../../schema/fixture';
import type { ModelObject, Point } from '../../../schema';
import { wallFaceLines } from '../../../walls/wall';
import { add, dot, sub } from '../../../vec';

const lower = (id: string) => id.toLowerCase();
const tol = 1e-6;

// Numbers from the catalog's check text (vault/spec/code-rules.json M-004).
export const WORKING_SPACE_IN = 30; // M-004: at least 30 in. deep by 30 in. wide

type Unit = Extract<ModelObject, { type: 'fixture' } | { type: 'hvac' }>;
type Room = Extract<ModelObject, { type: 'room' }>;
type Wall = Extract<ModelObject, { type: 'wall' }>;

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

// The unit's frame: `axis` along its width, `back` the side its depth runs to (its front faces -back).
function frame(u: Unit) {
  const { center, axis } = u.data.geometry;
  return {
    c: center,
    axis,
    back: { x: -axis.y, y: axis.x },
    hw: u.data.attributes.width / 2,
    hd: u.data.attributes.depth / 2,
  };
}

/** M-004: the 30 x 30 in. working space in front of the unit, centered on it. */
export function workingSpace(u: Unit): Point[] {
  const f = frame(u);
  const front = { x: -f.back.x, y: -f.back.y };
  const face = add(f.c, front, f.hd);
  const half = WORKING_SPACE_IN / 2;
  const at = (s: number, d: number) => add(add(face, f.axis, s), front, d);
  return [at(-half, 0), at(half, 0), at(half, WORKING_SPACE_IN), at(-half, WORKING_SPACE_IN)];
}

/**
 * A wall's body on the floor, as convex pieces: the stretch between its two faces, less the width of each door it
 * hosts (not demolished), so a doorway is open floor.
 */
export function wallPieces(wall: Wall, objects: readonly ModelObject[]): Point[][] {
  const { start, end } = wall.data.geometry;
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (length <= tol) return [];
  const dir = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
  const gaps: [number, number][] = [];
  for (const o of objects) {
    if (o.type !== 'opening' || !live(o) || o.data.attributes.kind !== 'door') continue;
    if (o.data.geometry.hostWallId === null || lower(o.data.geometry.hostWallId) !== lower(wall.id)) continue;
    const s = dot(sub(o.data.geometry.center, start), dir);
    gaps.push([s - o.data.attributes.width / 2, s + o.data.attributes.width / 2]);
  }
  gaps.sort((a, b) => a[0] - b[0]);
  const stretches: [number, number][] = [];
  let from = 0;
  for (const [a, b] of gaps) {
    if (a > from + tol) stretches.push([from, Math.min(a, length)]);
    from = Math.max(from, b);
  }
  if (from < length - tol) stretches.push([from, length]);
  const { left, right } = wallFaceLines(wall.data);
  return stretches.map(([a, b]) => [
    add(left.start, dir, a),
    add(left.start, dir, b),
    add(right.start, dir, b),
    add(right.start, dir, a),
  ]);
}

// Fixtures that stand on the floor (a hood and the wall-hung shower head and handle do not), and the air handlers and
// condensers.
function floorOutline(o: ModelObject): Point[] | null {
  if (o.type === 'fixture') {
    const k = o.data.attributes.kind;
    return k === 'hood' || isWallFixtureKind(k) ? null : fixtureOutline(o.data);
  }
  if (o.type === 'hvac' && (o.data.attributes.kind === 'air_handler' || o.data.attributes.kind === 'condenser')) {
    return fixtureOutline(o.data);
  }
  if (o.type === 'tile_shower') return o.data.geometry.footprint;
  return null;
}

type Local = { u: number; w: number };

// Clips a convex outline (in the unit's frame: u along its width, w out from its front face) to the strip
// 0 <= w <= depth; null when no area of it lies inside.
function clipToStrip(points: readonly Local[], depth: number): Local[] | null {
  let poly = [...points];
  const planes: [(p: Local) => boolean, number][] = [
    [(p) => p.w >= 0, 0],
    [(p) => p.w <= depth, depth],
  ];
  for (const [keep, cut] of planes) {
    const out: Local[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i] as Local;
      const b = poly[(i + 1) % poly.length] as Local;
      if (keep(a)) out.push(a);
      if (keep(a) !== keep(b)) {
        const t = (cut - a.w) / (b.w - a.w);
        out.push({ u: a.u + (b.u - a.u) * t, w: cut });
      }
    }
    poly = out;
    if (poly.length === 0) return null;
  }
  const ws = poly.map((p) => p.w);
  const us = poly.map((p) => p.u);
  if (Math.max(...ws) - Math.min(...ws) <= tol || Math.max(...us) - Math.min(...us) <= tol) return null;
  return poly;
}

/**
 * M-004: the ids of what stands in the unit's working space on its floor (not demolished): walls (less their doorways),
 * base cabinets, floor fixtures, tile showers and other air handlers and condensers. The space is 30 in. deep from the
 * front face and 30 in. wide (the unit's width when wider); it may slide along the front face as long as it still spans
 * the unit's whole front, and it is clear when some such place touches nothing (touching its edge does not count).
 * Empty when it is clear; otherwise every object that stands in one of its places.
 */
export function workingSpaceBlockers(
  u: Unit,
  objects: readonly ModelObject[],
  // A unit in a closet: the space is only as wide as the unit (M-006's service space has depth, no 30 in. width).
  opts: { unitWidthOnly?: boolean } = {},
): string[] {
  const f = frame(u);
  const front = { x: -f.back.x, y: -f.back.y };
  const face = add(f.c, front, f.hd);
  const width = opts.unitWidthOnly === true ? 2 * f.hw : Math.max(WORKING_SPACE_IN, 2 * f.hw);
  // The window's left end along the width: from hw - width (flush right) to -hw (flush left).
  const lo = f.hw - width;
  const hi = -f.hw;
  const level = levelOf(u);
  const outlines: { id: string; outline: readonly Point[] }[] = [];
  for (const o of objects) {
    if (lower(o.id) === lower(u.id) || !live(o) || !sameLevel(o, u)) continue;
    if (o.type === 'wall') {
      for (const p of wallPieces(o, objects)) outlines.push({ id: o.id, outline: p });
      continue;
    }
    const outline = floorOutline(o);
    if (outline !== null) outlines.push({ id: o.id, outline });
  }
  if (level !== null) for (const c of cabinetFootprints(objects.filter(live), level)) outlines.push(c);

  // Each obstacle bars the window's left end from an open stretch (a, b).
  const barred: { id: string; a: number; b: number }[] = [];
  for (const { id, outline } of outlines) {
    const local = outline.map((p) => {
      const d = sub(p, face);
      return { u: dot(d, f.axis), w: dot(d, front) };
    });
    const part = clipToStrip(local, WORKING_SPACE_IN);
    if (part === null) continue;
    const us = part.map((p) => p.u);
    const a = Math.min(...us) - width + tol;
    const b = Math.max(...us) - tol;
    if (b > lo && a < hi) barred.push({ id, a, b });
  }
  barred.sort((x, y) => x.a - y.a);
  let at = lo;
  for (const r of barred) {
    if (r.a >= at) break;
    if (r.b > at) at = r.b;
  }
  if (at <= hi + tol) return [];
  return [...new Set(barred.map((r) => r.id))];
}

/**
 * M-005: the unit's clearances to the outline of the room holding it, in its own frame: the least gap at either side
 * (along its width), the gap behind it, and the room's extent along its width (inches).
 */
export function roomClearances(u: Unit, room: Room): { side: number; back: number; roomWidth: number } {
  const f = frame(u);
  let uMin = Infinity;
  let uMax = -Infinity;
  let vMax = -Infinity;
  for (const p of room.data.geometry.boundary) {
    const d = sub(p, f.c);
    const s = dot(d, f.axis);
    const v = dot(d, f.back);
    uMin = Math.min(uMin, s);
    uMax = Math.max(uMax, s);
    vMax = Math.max(vMax, v);
  }
  return {
    side: Math.min(-f.hw - uMin, uMax - f.hw),
    back: vMax - f.hd,
    roomWidth: uMax - uMin,
  };
}

/** M-050: a wall's stud depth, the sum of its stud layers (inches); null when it has none. */
export function studDepth(wall: Wall): number | null {
  const studs = wall.data.attributes.layers.filter((l) => l.material === 'stud');
  return studs.length === 0 ? null : studs.reduce((sum, l) => sum + l.thickness, 0);
}

/** The distance from a point to the nearest face of a wall (inches). */
export function distanceToWall(p: Point, wall: Wall): number {
  const { left, right } = wallFaceLines(wall.data);
  return Math.min(segmentDistance(p, left.start, left.end), segmentDistance(p, right.start, right.end));
}
function segmentDistance(p: Point, a: Point, b: Point): number {
  const d = sub(b, a);
  const len2 = dot(d, d);
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, dot(sub(p, a), d) / len2));
  return Math.hypot(p.x - (a.x + t * d.x), p.y - (a.y + t * d.y));
}
