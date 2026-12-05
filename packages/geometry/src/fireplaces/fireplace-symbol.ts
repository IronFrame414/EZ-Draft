// EZD-653 (Q-0789; Q-0705 "standard drafting marks"; phase-57 EZD-653 "placed against a wall like a fixture ... Plan
// symbol: firebox outline with a masonry hatch, the opening line, the hearth extension dashed in front and the chimney
// outline, in the drawing list"; AC-EZD-653-1, -3; vault/build/assumptions/EZD-653.md Open rows): the plan drawing of
// one fireplace, its placement against a wall, its pick shape and its move. Pure.
//
// The fireplace's `center` is the middle of the firebox opening and `axis` the unit direction the opening's width runs
// along. As a fixture's, its back is the left of the axis and its front (into the room) the right. In the fireplace's
// own frame `u` runs along the axis and `v` toward the front, so the opening line is v = 0:
// - the firebox is the opening width wide and the firebox depth deep (FIREPLACE_DRAWN_DEPTH_IN when not given, RC-084's
//   least depth), behind the opening;
// - its masonry, FIREPLACE_WALL_IN thick (RC-083's least wall with a lining), wraps its sides and back, and is the
//   hatched U-shaped outline (eight sides, both jamb faces included); a factory-built unit draws the same outline without the hatch;
// - the hearth extension runs `hearthFront` in front of the opening and `hearthSides` beyond each side of it, drawn
//   dashed on its front and two sides (its back is the fireplace's face); none when `hearthFront` is 0;
// - the chimney is a rectangle behind the masonry, centred on the opening (FIREPLACE_CHIMNEY_IN), none when there is no
//   chimney.
import { hatchSegments } from '../drawing/hatch';
import type { DrawingItem } from '../drawing/types';
import type { ModelObject, Point } from '../schema';
import type { FireplaceData } from '../schema/fireplace';
import type { PickShape } from '../selection/shapes';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { wallFaceOffsets, wallLength, type WallObject } from '../walls/wall';

export type FireplaceObject = Extract<ModelObject, { type: 'fireplace' }>;

/** The firebox depth drawn when none is given, in inches (RC-084: at least 20 in.). */
export const FIREPLACE_DRAWN_DEPTH_IN = 20;
/** The masonry around the firebox's sides and back, in inches (RC-083: at least 8 in. with a lining). */
export const FIREPLACE_WALL_IN = 8;
/** The masonry hatch: 45° lines this far apart, in inches. */
export const FIREPLACE_HATCH = { angleDeg: 45, spacingIn: 4 } as const;
/** The chimney outline, width along the opening and depth behind the masonry, in inches. */
export const FIREPLACE_CHIMNEY_IN = {
  masonry: { width: 24, depth: 16 },
  factory_built: { width: 14, depth: 14 },
} as const;

type Frame = { c: Point; a: Point; f: Point; half: number; depth: number };

function frameOf(data: Pick<FireplaceData, 'geometry' | 'attributes'>): Frame {
  const { center, axis } = data.geometry;
  return {
    c: center,
    a: axis,
    f: { x: axis.y, y: -axis.x },
    half: data.attributes.openingWidth / 2,
    depth: data.attributes.fireboxDepth ?? FIREPLACE_DRAWN_DEPTH_IN,
  };
}

// The point `u` along the opening and `v` in front of it.
const at = (fr: Frame, u: number, v: number): Point => ({
  x: fr.c.x + fr.a.x * u + fr.f.x * v,
  y: fr.c.y + fr.a.y * u + fr.f.y * v,
});

/** How far the fireplace's back is behind the opening line: the firebox depth and the masonry behind it. */
export const fireplaceBackIn = (data: Pick<FireplaceData, 'attributes'>): number =>
  (data.attributes.fireboxDepth ?? FIREPLACE_DRAWN_DEPTH_IN) + FIREPLACE_WALL_IN;

