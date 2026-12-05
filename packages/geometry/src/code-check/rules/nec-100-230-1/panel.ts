// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Panel position", "NE2-020 to 022 and 025, working space",
// "NE2-027 light at the panel; NE2-028 dedicated space"; Open rows): where a panel sits on the plan and what stands in
// front of it. Pure functions of the model.
// - A panel is placed when its point lies on a wall (within the wall's thickness, plus 1 in.). Panels made by New
//   circuit and the existing-panel form sit at the origin on no wall, so they are not placed.
// - It faces the side of its host wall its point is offset to; a point on the wall's middle faces the side that has
//   a room (the left side first). The room on that side, if any, is the panel's room; none means outdoors.
// - The working space is a window in front of the face, as wide as Panel width or 30 in. (whichever is greater) and
//   36 in. deep. It may slide along the face as long as it spans the panel (Panel width not set reads as 30 in., so the
//   window is centered). It is clear when some such place touches nothing (touching its edge does not count).
import { cabinetFootprints } from '../../../countertops/trace';
import { fixtureOutline } from '../../../fixtures/fixtures';
import { doorSymbol } from '../../../openings/door-symbol';
import { pointInRing } from '../../../rooms/area';
import type { ModelDocument, ModelObject, Point } from '../../../schema';
import { isWallFixtureKind } from '../../../schema/fixture';
import { beamBoxes, ceilingHeightAt, ceilingSurface, type CeilingSurface } from '../../../scene3d/ceiling-mesh';
import { roomPlateHeight } from '../../../ceiling/beams';
import { wallFaceLines } from '../../../walls/wall';
import { add, cross, dot, sub } from '../../../vec';

const tol = 1e-6;
const lower = (s: string) => s.toLowerCase();
const sameId = (a: string, b: string) => lower(a) === lower(b);

export type Panel = Extract<ModelObject, { type: 'panel' }>;
type Wall = Extract<ModelObject, { type: 'wall' }>;
type Room = Extract<ModelObject, { type: 'room' }>;

const levelOf = (o: ModelObject): string | null => {
  const l = (o.data as { level?: unknown }).level;
  return typeof l === 'string' ? l : null;
};
const sameLevel = (a: ModelObject, b: ModelObject) => {
  const la = levelOf(a);
  const lb = levelOf(b);
  return la !== null && lb !== null && sameId(la, lb);
};
const live = (o: ModelObject) => (o.data as { status?: unknown }).status !== 'demo';

// The catalog's numbers (check text of NE2-020 to NE2-022).
export const WORKING_DEPTH_IN = 36; // NE2-020: 36 in. for systems up to 150 V to ground
export const WORKING_WIDTH_IN = 30; // NE2-021: 30 in. or the width of the equipment, whichever is greater
export const WORKING_HEIGHT_IN = 78; // NE2-022: 6 ft 6 in.
export const HEIGHT_EXCEPTION_AMPS = 200; // NE2-022 note: existing panels of 200 A or less
const WALL_REACH_IN = 1; // a panel's point may sit up to 1 in. past a wall face and still be on it
const ROOM_PROBE_IN = 6; // how far in front of the face the panel's room is looked for

/** The panel's place on the plan: its face (a point on the host wall's face), the wall's direction and the front. */
export type PanelFrame = {
  wall: Wall;
  face: Point;
  axis: Point;
  front: Point;
  room: Room | null;
};

const roomsOn = (model: ModelDocument, self: ModelObject): Room[] =>
  model.objects.filter((o): o is Room => o.type === 'room' && live(o) && sameLevel(o, self));
const roomAt = (model: ModelDocument, self: ModelObject, p: Point): Room | null =>
  roomsOn(model, self).find((r) => pointInRing(p, r.data.geometry.boundary)) ?? null;

const frames = new WeakMap<ModelDocument, Map<string, PanelFrame | null>>();

/** The panel's frame, or null when it is not placed on a wall. */
export function panelFrame(model: ModelDocument, panel: Panel): PanelFrame | null {
  let byId = frames.get(model);
  if (byId === undefined) {
    byId = new Map();
    frames.set(model, byId);
  }
  const key = lower(panel.id);
  if (byId.has(key)) return byId.get(key) ?? null;
  const frame = computeFrame(model, panel);
  byId.set(key, frame);
  return frame;
}

