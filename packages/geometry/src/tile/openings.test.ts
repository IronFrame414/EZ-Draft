// EZD-1614 (AC-EZD-1614-1 "Changing the start point moves the cuts in the elevation, and wall tile is cut around
// openings in the elevation"; vault/build/assumptions/EZD-1614.md Settled "What is left after EZD-733"). Hand figures:
// a 120" wall tiled in 12" squares, no joint, from the floor to 96": 10 columns by 8 rows = 80 tiles. A 36" x 48"
// window centred 60" along it on a 36" sill takes x 42-78", y 36-84": the tiles at x 48-60 and 60-72 in the four rows
// from 36" to 84" lie wholly in it (8 left out, 72 pieces), and the tiles at x 36-48 and 72-84 in those rows lose 6" x
// 12" to it (8 cut pieces of 72 sq in). Tiled area 120 x 96 - 36 x 48 = 11,520 - 1,728 = 9,792 sq in.
import { describe, expect, it } from 'vitest';
import { cabinetRunLayout } from '../cabinets/elevation';
import type { CabinetRun } from '../cabinets/run';
import type { ModelObject, Point } from '../schema';
import type { TileLayoutObject } from './hosts';
import { tilePieces, type TilePiece } from './layout';
import { cutTileOpenings, tileNetArea, tilePieceEdges, wallTileOpenings } from './openings';

const LEVEL = '34234c39-7f4e-4f09-8b77-92e9c457f84b';
let n = 0;
const nextId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

const wall = (x0: number, x1: number): ModelObject => ({
  id: nextId(),
  type: 'wall',
  data: {
    geometry: { start: { x: x0, y: 0 }, end: { x: x1, y: 0 } },
    status: 'new',
    level: LEVEL,
    attributes: {
      thickness: 4.5,
      thicknessSide: 'right',
      height: 96,
      topCutToCeiling: false,
      bearing: false,
      layers: [
        { material: 'drywall', thickness: 0.5 },
        { material: 'stud', thickness: 3.5 },
        { material: 'drywall', thickness: 0.5 },
      ],
    },
  },
});

const run = (hostWallId: string, start: Point): CabinetRun => ({
  id: nextId(),
  type: 'cabinet_run',
  data: {
    geometry: { hostWallId, start, axis: { x: 1, y: 0 } },
    level: LEVEL,
    attributes: { name: 'Run', base: [], upper: [] },
  },
});

const opening = (
  hostWallId: string,
  centerX: number,
  o: { width: number; height: number; sill: number; status?: 'new' | 'existing' | 'demo' },
): ModelObject => ({
  id: nextId(),
  type: 'opening',
  data: {
    geometry: { center: { x: centerX, y: 0 }, hostWallId, axis: null },
    status: o.status ?? 'new',
    level: LEVEL,
    attributes: {
      kind: o.sill > 0 ? 'window' : 'door',
      width: o.width,
      height: o.height,
      roughOpening: { width: o.width + 2, height: o.height + 2 },
      sillHeight: o.sill,
      swing: o.sill > 0 ? null : 'left',
      hand: o.sill > 0 ? null : 'left',
      impactRating: 'not_rated',
      shutterType: null,
      roughOpeningMode: 'auto',
    },
  },
});

const tile = (wallId: string, start: Point, height = 96): TileLayoutObject => ({
  id: nextId(),
  type: 'tile_layout',
  data: {
    geometry: { host: { kind: 'wall', wallId, side: 'left', height }, start },
    status: 'new',
    level: LEVEL,
    attributes: { pattern: 'straight', tileWidth: 12, tileHeight: 12, joint: 0 },
  },
});

const xs = (p: TilePiece) => p.points.map((q) => q.x);
const ys = (p: TilePiece) => p.points.map((q) => q.y);
const box = (p: TilePiece) =>
  `${Math.min(...xs(p))}-${Math.max(...xs(p))}x${Math.min(...ys(p))}-${Math.max(...ys(p))}`;
const seg = ([a, b]: readonly [Point, Point]) => {
  const [p, q] = a.x < b.x || (a.x === b.x && a.y < b.y) ? [a, b] : [b, a];
  return `${p.x},${p.y}-${q.x},${q.y}`;
};