/** The firebox's masonry outline, a U open to the front: outer corners, then the inner (firebox) corners. */
export function fireplaceMasonry(o: FireplaceObject): Point[] {
  const fr = frameOf(o.data);
  const w = fr.half + FIREPLACE_WALL_IN;
  const back = fr.depth + FIREPLACE_WALL_IN;
  return [
    at(fr, -w, 0),
    at(fr, -w, -back),
    at(fr, w, -back),
    at(fr, w, 0),
    at(fr, fr.half, 0),
    at(fr, fr.half, -fr.depth),
    at(fr, -fr.half, -fr.depth),
    at(fr, -fr.half, 0),
  ];
}

/** The hearth extension's three dashed sides (left side, front, right side), none when it has no depth. */
export function fireplaceHearthLines(o: FireplaceObject): { from: Point; to: Point }[] {
  const { hearthFront, hearthSides } = o.data.attributes;
  if (!(hearthFront > 0)) return [];
  const fr = frameOf(o.data);
  const x = fr.half + hearthSides;
  return [
    { from: at(fr, -x, 0), to: at(fr, -x, hearthFront) },
    { from: at(fr, -x, hearthFront), to: at(fr, x, hearthFront) },
    { from: at(fr, x, hearthFront), to: at(fr, x, 0) },
  ];
}

/** The chimney's outline behind the masonry, or null when the fireplace has no chimney. */
export function fireplaceChimney(o: FireplaceObject): Point[] | null {
  const kind = o.data.attributes.chimney;
  if (kind === 'none') return null;
  const size = FIREPLACE_CHIMNEY_IN[kind];
  const fr = frameOf(o.data);
  const back = fr.depth + FIREPLACE_WALL_IN;
  const w = size.width / 2;
  return [at(fr, -w, -back), at(fr, -w, -back - size.depth), at(fr, w, -back - size.depth), at(fr, w, -back)];
}

/** The fireplace's pick outline: its masonry and hearth extension (the chimney is not picked). */
export function fireplaceOutline(o: FireplaceObject): [Point, Point, Point, Point] {
  const fr = frameOf(o.data);
  const w = Math.max(fr.half + FIREPLACE_WALL_IN, fr.half + o.data.attributes.hearthSides);
  const back = fr.depth + FIREPLACE_WALL_IN;
  const front = Math.max(o.data.attributes.hearthFront, 0);
  return [at(fr, -w, -back), at(fr, w, -back), at(fr, w, front), at(fr, -w, front)];
}

function shoelace(points: readonly Point[]): number {
  let twice = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i]!;
    const q = points[(i + 1) % points.length]!;
    twice += p.x * q.y - q.x * p.y;
  }
  return Math.abs(twice / 2);
}

/** AC-EZD-653-3: a fireplace picks by its masonry and hearth extension. */
export function fireplacePickShape(o: FireplaceObject): PickShape {
  const points = fireplaceOutline(o);
  return { kind: 'quad', points, area: shoelace(points) };
}

/**
 * AC-EZD-653-1: the plan items of one fireplace, on its status layer: the masonry outline (cut weight) with its 45°
 * hatch (masonry and masonry heater only), the opening line, the hearth extension dashed (hidden weight) and the
 * chimney outline (beyond weight).
 */
export function fireplaceItems(o: FireplaceObject): DrawingItem[] {
  const layer = o.data.status;
  const base = { layer, objectId: o.id } as const;
  const items: DrawingItem[] = [];
  const masonry = fireplaceMasonry(o);
  for (let i = 0; i < masonry.length; i++)
    items.push({ ...base, kind: 'line', role: 'cut', from: masonry[i]!, to: masonry[(i + 1) % masonry.length]! });
  if (o.data.attributes.construction !== 'factory_built')
    items.push({
      ...base,
      kind: 'hatch',
      role: 'beyond',
      boundary: masonry,
      segments: hatchSegments(masonry, FIREPLACE_HATCH.angleDeg, FIREPLACE_HATCH.spacingIn),
    });
  // The opening line closes the U across the front.
  items.push({ ...base, kind: 'line', role: 'beyond', from: masonry[7]!, to: masonry[4]! });
  for (const h of fireplaceHearthLines(o)) items.push({ ...base, kind: 'line', role: 'hidden', ...h });
  const chimney = fireplaceChimney(o);
  if (chimney !== null)
    for (let i = 0; i < chimney.length - 1; i++)
      items.push({ ...base, kind: 'line', role: 'beyond', from: chimney[i]!, to: chimney[i + 1]! });
  return items;
}

