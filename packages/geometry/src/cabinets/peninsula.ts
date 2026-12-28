// EZD-3059 (2.5D build spec "Model data > Island or peninsula run": attachedWallId, peninsulas only; ticket spec_ref;
// AC-EZD-3059-1 to -3; vault/build/assumptions/EZD-3059.md): a run off every wall that is placed or dragged so one end
// is within 8" of a wall's inside face snaps that end flush to the face, turns square to the wall and becomes a
// peninsula attached to it; one more than 8" from every face is an island with no attached wall. Pure: never mutates
// its input. (Imported by moves/selection.ts, so it reads only the walls and the run's own members.)
import type { ModelObject, Point } from '../schema';
import { effectiveCabinetRunKind } from '../schema/cabinet';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { add, clamp, cross, dot, sub } from '../vec';
import { wallInsideNormal, wallInsideSide } from '../walls/frame';
import { wallFaceLines, type WallObject } from '../walls/wall';
import { isCabinetRunMember, type CabinetRun, type CabinetRunMember } from './run';

const tol = COMPARISON_TOLERANCE_IN;
const lower = (s: string) => s.toLowerCase();

// The spec's placement snap ("Geometry and height rules > Cabinet placement on a wall"), as the ticket settles it.
export const PENINSULA_SNAP_IN = 8;

// An end faces a wall when its outward direction is within 45 degrees of straight into the face, so a run lying along
// a wall never swings round onto it.
const FACING_COS = Math.SQRT1_2;

type P = Point;
const leftOf = (u: P): P => ({ x: -u.y, y: u.x });
// A computed unit vector with its rounding dust cleared, so a square axis stores as 0 and 1.
const clean = (v: number) =>
  Math.abs(v) <= 1e-12 ? 0 : Math.abs(Math.abs(v) - 1) <= 1e-12 ? Math.sign(v) : v;

function pointSegment(p: P, a: P, b: P): number {
  const d = sub(b, a);
  const L2 = dot(d, d);
  const t = L2 <= 0 ? 0 : clamp(dot(sub(p, a), d) / L2, 0, 1);
  return Math.hypot(p.x - (a.x + d.x * t), p.y - (a.y + d.y * t));
}

function segmentsCross(a: P, b: P, c: P, d: P): boolean {
  const side = (o: P, p: P, q: P) => cross(sub(p, o), sub(q, o));
  const d1 = side(c, d, a);
  const d2 = side(c, d, b);
  const d3 = side(a, b, c);
  const d4 = side(a, b, d);
  return d1 * d2 < 0 && d3 * d4 < 0;
}

/** The shortest distance between segments a-b and c-d (0 when they cross). */
function segmentDistance(a: P, b: P, c: P, d: P): number {
  if (segmentsCross(a, b, c, d)) return 0;
  return Math.min(
    pointSegment(a, c, d),
    pointSegment(b, c, d),
    pointSegment(c, a, b),
    pointSegment(d, a, b),
  );
}

/** Every member hosted on `run` (both rows). */
export function runMembersOf(run: CabinetRun, objects: readonly ModelObject[]): CabinetRunMember[] {
  const key = lower(run.id);
  return objects.filter(
    (o): o is CabinetRunMember =>
      isCabinetRunMember(o) &&
      o.data.geometry?.host.kind === 'run' &&
      lower(o.data.geometry.host.runId) === key,
  );
}

/**
 * The run's footprint along its axis: its length (the largest offset plus width of its base-row members, those in no
 * row counted as base) and its depth (its deepest base member). Null with no base member.
 */
export function runFootprint(
  run: CabinetRun,
  objects: readonly ModelObject[],
): { length: number; depth: number } | null {
  const upper = new Set(run.data.attributes.upper.map(lower));
  let length = 0;
  let depth = 0;
  let any = false;
  for (const m of runMembersOf(run, objects)) {
    if (upper.has(lower(m.id))) continue;
    any = true;
    length = Math.max(length, m.data.geometry!.offset + m.data.attributes.width);
    depth = Math.max(depth, m.data.attributes.depth);
  }
  return any && length > tol && depth > tol ? { length, depth } : null;
}

