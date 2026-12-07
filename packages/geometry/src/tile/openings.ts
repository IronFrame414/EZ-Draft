// EZD-1614 (AC-EZD-1614-1 "wall tile is cut around openings in the elevation"; AC-EZD-1614-2; vault/build/assumptions/
// EZD-1614.md): the openings of a tiled wall face cut out of its tile pieces, and the lines a cut piece is drawn with.
// A module of its own, imported only by the cabinet elevation, the 3D scene and the tile sheet (all lazy), so the
// editor's first download, which holds tile/layout.ts and tile/hosts.ts for the plan, does not carry it (11 Budgets).
import type { ModelObject, Point } from '../schema';
import type { TileLayoutObject } from './hosts';
import { clipToConvex, type TilePiece, type TilePieces } from './layout';

// A piece whose area is within this of a whole tile is whole (square inches; as tile/layout.ts).
const AREA_TOLERANCE = 1e-6;

const lower = (s: string) => s.toLowerCase();

// The signed area of a ring (counter-clockwise positive). Its own copy, so tile/layout.ts, which the editor's first
// download holds, exports nothing more for this module (11 Budgets).
const ringArea = (ring: readonly Point[]): number => {
  let a = 0;
  for (let i = 0; i < ring.length; i++) {
    const p = ring[i]!;
    const q = ring[(i + 1) % ring.length]!;
    a += p.x * q.y - q.x * p.y;
  }
  return a / 2;
};

// EZD-1614 (AC-EZD-1614-1 "wall tile is cut around openings in the elevation"; vault/build/assumptions/EZD-1614.md
// Settled "What is left after EZD-733"): an opening on the tile's face, a box in the same frame as the pieces.
export type TileOpening = { x0: number; y0: number; x1: number; y1: number };

const openingRing = (o: TileOpening): Point[] => [
  { x: o.x0, y: o.y0 },
  { x: o.x1, y: o.y0 },
  { x: o.x1, y: o.y1 },
  { x: o.x0, y: o.y1 },
];

// The pieces with the openings cut out of them. Every piece must be convex (the pieces of a wall face are: a box
// clipped by a tile). A piece an opening covers is left out; a piece an opening reaches into is cut, and the part the
// opening takes is one of its holes (never split, so no false joint is drawn through the tile).
export function cutTileOpenings(r: TilePieces, openings: readonly TileOpening[]): TilePieces {
  const boxes = openings.filter((o) => o.x1 > o.x0 && o.y1 > o.y0).map(openingRing);
  if (r.tooMany || boxes.length === 0) return r;
  const pieces: TilePiece[] = [];
  for (const p of r.pieces) {
    const whole = Math.abs(ringArea(p.points));
    const holes: Point[][] = [];
    let taken = 0;
    for (const box of boxes) {
      const overlap = clipToConvex(p.points, box);
      if (overlap.length < 3) continue;
      const a = Math.abs(ringArea(overlap));
      if (a <= AREA_TOLERANCE) continue;
      holes.push(overlap);
      taken += a;
    }
    if (holes.length === 0) pieces.push(p);
    else if (taken < whole - AREA_TOLERANCE) pieces.push({ points: p.points, cut: true, holes });
  }
  return { pieces, tooMany: false };
}

export type TileSegment = readonly [Point, Point];

const EDGE_TOLERANCE = 1e-9;

// The part of segment a-b strictly inside the box (not on its edge), as [t0, t1] along it; null when none.
function insideSpan(a: Point, b: Point, o: TileOpening): [number, number] | null {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (const [p, d, lo, hi] of [
    [a.x, dx, o.x0, o.x1],
    [a.y, dy, o.y0, o.y1],
  ] as const) {
    if (Math.abs(d) <= EDGE_TOLERANCE) {
      // Along the box's side or outside it: nothing strictly inside.
      if (p <= lo + EDGE_TOLERANCE || p >= hi - EDGE_TOLERANCE) return null;
      continue;
    }
    const ta = (lo - p) / d;
    const tb = (hi - p) / d;
    t0 = Math.max(t0, Math.min(ta, tb));
    t1 = Math.min(t1, Math.max(ta, tb));
  }
  return t1 - t0 > EDGE_TOLERANCE ? [t0, t1] : null;
}