function computeFrame(model: ModelDocument, panel: Panel): PanelFrame | null {
  const p = panel.data.geometry.point;
  for (const w of model.objects) {
    if (w.type !== 'wall' || !live(w) || !sameLevel(w, panel)) continue;
    const { start, end } = w.data.geometry;
    const len = Math.hypot(end.x - start.x, end.y - start.y);
    if (len <= tol) continue;
    const axis = { x: (end.x - start.x) / len, y: (end.y - start.y) / len };
    const n = { x: -axis.y, y: axis.x };
    const { left, right } = wallFaceLines(w.data);
    const leftBy = dot(sub(left.start, start), n);
    const rightBy = dot(sub(right.start, start), n);
    const mid = (leftBy + rightBy) / 2;
    const half = (leftBy - rightBy) / 2;
    const along = dot(sub(p, start), axis);
    const across = dot(sub(p, start), n);
    if (along < -tol || along > len + tol || Math.abs(across - mid) > half + WALL_REACH_IN + tol) continue;
    const on = add(start, axis, along);
    const faceOf = (side: 1 | -1) => add(on, n, side === 1 ? leftBy : rightBy);
    const frontOf = (side: 1 | -1) => ({ x: n.x * side, y: n.y * side });
    const roomOf = (side: 1 | -1) => roomAt(model, panel, add(faceOf(side), frontOf(side), ROOM_PROBE_IN));
    let side: 1 | -1;
    if (across - mid > 0.01) side = 1;
    else if (across - mid < -0.01) side = -1;
    else side = roomOf(1) !== null || roomOf(-1) === null ? 1 : -1;
    return { wall: w, face: faceOf(side), axis, front: frontOf(side), room: roomOf(side) };
  }
  return null;
}

// ---------------------------------------------------------------------------------------------------------------
// Outlines in the panel's frame: u along the face, w out from it.

type Local = { u: number; w: number };
const toLocal = (f: PanelFrame, p: Point): Local => {
  const d = sub(p, f.face);
  return { u: dot(d, f.axis), w: dot(d, f.front) };
};

// Clips an outline (in the frame) to the box u0 <= u <= u1, 0 <= w <= depth; null when no area of it lies inside.
function clipToBox(points: readonly Local[], depth: number, u0 = -Infinity, u1 = Infinity): Local[] | null {
  let poly = [...points];
  const planes: [(p: Local) => number][] = [[(p) => p.w], [(p) => depth - p.w], [(p) => p.u - u0], [(p) => u1 - p.u]];
  for (const [f] of planes) {
    const out: Local[] = [];
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i] as Local;
      const b = poly[(i + 1) % poly.length] as Local;
      const fa = f(a);
      const fb = f(b);
      if (fa >= 0) out.push(a);
      if (fa >= 0 !== fb >= 0 && Number.isFinite(fa) && Number.isFinite(fb)) {
        const t = fa / (fa - fb);
        out.push({ u: a.u + (b.u - a.u) * t, w: a.w + (b.w - a.w) * t });
      }
    }
    poly = out;
    if (poly.length < 3) return null;
  }
  let area = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i] as Local;
    const b = poly[(i + 1) % poly.length] as Local;
    area += a.u * b.w - b.u * a.w;
  }
  return Math.abs(area) / 2 > 0.01 ? poly : null;
}

// ---------------------------------------------------------------------------------------------------------------
// What stands on the floor.

export type ObstacleKind = 'wall' | 'storage' | 'equipment' | 'door';
export type Obstacle = { id: string; kind: ObstacleKind; outline: readonly Point[] };

const STORAGE_FIXTURES: ReadonlySet<string> = new Set(['washer', 'dryer']);
const CEILING_HVAC: ReadonlySet<string> = new Set(['supply', 'return', 'exhaust_fan']);

/**
 * A wall's body on the floor, as convex pieces, less the width of each door it hosts (and of each window, when
 * `windowsOpen`), so a doorway is open floor.
 */