export type PeninsulaAttach = {
  wall: WallObject;
  end: 'start' | 'end';
  /** The end face's shortest distance to the wall's inside face, inches. */
  distance: number;
};

/**
 * The wall an island or peninsula run's end is within 8" of (its end face, back corner to front corner, against the
 * wall's inside-face segment, the end facing the face within 45 degrees), nearest first; null when there is none or
 * the run is on a wall. Walls on the run's level only.
 */
export function peninsulaWallAt(
  run: CabinetRun,
  objects: readonly ModelObject[],
): PeninsulaAttach | null {
  const g = run.data.geometry;
  if (g.hostWallId !== null) return null;
  const foot = runFootprint(run, objects);
  if (foot === null) return null;
  const len = Math.hypot(g.axis.x, g.axis.y);
  if (len <= tol) return null;
  const u = { x: g.axis.x / len, y: g.axis.y / len };
  const f = leftOf(u);
  const level = lower(run.data.level);
  let best: PeninsulaAttach | null = null;
  for (const o of objects) {
    if (o.type !== 'wall' || lower(o.data.level) !== level) continue;
    const wall = o as WallObject;
    const n = wallInsideNormal(wall);
    if (n === null) continue;
    const face = wallFaceLines(wall.data)[wallInsideSide(wall)];
    for (const [end, along, out] of [
      ['start', 0, -1],
      ['end', foot.length, 1],
    ] as const) {
      // Facing the face: the end's outward direction points against the face's room-side normal.
      if (out * dot(u, n) > -FACING_COS) continue;
      const back = add(g.start, u, along);
      const front = add(back, f, foot.depth);
      const distance = segmentDistance(back, front, face.start, face.end);
      if (distance > PENINSULA_SNAP_IN + tol) continue;
      if (best !== null && distance >= best.distance - tol) continue;
      best = { wall, end, distance };
    }
  }
  return best;
}

const degrees = (v: P) => (Math.atan2(v.y, v.x) * 180) / Math.PI;
const norm360 = (deg: number) => {
  const r = ((deg % 360) + 360) % 360;
  return Math.abs(r - 360) <= 1e-9 || Math.abs(r) <= 1e-9 ? 0 : r;
};

/**
 * The run as it settles where it now stands: within 8" of a wall's inside face (peninsulaWallAt) the attached end
 * goes flush to the face, the run turns square to the wall about that end's middle, and it becomes a peninsula with
 * attachedWallId that wall; otherwise an island with no attached wall. Members with their own plan place turn and
 * move with the run. Returns the changed run and members (empty when nothing changes). A run on a wall, or a wall
 * kind, is left as it is.
 */