const at = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

// The lines a piece is drawn with: its outline (joints and cut edges) less what lies inside an opening, and the edges
// of its holes (the cuts along an opening) that are not on its outline already. `openings` are the boxes its holes
// were cut with (cutTileOpenings), in the same frame.
export function tilePieceEdges(p: TilePiece, openings: readonly TileOpening[] = []): TileSegment[] {
  const holes = p.holes ?? [];
  const out: TileSegment[] = [];
  const n = p.points.length;
  for (let i = 0; i < n; i++) {
    let parts: TileSegment[] = [[p.points[i]!, p.points[(i + 1) % n]!]];
    if (holes.length > 0)
      for (const o of openings) {
        const next: TileSegment[] = [];
        for (const [a, b] of parts) {
          const span = insideSpan(a, b, o);
          if (span === null) {
            next.push([a, b]);
            continue;
          }
          if (span[0] > EDGE_TOLERANCE) next.push([a, at(a, b, span[0])]);
          if (span[1] < 1 - EDGE_TOLERANCE) next.push([at(a, b, span[1]), b]);
        }
        parts = next;
      }
    out.push(...parts);
  }
  const onOutline = (m: Point) =>
    p.points.some((a, i) => {
      const b = p.points[(i + 1) % n]!;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      if (len === 0) return false;
      const side = (b.x - a.x) * (m.y - a.y) - (b.y - a.y) * (m.x - a.x);
      const t = ((m.x - a.x) * (b.x - a.x) + (m.y - a.y) * (b.y - a.y)) / (len * len);
      return Math.abs(side) / len <= 1e-6 && t >= 0 && t <= 1;
    });
  for (const h of holes)
    for (let i = 0; i < h.length; i++) {
      const a = h[i]!;
      const b = h[(i + 1) % h.length]!;
      if (Math.hypot(b.x - a.x, b.y - a.y) <= EDGE_TOLERANCE) continue;
      if (!onOutline(at(a, b, 0.5))) out.push([a, b]);
    }
  return out;
}

// EZD-1614: the openings of the layout's wall (every kind not being demolished), each a box in the wall frame clipped to
// the wall's line and the tile's set height; none for a floor layout or a wall that is gone.
export function wallTileOpenings(
  t: TileLayoutObject,
  objects: readonly ModelObject[],
): TileOpening[] {
  const host = t.data.geometry.host;
  if (host.kind !== 'wall') return [];
  const wallKey = lower(host.wallId);
  const wall = objects.find((o) => lower(o.id) === wallKey);
  if (wall === undefined || wall.type !== 'wall') return [];
  const { start, end } = wall.data.geometry;
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (!(length > 0)) return [];
  const d = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
  const key = lower(wall.id);
  const out: TileOpening[] = [];
  for (const o of objects) {
    if (o.type !== 'opening' || o.data.status === 'demo') continue;
    const hostId = o.data.geometry.hostWallId;
    if (hostId === null || lower(hostId) !== key) continue;
    const c = o.data.geometry.center;
    const along = (c.x - start.x) * d.x + (c.y - start.y) * d.y;
    const a = o.data.attributes;
    const box = {
      x0: Math.max(0, along - a.width / 2),
      x1: Math.min(length, along + a.width / 2),
      y0: Math.max(0, a.sillHeight),
      y1: Math.min(host.height, a.sillHeight + a.height),
    };
    if (box.x1 > box.x0 && box.y1 > box.y0) out.push(box);
  }
  return out;
}

// The area of a piece less its holes.
export const tileNetArea = (p: TilePiece): number =>
  Math.abs(ringArea(p.points)) - (p.holes ?? []).reduce((s, h) => s + Math.abs(ringArea(h)), 0);