/** The fireplace moved by `d`. */
export function moveFireplace(o: FireplaceObject, d: Point): FireplaceObject {
  const { center } = o.data.geometry;
  return {
    ...o,
    data: {
      ...o.data,
      geometry: { ...o.data.geometry, center: { x: center.x + d.x, y: center.y + d.y } },
    },
  };
}

const tol = COMPARISON_TOLERANCE_IN;
const lower = (id: string) => id.toLowerCase();

function pointSegmentDistance(p: Point, s: Point, e: Point): number {
  const L = Math.hypot(e.x - s.x, e.y - s.y);
  if (L <= tol) return Math.hypot(p.x - s.x, p.y - s.y);
  const d = { x: (e.x - s.x) / L, y: (e.y - s.y) / L };
  const t = Math.min(L, Math.max(0, (p.x - s.x) * d.x + (p.y - s.y) * d.y));
  return Math.hypot(p.x - (s.x + d.x * t), p.y - (s.y + d.y * t));
}

/**
 * AC-EZD-653-1: a new fireplace's geometry against the nearest wall of `level` within `captureIn` of `at` (ties to the
 * lower id), on the side clicked: its back on that wall's face, its opening facing into the room, centred on the wall
 * under the click and kept between the wall's ends (centred on a wall shorter than its masonry). Null when no wall is
 * near: a fireplace is never dropped in open floor. Nothing ties it to the wall afterward (no host is stored).
 */
export function placeFireplaceOnWall(input: {
  data: FireplaceData;
  at: Point;
  objects: readonly ModelObject[];
  captureIn: number;
}): FireplaceData | null {
  const { at: p, data, captureIn } = input;
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y) || !(captureIn >= 0)) return null;
  const near = input.objects
    .filter(
      (o): o is WallObject =>
        o.type === 'wall' &&
        lower(o.data.level) === lower(data.level) &&
        wallLength(o.data.geometry) > tol,
    )
    .map((w) => ({ w, dist: pointSegmentDistance(p, w.data.geometry.start, w.data.geometry.end) }))
    .filter((x) => x.dist <= captureIn)
    .sort((a, b) => a.dist - b.dist || (lower(a.w.id) < lower(b.w.id) ? -1 : 1));
  const first = near[0];
  if (first === undefined) return null;
  const wall = first.w;
  const { start, end } = wall.data.geometry;
  const L = wallLength(wall.data.geometry);
  const d = { x: (end.x - start.x) / L, y: (end.y - start.y) / L };
  const nL = { x: -d.y, y: d.x };
  const turn = (end.x - start.x) * (p.y - start.y) - (end.y - start.y) * (p.x - start.x);
  const left = turn >= 0;
  const { oL, oR } = wallFaceOffsets(wall);
  // Into the room on the side clicked, and the face's offset from the wall line along nL.
  const n = left ? nL : { x: -nL.x, y: -nL.y };
  const face = left ? oL : oR;
  const half = data.attributes.openingWidth / 2 + FIREPLACE_WALL_IN;
  const along = (p.x - start.x) * d.x + (p.y - start.y) * d.y;
  const s = L < 2 * half ? L / 2 : Math.min(L - half, Math.max(half, along));
  const back = fireplaceBackIn(data);
  const center = {
    x: start.x + d.x * s + nL.x * face + n.x * back,
    y: start.y + d.y * s + nL.y * face + n.y * back,
  };
  // The front (the right of the axis, (a.y, -a.x)) looks into the room along n.
  const axis = { x: -n.y === 0 ? 0 : -n.y, y: n.x === 0 ? 0 : n.x };
  return { ...data, geometry: { center, axis } };
}