export function wallPieces(wall: Wall, objects: readonly ModelObject[], windowsOpen = false): Point[][] {
  const { start, end } = wall.data.geometry;
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (length <= tol) return [];
  const dir = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
  const gaps: [number, number][] = [];
  for (const o of objects) {
    if (o.type !== 'opening' || !live(o)) continue;
    const kind = o.data.attributes.kind;
    if (kind !== 'door' && !(windowsOpen && kind === 'window')) continue;
    if (o.data.geometry.hostWallId === null || !sameId(o.data.geometry.hostWallId, wall.id)) continue;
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
  return stretches.map(([a, b]) => [add(left.start, dir, a), add(left.start, dir, b), add(right.start, dir, b), add(right.start, dir, a)]);
}

/** The floor obstacles on the panel's level: walls (but its host), storage, equipment and door swings. */
export function floorObstacles(model: ModelDocument, panel: Panel, frame: PanelFrame): Obstacle[] {
  const out: Obstacle[] = [];
  const objects = model.objects;
  for (const o of objects) {
    if (!live(o) || !sameLevel(o, panel)) continue;
    if (o.type === 'wall') {
      if (sameId(o.id, frame.wall.id)) continue;
      for (const p of wallPieces(o, objects)) out.push({ id: o.id, kind: 'wall', outline: p });
    } else if (o.type === 'countertop_piece') {
      out.push({ id: o.id, kind: 'storage', outline: o.data.geometry.outline });
    } else if (o.type === 'fixture') {
      const k = o.data.attributes.kind;
      if (k === 'hood' || isWallFixtureKind(k)) continue;
      out.push({ id: o.id, kind: STORAGE_FIXTURES.has(k) ? 'storage' : 'equipment', outline: fixtureOutline(o.data) });
    } else if (o.type === 'hvac') {
      if (CEILING_HVAC.has(o.data.attributes.kind)) continue;
      out.push({ id: o.id, kind: 'equipment', outline: fixtureOutline(o.data) });
    } else if (o.type === 'tile_shower') {
      out.push({ id: o.id, kind: 'equipment', outline: o.data.geometry.footprint });
    } else if (o.type === 'opening' && o.data.attributes.kind === 'door') {
      const host = o.data.geometry.hostWallId;
      const wall = host === null ? null : (objects.find((w): w is Wall => w.type === 'wall' && sameId(w.id, host)) ?? null);
      const s = doorSymbol(o, wall);
      if (s === null) continue;
      // The swing's square: the arc runs 90 degrees from the leaf when open (swingNormal) to the wall (the latch
      // side), so its other end gives the direction along the wall.
      const normalAng = (((Math.atan2(s.swingNormal.y, s.swingNormal.x) * 180) / Math.PI) % 360 + 360) % 360;
      const diff = Math.abs((((normalAng - s.startAngle) % 360) + 360) % 360);
      const latchAng = ((diff < 1 || diff > 359 ? s.endAngle : s.startAngle) * Math.PI) / 180;
      const latch = { x: Math.cos(latchAng), y: Math.sin(latchAng) };
      const a = s.hinge;
      const b = add(a, latch, s.radius);
      const c = add(b, s.swingNormal, s.radius);
      out.push({ id: o.id, kind: 'door', outline: [a, b, c, s.leafEnd] });
    }
  }
  if (levelOf(panel) !== null) {
    for (const c of cabinetFootprints(objects.filter(live), levelOf(panel) as string))
      out.push({ id: c.id, kind: 'storage', outline: c.outline });
  }
  return out;
}

const numberCode = (o: ModelObject, key: string): number | null => {
  const v = (o.data as { code?: Record<string, unknown> }).code?.[key];
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
};
export const panelWidth = (p: Panel) => numberCode(p, 'panel_width');
export const panelDepth = (p: Panel) => numberCode(p, 'panel_depth');

/** The working space's width and the panel's span along the face (Panel width not set reads as 30 in.). */
export function workingWidth(p: Panel): { width: number; span: number } {
  const span = panelWidth(p) ?? WORKING_WIDTH_IN;
  return { width: Math.max(WORKING_WIDTH_IN, span), span };
}

/**
 * Whether the working space has a clear place, counting only the obstacles `count` keeps: some window of the working
 * width, 36 in. deep, spanning the panel, that no such obstacle stands in.
 */
export function workingSpaceClear(
  p: Panel,
  frame: PanelFrame,
  obstacles: readonly Obstacle[],
  count: (o: Obstacle) => boolean,
): boolean {
  const { width, span } = workingWidth(p);
  const hs = span / 2;
  // The window's left end along the face: from hs - width (flush right) to -hs (flush left).
  const lo = hs - width;
  const hi = -hs;
  const barred: { a: number; b: number }[] = [];
  for (const o of obstacles) {
    if (!count(o)) continue;
    const part = clipToBox(
      o.outline.map((q) => toLocal(frame, q)),
      WORKING_DEPTH_IN,
    );
    if (part === null) continue;
    const us = part.map((q) => q.u);
    const a = Math.min(...us) - width + tol;
    const b = Math.max(...us) - tol;
    if (b > lo && a < hi) barred.push({ a, b });
  }
  barred.sort((x, y) => x.a - y.a);
  let at = lo;
  for (const r of barred) {
    if (r.a >= at) break;
    if (r.b > at) at = r.b;
  }
  return at <= hi + tol;
}

// ---------------------------------------------------------------------------------------------------------------
// Heights over the working space and the dedicated space.

const liveWalls = (model: ModelDocument) => model.objects.filter((o): o is Wall => o.type === 'wall' && live(o));

/** The room's ceiling, or null when no height is known (no wall heights stored and no wall drawn along it). */
export function roomCeilingSurface(model: ModelDocument, room: Room): CeilingSurface | null {
  const walls = liveWalls(model);
  const surface = ceilingSurface(room, walls);
  const points = room.data.attributes.ceiling?.heightsBy === 'point' ? room.data.attributes.ceiling.pointHeights : [];
  if (roomPlateHeight(room, walls) === null && !(surface.kind === 'sloped' && points.length > 0)) return null;
  return surface;
}

/** The centered working-space window as a plan outline. */
export function workingWindow(p: Panel, frame: PanelFrame): Point[] {
  const { width } = workingWidth(p);
  return frontBox(frame, width, WORKING_DEPTH_IN);
}

/** A box in front of the face, centered on the panel: `width` along the face, `depth` out from it. */
export function frontBox(frame: PanelFrame, width: number, depth: number): Point[] {
  const at = (u: number, w: number) => add(add(frame.face, frame.axis, u), frame.front, w);
  return [at(-width / 2, 0), at(width / 2, 0), at(width / 2, depth), at(-width / 2, depth)];
}

const overlapsBox = (frame: PanelFrame, box: readonly Point[], outline: readonly Point[]): boolean => {
  const local = box.map((q) => toLocal(frame, q));
  const us = local.map((q) => q.u);
  const ws = local.map((q) => q.w);
  return (
    clipToBox(
      outline.map((q) => toLocal(frame, q)),
      Math.max(...ws),
      Math.min(...us),
      Math.max(...us),
    ) !== null
  );
};

// The plan outline of a beam box (its corners' convex hull).
function hull(points: readonly Point[]): Point[] {
  const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const turn = (o: Point, a: Point, b: Point) => cross(sub(a, o), sub(b, o));
  const lowerH: Point[] = [];
  for (const p of pts) {
    while (lowerH.length >= 2 && turn(lowerH[lowerH.length - 2]!, lowerH[lowerH.length - 1]!, p) <= 0) lowerH.pop();
    lowerH.push(p);
  }
  const upperH: Point[] = [];
  for (const p of [...pts].reverse()) {
    while (upperH.length >= 2 && turn(upperH[upperH.length - 2]!, upperH[upperH.length - 1]!, p) <= 0) upperH.pop();
    upperH.push(p);
  }
  return [...lowerH.slice(0, -1), ...upperH.slice(0, -1)];
}

/**
 * The lowest height over a box in front of the panel, in its room: the ceiling, and every soffit and beam over it.
 * null when the room's ceiling height is not known.
 */
export function lowestOver(model: ModelDocument, room: Room, frame: PanelFrame, box: readonly Point[]): number | null {
  const s = roomCeilingSurface(model, room);
  if (s === null) return null;
  let low = Math.min(...box.map((q) => ceilingHeightAt(s, q)));
  for (const o of model.objects) {
    if (!live(o)) continue;
    if (o.type === 'soffit' && sameLevel(o, room)) {
      if (overlapsBox(frame, box, o.data.geometry.boundary)) low = Math.min(low, s.low - o.data.attributes.dropHeight);
    } else if (o.type === 'beam' && sameId(o.data.geometry.roomId, room.id)) {
      for (const b of beamBoxes(o.data, room, liveWalls(model))) {
        const bottom = Math.min(...b.map((v) => v[2]));
        if (overlapsBox(frame, box, hull(b.map((v) => ({ x: v[0], y: v[1] }))))) low = Math.min(low, bottom);
      }
    }
  }
  return low;
}

/** NE2-028: the objects whose plan outline overlaps the dedicated space (registers, plumbing fixtures, soffits). */
export function dedicatedSpaceIntruders(model: ModelDocument, panel: Panel, frame: PanelFrame, box: readonly Point[]): string[] {
  const out: string[] = [];
  for (const o of model.objects) {
    if (!live(o) || !sameLevel(o, panel)) continue;
    let outline: readonly Point[] | null = null;
    if (o.type === 'fixture') outline = fixtureOutline(o.data);
    else if (o.type === 'hvac') outline = fixtureOutline(o.data);
    else if (o.type === 'tile_shower') outline = o.data.geometry.footprint;
    else if (o.type === 'soffit') outline = o.data.geometry.boundary;
    if (outline !== null && overlapsBox(frame, box, outline)) out.push(o.id);
  }
  return out;
}