describe('EZD-1614 wall tile is cut around openings', () => {
  const WINDOW = { x0: 42, y0: 36, x1: 78, y1: 84 };
  const region = [
    { x: 0, y: 0 },
    { x: 120, y: 0 },
    { x: 120, y: 96 },
    { x: 0, y: 96 },
  ];
  const spec = { pattern: 'straight', tileWidth: 12, tileHeight: 12, joint: 0 } as const;

  it('leaves out the tiles an opening covers and cuts the ones it reaches into', () => {
    const r = cutTileOpenings(tilePieces(region, spec, { x: 0, y: 0 }), [WINDOW]);
    expect(r.pieces).toHaveLength(72);
    const cut = r.pieces.filter((p) => p.cut);
    expect(cut).toHaveLength(8);
    expect(cut.map(box).sort()).toEqual(
      [36, 48, 60, 72].flatMap((y) => [`36-48x${y}-${y + 12}`, `72-84x${y}-${y + 12}`]).sort(),
    );
    for (const p of cut) expect(tileNetArea(p)).toBeCloseTo(72, 9);
    expect(r.pieces.reduce((s, p) => s + tileNetArea(p), 0)).toBeCloseTo(9792, 6);
    // No piece is left inside the window.
    for (const p of r.pieces) {
      const cx = (Math.min(...xs(p)) + Math.max(...xs(p))) / 2;
      const cy = (Math.min(...ys(p)) + Math.max(...ys(p))) / 2;
      expect(cx > 48 && cx < 72 && cy > 36 && cy < 84).toBe(false);
    }
  });

  it('draws a cut piece by its outline outside the window and the cut along the window edge', () => {
    const r = cutTileOpenings(tilePieces(region, spec, { x: 0, y: 0 }), [WINDOW]);
    const p = r.pieces.find((q) => box(q) === '36-48x36-48')!;
    // Outline 36-48 x 36-48: the bottom and left stand; the top stands from 36 to 42; the right (x 48) is inside the
    // window; the cut is the window's left edge, x 42 from 36 to 48.
    expect(tilePieceEdges(p, [WINDOW]).map(seg).sort()).toEqual(
      ['36,36-48,36', '36,36-36,48', '36,48-42,48', '42,36-42,48'].sort(),
    );
    // No line of any piece runs inside the window.
    for (const q of r.pieces)
      for (const [a, b] of tilePieceEdges(q, [WINDOW])) {
        const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        expect(m.x > 42 && m.x < 78 && m.y > 36 && m.y < 84).toBe(false);
      }
  });

  it('a piece with no opening in it keeps its outline as before', () => {
    const r = tilePieces(region, spec, { x: 0, y: 0 });
    const cut = cutTileOpenings(r, [WINDOW]);
    const first = cut.pieces.find((q) => box(q) === '0-12x0-12')!;
    expect(first).toEqual({ points: first.points, cut: false });
    expect(tilePieceEdges(first, [WINDOW])).toHaveLength(4);
  });

  it('in the elevation: the window is cut out, and moving the start 3" moves the joints but not the cuts at the window', () => {
    const w = wall(0, 120);
    const r = run(w.id, { x: 0, y: 2.25 });
    const win = opening(w.id, 60, { width: 36, height: 48, sill: 36 });
    const at0 = cabinetRunLayout(r, [w, r, win, tile(w.id, { x: 0, y: 0 })]).tile!;
    expect(at0.openings).toEqual([WINDOW]);
    expect(at0.pieces).toHaveLength(72);
    expect(at0.pieces.filter((p) => p.cut)).toHaveLength(8);
    // Start 3" along: columns -9-3, 3-15, ... 111-123; 11 columns x 8 rows = 88. Wholly in the window: x 51-63 and
    // 63-75 in 4 rows (8 out), 80 pieces. Cut: the end columns 0-3 and 117-120 in 8 rows (16) and the window's 39-51
    // and 75-87 in 4 rows (8), 24.
    const at3 = cabinetRunLayout(r, [w, r, win, tile(w.id, { x: 3, y: 0 })]).tile!;
    expect(at3.pieces).toHaveLength(80);
    expect(at3.pieces.filter((p) => p.cut)).toHaveLength(24);
    const cutsAtWindow = (t: typeof at0) =>
      [
        ...new Set(
          t.pieces.flatMap((p) =>
            tilePieceEdges(p, t.openings)
              .filter(([a, b]) => a.x === b.x && (a.x === 42 || a.x === 78))
              .map(([a]) => a.x),
          ),
        ),
      ].sort((a, b) => a - b);
    expect(cutsAtWindow(at0)).toEqual([42, 78]);
    expect(cutsAtWindow(at3)).toEqual([42, 78]);
    const joints = (t: typeof at0) =>
      [
        ...new Set(
          t.pieces.flatMap((p) =>
            tilePieceEdges(p, t.openings)
              .filter(([a, b]) => a.x === b.x && b.y <= 36 && a.y <= 36)
              .map(([a]) => a.x),
          ),
        ),
      ].sort((a, b) => a - b);
    expect(joints(at0)).toEqual([0, 12, 24, 36, 48, 60, 72, 84, 96, 108, 120]);
    expect(joints(at3)).toEqual([0, 3, 15, 27, 39, 51, 63, 75, 87, 99, 111, 120]);
  });

  it('a door on the floor is cut out from the floor up', () => {
    // A 36" x 80" door centred 60" along: x 42-78", y 0-80". Wholly in it: x 48-60 and 60-72 in rows 0-72 (12).
    const w = wall(0, 120);
    const r = run(w.id, { x: 0, y: 2.25 });
    const door = opening(w.id, 60, { width: 36, height: 80, sill: 0 });
    const t = cabinetRunLayout(r, [w, r, door, tile(w.id, { x: 0, y: 0 })]).tile!;
    expect(t.pieces).toHaveLength(68);
    expect(t.pieces.reduce((s, p) => s + tileNetArea(p), 0)).toBeCloseTo(11520 - 36 * 80, 6);
  });
});

describe('EZD-1614 wallTileOpenings', () => {
  it('gives each opening of the wall in the wall frame, clipped to the set height; a demolished one cuts nothing', () => {
    // Wall drawn from x 120 to 0: a window centred at x 30 is 90" along it, so x 72-108".
    const w = wall(120, 0);
    const win = opening(w.id, 30, { width: 36, height: 48, sill: 36 });
    const gone = opening(w.id, 100, { width: 30, height: 80, sill: 0, status: 'demo' });
    const t = tile(w.id, { x: 0, y: 0 }, 60);
    expect(wallTileOpenings(t, [w, win, gone, t])).toEqual([{ x0: 72, y0: 36, x1: 108, y1: 60 }]);
  });

  it('none for an opening on another wall', () => {
    const w = wall(0, 120);
    const other = wall(0, 50);
    const t = tile(w.id, { x: 0, y: 0 });
    expect(
      wallTileOpenings(t, [
        w,
        other,
        opening(other.id, 20, { width: 30, height: 40, sill: 40 }),
        t,
      ]),
    ).toEqual([]);
  });
});