export function settleIslandRun(run: CabinetRun, objects: readonly ModelObject[]): ModelObject[] {
  const g = run.data.geometry;
  const kind = effectiveCabinetRunKind(run.data.attributes.kind, g.hostWallId);
  if (g.hostWallId !== null || kind === 'wall') return [];
  const hit = peninsulaWallAt(run, objects);
  const attrs = run.data.attributes;
  if (hit === null) {
    if (kind === 'island' && attrs.attachedWallId === undefined) return [];
    const { attachedWallId: _gone, ...rest } = attrs;
    void _gone;
    return [
      { ...run, data: { ...run.data, attributes: { ...rest, kind: 'island' } } } as CabinetRun,
    ];
  }
  const foot = runFootprint(run, objects)!;
  const len = Math.hypot(g.axis.x, g.axis.y);
  const u = { x: g.axis.x / len, y: g.axis.y / len };
  const f = leftOf(u);
  const n = wallInsideNormal(hit.wall)!;
  const face = wallFaceLines(hit.wall.data)[wallInsideSide(hit.wall)];
  // The attached end's middle, and its foot on the face's line.
  const along = hit.end === 'start' ? 0 : foot.length;
  const mid = add(add(g.start, u, along), f, foot.depth / 2);
  const onFace = add(mid, n, -dot(sub(mid, face.start), n));
  // The run goes from the face into the room: its start end attached runs along the normal, its far end against it.
  const raw = hit.end === 'start' ? n : { x: -n.x, y: -n.y };
  const u2 = { x: clean(raw.x), y: clean(raw.y) };
  const f2 = leftOf(u2);
  const back2 = add(onFace, f2, -foot.depth / 2);
  const start2 = hit.end === 'start' ? back2 : add(back2, u2, -foot.length);
  const turn = degrees(u2) - degrees(u);
  // A member's place in the run's frame stays the same.
  const place = (p: P): P => {
    const d = sub(p, g.start);
    return add(add(start2, u2, dot(d, u)), f2, dot(d, f));
  };
  const moved = !(
    Math.abs(start2.x - g.start.x) <= tol &&
    Math.abs(start2.y - g.start.y) <= tol &&
    Math.abs(u2.x - u.x) <= 1e-9 &&
    Math.abs(u2.y - u.y) <= 1e-9
  );
  const out: ModelObject[] = [];
  const sameAttach =
    kind === 'peninsula' &&
    attrs.attachedWallId !== undefined &&
    lower(attrs.attachedWallId) === lower(hit.wall.id);
  if (moved || !sameAttach)
    out.push({
      ...run,
      data: {
        ...run.data,
        geometry: { ...g, start: start2, axis: u2 },
        attributes: { ...attrs, kind: 'peninsula', attachedWallId: hit.wall.id },
      },
    } as CabinetRun);
  if (!moved) return out;
  for (const m of runMembersOf(run, objects)) {
    const mg = m.data.geometry!;
    if (mg.position === undefined) continue;
    out.push({
      ...m,
      data: {
        ...m.data,
        geometry: {
          ...mg,
          position: place(mg.position),
          ...(mg.rotation === undefined && Math.abs(turn) <= 1e-9
            ? {}
            : { rotation: norm360((mg.rotation ?? 0) + turn) }),
        },
      },
    } as CabinetRunMember);
  }
  return out;
}

/**
 * An island or peninsula run moved by `delta` in a Plan drag: its start and every member's own plan place move by
 * the delta, then it settles (settleIslandRun) against the walls in `objects`. The changed run and members; empty for
 * a zero delta or a run on a wall.
 */
export function dragIslandRun(
  run: CabinetRun,
  objects: readonly ModelObject[],
  delta: Point,
): ModelObject[] {
  if (!Number.isFinite(delta.x) || !Number.isFinite(delta.y)) return [];
  if (run.data.geometry.hostWallId !== null) return [];
  if (Math.hypot(delta.x, delta.y) <= tol) return [];
  const g = run.data.geometry;
  const movedRun = {
    ...run,
    data: { ...run.data, geometry: { ...g, start: add(g.start, delta, 1) } },
  } as CabinetRun;
  const members = runMembersOf(run, objects).map((m) => {
    const mg = m.data.geometry!;
    if (mg.position === undefined) return m;
    return {
      ...m,
      data: { ...m.data, geometry: { ...mg, position: add(mg.position, delta, 1) } },
    } as CabinetRunMember;
  });
  const swap = new Map<string, ModelObject>([
    [lower(run.id), movedRun],
    ...members.map((m) => [lower(m.id), m] as const),
  ]);
  const after = objects.map((o) => swap.get(lower(o.id)) ?? o);
  const settled = new Map(settleIslandRun(movedRun, after).map((o) => [lower(o.id), o]));
  return [movedRun, ...members.filter((m) => m.data.geometry!.position !== undefined)].map(
    (o) => settled.get(lower(o.id)) ?? o,
  );
}
