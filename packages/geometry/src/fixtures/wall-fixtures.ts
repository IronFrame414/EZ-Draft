// EZD-2044 (Q-0921, Q-0923; AC-EZD-2044-1, -2, -5; vault/build/assumptions/EZD-2044.md): the shower head and the
// shower handle hang on a wall. Each sits on one face of its host wall with its back against the face, so its back
// edge is the face and its front looks into the room; `axis` runs along the wall. It is placed only on a wall (the
// nearest one within the capture distance, on the side clicked), slides only along its wall when moved alone, and
// follows its wall when the wall is moved, stretched or turned: it keeps its distance from the wall end that did not
// move (from the start when both moved, so a moved wall carries it by the same delta), stays on the same face, and is
// kept between the wall's ends. When its wall is deleted it stays where it stands, flagged (hostWallId null), as an
// opening and blocking are (edit-changes deleteChanges). Pure; never mutates its input.
import type { ModelObject, Point } from '../schema';
import type { FixtureData } from '../schema/fixture';
import { isWallFixtureKind } from '../schema/fixture';
import { COMPARISON_TOLERANCE_IN, pointsEqual } from '../tolerance';
import { wallFaceOffsets, wallLength, type WallLine, type WallObject } from '../walls/wall';
import type { FixtureObject } from './fixtures';

const tol = COMPARISON_TOLERANCE_IN;
const lower = (id: string) => id.toLowerCase();

export type WallSide = 'left' | 'right';

export const isWallFixture = (o: ModelObject): o is FixtureObject =>
  o.type === 'fixture' && isWallFixtureKind(o.data.attributes.kind);

// True when a wall fixture's wall is gone (shown "Not on a wall").
export const isWallFixtureFlagged = (f: FixtureObject): boolean =>
  isWallFixtureKind(f.data.attributes.kind) && f.data.geometry.hostWallId === null;

function frame(line: WallLine): { d: Point; n: Point; L: number } | null {
  const L = wallLength(line);
  if (L <= tol) return null;
  const d = { x: (line.end.x - line.start.x) / L, y: (line.end.y - line.start.y) / L };
  return { d, n: { x: -d.y, y: d.x }, L };
}

// Left or right of the wall walking start to end; a point on the line counts as left.
function sideOf(line: WallLine, p: Point): WallSide {
  const { start, end } = line;
  const turn = (end.x - start.x) * (p.y - start.y) - (end.y - start.y) * (p.x - start.x);
  return turn < 0 ? 'right' : 'left';
}

// The fixture's geometry with its centre `along` inches from the wall's start on `side`, kept between the wall's
// ends (centred when the wall is shorter than the fixture). Null when the wall has no length.
function seat(
  wall: WallObject,
  side: WallSide,
  along: number,
  width: number,
  depth: number,
): { center: Point; axis: Point } | null {
  const line = wall.data.geometry;
  const f = frame(line);
  if (f === null) return null;
  const hw = width / 2;
  const s = f.L < width ? f.L / 2 : Math.min(f.L - hw, Math.max(hw, along));
  const { oL, oR } = wallFaceOffsets(wall);
  const off = side === 'left' ? oL + depth / 2 : oR - depth / 2;
  const center = {
    x: line.start.x + f.d.x * s + f.n.x * off,
    y: line.start.y + f.d.y * s + f.n.y * off,
  };
  // The back (the left of the axis) faces the wall.
  const axis = side === 'left' ? { x: -f.d.x, y: -f.d.y } : { x: f.d.x, y: f.d.y };
  return { center, axis: { x: axis.x === 0 ? 0 : axis.x, y: axis.y === 0 ? 0 : axis.y } };
}

const alongOf = (line: WallLine, d: Point, p: Point) =>
  (p.x - line.start.x) * d.x + (p.y - line.start.y) * d.y;

function pointSegmentDistance(p: Point, line: WallLine): number {
  const f = frame(line);
  if (f === null) return Math.hypot(p.x - line.start.x, p.y - line.start.y);
  const s = Math.min(f.L, Math.max(0, alongOf(line, f.d, p)));
  return Math.hypot(p.x - (line.start.x + f.d.x * s), p.y - (line.start.y + f.d.y * s));
}

