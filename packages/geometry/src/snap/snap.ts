// EZD-206 Build step 5 (vault/plans/EZD-206.md section 1 Decided "Order of work in snap" to "Bad input, snap";
// Q-0570; Q-0569 (a); Q-0584 (a); Q-0585 (a); 09j Snapping): the snap rules. Model inches, +x east, +y north.
import type { Point } from '../schema';
import { pointsEqual } from '../tolerance';
import { wallFaceLines, type WallLine } from '../walls/wall';
import type { ReferenceSnapIndex } from './reference-snap';
import type { WallSnapIndex } from './wall-snap-index';

export const SNAP_KINDS = ['endpoint', 'midpoint', 'face', 'angle', 'increment'] as const;
export type SnapKind = (typeof SNAP_KINDS)[number];

// Midpoint and face capture (and the other tools' screen capture) stay at 10 screen pixels.
export const SNAP_CAPTURE_PX = 10;
// EZD-3025 (2.5D build spec "Snapping"): wall endpoints within 6" of model distance whatever the zoom, angles within
// 8 degrees of the four square directions (0, 90, 180, 270) from the reference direction, and a 1" grid.
export const SNAP_ENDPOINT_CAPTURE_IN = 6;
export const SNAP_CAPTURE_DEG = 8;
export const DEFAULT_SNAP_INCREMENT_IN = 1;

export type SnapSettings = {
  endpoints: boolean;
  midpoints: boolean;
  faces: boolean;
  angles: boolean;
  increment: boolean;
  incrementIn: number;
};

export const DEFAULT_SNAP_SETTINGS: Readonly<SnapSettings> = Object.freeze({
  endpoints: true,
  midpoints: true,
  faces: true,
  angles: true,
  increment: true,
  incrementIn: DEFAULT_SNAP_INCREMENT_IN,
});

export type SnapRequest = {
  cursor: Point;
  pixelsPerInch: number;
  anchor: Point | null;
  referenceDirection: Point | null;
  excludeIds?: readonly string[];
  settings?: SnapSettings;
  // EZD-902 (S11 "Snap to reference"): the shown architect reference. Its endpoints and line crossings rank with the
  // wall endpoints, its line middles with the wall middles and the nearest point on its lines with the wall faces;
  // the nearer of the two wins each rank. A reference snap has no wall.
  reference?: ReferenceSnapIndex | null;
};

export type SnapResult = { point: Point; kind: SnapKind | null; wallId: string | null };

type Candidate = { point: Point; dist: number; wallId: string | null };

const finitePoint = (p: Point | null | undefined): p is Point =>
  !!p && Number.isFinite(p.x) && Number.isFinite(p.y);

const roundHalfUp = (v: number, inc: number): number => Math.floor(v / inc + 0.5) * inc;

function nearestOnSegment(seg: WallLine, c: Point): Point {
  const dx = seg.end.x - seg.start.x;
  const dy = seg.end.y - seg.start.y;
  const len2 = dx * dx + dy * dy;
  const t =
    len2 === 0
      ? 0
      : Math.max(0, Math.min(1, ((c.x - seg.start.x) * dx + (c.y - seg.start.y) * dy) / len2));
  return { x: seg.start.x + t * dx, y: seg.start.y + t * dy };
}

function better(best: Candidate | null, point: Point, wallId: string, cursor: Point): Candidate {
  const dist = Math.hypot(point.x - cursor.x, point.y - cursor.y);
  return !best || dist < best.dist ? { point, dist, wallId } : best;
}

// Exact (cos, sin) of the snapped turn angle m (degrees).
function exactCs(m: number): [number, number] {
  switch (m) {
    case 0:
      return [1, 0];
    case 90:
      return [0, 1];
    case -90:
      return [0, -1];
    default:
      return [-1, 0];
  }
}

