// EZD-1614 (AC-EZD-1614-2 "The same holds in 3D"; vault/build/assumptions/EZD-1614.md Settled "What is left after
// EZD-733", "3D drawing and limits"): the tile layouts drawn in the 3D scene as lines on their faces, from the same
// piece list the plan and the elevation draw (tile/layout.ts): a floor layout on its room's floor, a wall layout on its
// face of the wall, laid as its elevation lays it and with the wall's openings cut out (cabinets/elevation.ts
// wallTilePieces3d). Whole pieces give the joint lines; cut pieces their own list, so the scene can mark them. Over
// MAX_TILE_PIECES nothing is drawn (`tooMany`) and the face keeps its plain finish. Pure: model inches, z up.
import { wallTilePieces3d } from '../cabinets/elevation';
import type { ModelObject, Point } from '../schema';
import { tileLayoutPieces, type TileLayoutObject } from '../tile/hosts';
import type { TilePiece, TilePieces } from '../tile/layout';
import { tilePieceEdges, type TileOpening } from '../tile/openings';
import { wallFaceLines } from '../walls/wall';

// How far the lines stand off their face, in inches: clear of the face and of a finish skin (scene FINISH_SKIN_IN).
export const TILE_LINE_LIFT_IN = 0.1;

export type TileLines3d = {
  id: string;
  host:
    { kind: 'floor'; roomId: string } | { kind: 'wall'; wallId: string; side: 'left' | 'right' };
  // Line ends, x y z per end, two ends per line: the edges of whole pieces, and of cut pieces.
  joints: number[];
  cuts: number[];
  tooMany: boolean;
};

const lower = (s: string) => s.toLowerCase();

function lines(
  r: TilePieces,
  openings: readonly TileOpening[],
  place: (p: Point) => readonly [number, number, number],
) {
  const joints: number[] = [];
  const cuts: number[] = [];
  const push = (p: TilePiece) => {
    const out = p.cut ? cuts : joints;
    for (const [a, b] of tilePieceEdges(p, openings)) out.push(...place(a), ...place(b));
  };
  if (!r.tooMany) for (const p of r.pieces) push(p);
  return { joints, cuts, tooMany: r.tooMany };
}

// One layout's lines; null when its host is gone.
export function tileLines3d(
  t: TileLayoutObject,
  objects: readonly ModelObject[],
): TileLines3d | null {
  const host = t.data.geometry.host;
  if (host.kind === 'floor') {
    const room = objects.find((o) => o.type === 'room' && lower(o.id) === lower(host.roomId));
    if (room === undefined || room.type !== 'room') return null;
    const r = tileLayoutPieces(t, objects);
    if (r === null) return null;
    const z = (room.data.attributes.floorLevel ?? 0) + TILE_LINE_LIFT_IN;
    return {
      id: t.id,
      host: { kind: 'floor', roomId: room.id },
      ...lines(r, [], (p) => [p.x, p.y, z]),
    };
  }
  const wall = objects.find((o) => o.type === 'wall' && lower(o.id) === lower(host.wallId));
  if (wall === undefined || wall.type !== 'wall') return null;
  const r = wallTilePieces3d(t, objects);
  if (r === null) return null;
  const { start, end } = wall.data.geometry;
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  if (!(length > 0)) return null;
  const d = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
  // The face's line (walls/wall.ts), and out from the face: the left normal on the left face, its opposite on the right.
  const face = wallFaceLines(wall.data)[host.side].start;
  const out = host.side === 'left' ? { x: -d.y, y: d.x } : { x: d.y, y: -d.x };
  const ox = face.x + out.x * TILE_LINE_LIFT_IN;
  const oy = face.y + out.y * TILE_LINE_LIFT_IN;
  return {
    id: t.id,
    host: { kind: 'wall', wallId: wall.id, side: host.side },
    ...lines(r, r.openings, (p) => [ox + d.x * p.x, oy + d.y * p.x, p.y]),
  };
}

// Every tile layout's lines, in model order; a layout whose host is gone gives none.
export function tileLines3dAll(objects: readonly ModelObject[]): TileLines3d[] {
  const out: TileLines3d[] = [];
  for (const o of objects) {
    if (o.type !== 'tile_layout') continue;
    const l = tileLines3d(o as TileLayoutObject, objects);
    if (l !== null) out.push(l);
  }
  return out;
}