// A new wall fixture's data on the nearest wall of `level` within `captureIn` of `at` (ties to the lower id), centred
// on the wall under the click on the side clicked. Null when no wall is near: it is never dropped in open floor.
export function placeWallFixture(input: {
  data: FixtureData;
  at: Point;
  objects: readonly ModelObject[];
  captureIn: number;
}): FixtureData | null {
  const { at, data, captureIn } = input;
  if (!isWallFixtureKind(data.attributes.kind)) return null;
  if (!Number.isFinite(at.x) || !Number.isFinite(at.y) || !(captureIn >= 0)) return null;
  const near = input.objects
    .filter(
      (o): o is WallObject =>
        o.type === 'wall' &&
        lower(o.data.level) === lower(data.level) &&
        wallLength(o.data.geometry) > tol,
    )
    .map((w) => ({ w, dist: pointSegmentDistance(at, w.data.geometry) }))
    .filter((x) => x.dist <= captureIn)
    .sort((a, b) => a.dist - b.dist || (lower(a.w.id) < lower(b.w.id) ? -1 : 1));
  const first = near[0];
  if (first === undefined) return null;
  const w = first.w;
  const line = w.data.geometry;
  const f = frame(line)!;
  const { width, depth } = data.attributes;
  const g = seat(w, sideOf(line, at), alongOf(line, f.d, at), width, depth)!;
  return { ...data, geometry: { center: g.center, axis: g.axis, hostWallId: w.id } };
}

// The wall fixture moved alone toward `target`: it slides along its host to the point under the target, on the same
// face. Null when the host has no length.
export function slideWallFixture(f: FixtureObject, host: WallObject, target: Point): FixtureObject | null {
  const line = host.data.geometry;
  const fr = frame(line);
  if (fr === null) return null;
  const side = sideOf(line, f.data.geometry.center);
  const g = seat(host, side, alongOf(line, fr.d, target), f.data.attributes.width, f.data.attributes.depth);
  if (g === null) return null;
  return { ...f, data: { ...f.data, geometry: { ...f.data.geometry, center: g.center, axis: g.axis } } };
}

const sameWall = (a: WallObject, b: WallObject) =>
  pointsEqual(a.data.geometry.start, b.data.geometry.start) &&
  pointsEqual(a.data.geometry.end, b.data.geometry.end) &&
  a.data.attributes.thickness === b.data.attributes.thickness &&
  a.data.attributes.thicknessSide === b.data.attributes.thicknessSide;

// After a wall edit: the wall fixtures whose host changed, carried with it, and those whose host was in
// `previousWalls` but is not in `walls` (deleted), flagged where they stand. Fixtures whose host did not change, and
// fixtures already flagged, are not returned. In `fixtures` order.
export function wallFixtureHostUpdates(input: {
  walls: readonly WallObject[];
  previousWalls: readonly WallObject[];
  fixtures: readonly FixtureObject[];
}): FixtureObject[] {
  const now = new Map(input.walls.map((w) => [lower(w.id), w]));
  const was = new Map(input.previousWalls.map((w) => [lower(w.id), w]));
  const out: FixtureObject[] = [];
  for (const f of input.fixtures) {
    if (!isWallFixtureKind(f.data.attributes.kind)) continue;
    const hostId = f.data.geometry.hostWallId;
    if (hostId === null || hostId === undefined) continue;
    const before = was.get(lower(hostId));
    if (before === undefined) continue;
    const after = now.get(lower(hostId));
    if (after === undefined) {
      out.push({ ...f, data: { ...f.data, geometry: { ...f.data.geometry, hostWallId: null } } });
      continue;
    }
    if (sameWall(before, after)) continue;
    const prev = before.data.geometry;
    const pf = frame(prev);
    const nf = frame(after.data.geometry);
    if (pf === null || nf === null) continue;
    const c = f.data.geometry.center;
    const fromStart = alongOf(prev, pf.d, c);
    const startStays = pointsEqual(prev.start, after.data.geometry.start);
    const endStays = pointsEqual(prev.end, after.data.geometry.end);
    const along = !startStays && endStays ? nf.L - (pf.L - fromStart) : fromStart;
    const g = seat(after, sideOf(prev, c), along, f.data.attributes.width, f.data.attributes.depth);
    if (g === null) continue;
    if (pointsEqual(g.center, c) && pointsEqual(g.axis, f.data.geometry.axis)) continue;
    out.push({ ...f, data: { ...f.data, geometry: { ...f.data.geometry, center: g.center, axis: g.axis } } });
  }
  return out;
}