export function snap(index: WallSnapIndex, request: SnapRequest): SnapResult {
  const { cursor, pixelsPerInch } = request;
  if (!Number.isFinite(pixelsPerInch) || pixelsPerInch <= 0 || !finitePoint(cursor)) {
    return { point: { x: cursor.x, y: cursor.y }, kind: null, wallId: null };
  }
  const plain: SnapResult = { point: { x: cursor.x, y: cursor.y }, kind: null, wallId: null };
  const settings = request.settings ?? DEFAULT_SNAP_SETTINGS;
  const anchor = finitePoint(request.anchor) ? request.anchor : null;
  const exclude = new Set(request.excludeIds ?? []);

  // The search reaches the larger of the endpoint distance and the screen capture; each kind is checked below.
  const r = Math.max(SNAP_ENDPOINT_CAPTURE_IN, SNAP_CAPTURE_PX / pixelsPerInch);
  const ids = index.spatial.query({
    minX: cursor.x - r,
    minY: cursor.y - r,
    maxX: cursor.x + r,
    maxY: cursor.y + r,
  });
  let endpoint: Candidate | null = null;
  let midpoint: Candidate | null = null;
  let face: Candidate | null = null;
  for (const id of ids) {
    if (exclude.has(id)) continue;
    const wall = index.getWall(id);
    if (!wall) continue;
    const { start, end } = wall.data.geometry;
    if (settings.endpoints) {
      endpoint = better(endpoint, { x: start.x, y: start.y }, id, cursor);
      endpoint = better(endpoint, { x: end.x, y: end.y }, id, cursor);
    }
    if (settings.midpoints) {
      midpoint = better(
        midpoint,
        { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 },
        id,
        cursor,
      );
    }
    if (settings.faces) {
      const faces = wallFaceLines(wall.data);
      face = better(face, nearestOnSegment(faces.left, cursor), id, cursor);
      face = better(face, nearestOnSegment(faces.right, cursor), id, cursor);
    }
  }
  if (request.reference) {
    const ref = request.reference.candidates(cursor, r, {
      endpoints: settings.endpoints,
      midpoints: settings.midpoints,
      faces: settings.faces,
    });
    // A wall at the same distance keeps the snap (the model is drawn over the reference).
    const join = (best: Candidate | null, k: { point: Point; dist: number } | null) =>
      k !== null && (best === null || k.dist < best.dist) ? { ...k, wallId: null } : best;
    endpoint = join(endpoint, ref.endpoint);
    midpoint = join(midpoint, ref.midpoint);
    face = join(face, ref.nearest);
  }
  const ranked: Array<[Candidate | null, SnapKind]> = [
    [endpoint, 'endpoint'],
    [midpoint, 'midpoint'],
    [face, 'face'],
  ];
  for (const [cand, kind] of ranked) {
    const inReach =
      kind === 'endpoint'
        ? cand !== null && cand.dist <= SNAP_ENDPOINT_CAPTURE_IN
        : cand !== null && cand.dist * pixelsPerInch <= SNAP_CAPTURE_PX;
    if (cand && inReach) {
      return { point: { x: cand.point.x, y: cand.point.y }, kind, wallId: cand.wallId };
    }
  }

  const inc = settings.incrementIn;
  const incOn = settings.increment && Number.isFinite(inc) && inc > 0;

  if (!anchor) {
    if (!incOn) return plain;
    return {
      point: { x: roundHalfUp(cursor.x, inc), y: roundHalfUp(cursor.y, inc) },
      kind: 'increment',
      wallId: null,
    };
  }

  if (pointsEqual(cursor, anchor)) return plain;
  const vx = cursor.x - anchor.x;
  const vy = cursor.y - anchor.y;
  const L = Math.hypot(vx, vy);

  const rd = request.referenceDirection;
  const hasRef = finitePoint(rd) && (rd.x !== 0 || rd.y !== 0);
  const rl = hasRef ? Math.hypot(rd.x, rd.y) : 1;
  const ref = hasRef ? { x: rd.x / rl, y: rd.y / rl } : { x: 1, y: 0 };

  let ux = vx / L;
  let uy = vy / L;
  let len = L;
  let kind: SnapKind | null = null;

  if (settings.angles) {
    let delta = ((Math.atan2(vy, vx) - Math.atan2(ref.y, ref.x)) * 180) / Math.PI;
    while (delta > 180) delta -= 360;
    while (delta <= -180) delta += 360;
    const m = Math.round(delta / 90) * 90;
    if (Math.abs(delta - m) <= SNAP_CAPTURE_DEG && !(Math.abs(m) === 180 && hasRef)) {
      const [c, s] = exactCs(m);
      ux = c * ref.x - s * ref.y;
      uy = s * ref.x + c * ref.y;
      len = L * Math.cos(((delta - m) * Math.PI) / 180);
      kind = 'angle';
    }
  }
  if (incOn) {
    len = roundHalfUp(len, inc);
    kind = kind ?? 'increment';
  }
  if (!kind) return plain;
  return { point: { x: anchor.x + ux * len, y: anchor.y + uy * len }, kind, wallId: null };
}
