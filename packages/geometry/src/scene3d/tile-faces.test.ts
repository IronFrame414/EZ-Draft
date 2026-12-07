// EZD-1614 (AC-EZD-1614-2 "The same holds in 3D"; vault/build/assumptions/EZD-1614.md Settled "Test numbers": moving
// the start point 3" along the wall moves every joint line 3" (modulo the tile pitch)). Hand figures: a 120" wall,
// left face on its line (thickness to the right), tiled in 12" squares from the floor to 48"; joints from a start at 0"
// at x 12, 24 ... 108"; from a start at 3" at 3, 15 ... 111". The lines stand TILE_LINE_LIFT_IN off the face.
import { describe, expect, it } from 'vitest';
import { cabinetRunLayout } from '../cabinets/elevation';
import type { CabinetRun } from '../cabinets/run';
import type { ModelObject, Point } from '../schema';
import type { TileLayoutObject } from '../tile/hosts';
import { tilePieceEdges } from '../tile/openings';
import { TILE_LINE_LIFT_IN, tileLines3d, tileLines3dAll } from './tile-faces';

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

const window36 = (hostWallId: string, centerX: number): ModelObject => ({
  id: nextId(),
  type: 'opening',
  data: {
    geometry: { center: { x: centerX, y: 0 }, hostWallId, axis: null },
    status: 'new',
    level: LEVEL,
    attributes: {
      kind: 'window',
      width: 36,
      height: 48,
      roughOpening: { width: 38, height: 50 },
      sillHeight: 36,
      swing: null,
      hand: null,
      impactRating: 'not_rated',
      shutterType: null,
      roughOpeningMode: 'auto',
    },
  },
});

const wallTile = (
  wallId: string,
  start: Point,
  o: { height?: number; size?: number } = {},
): TileLayoutObject => ({
  id: nextId(),
  type: 'tile_layout',
  data: {
    geometry: { host: { kind: 'wall', wallId, side: 'left', height: o.height ?? 48 }, start },
    status: 'new',
    level: LEVEL,
    attributes: {
      pattern: 'straight',
      tileWidth: o.size ?? 12,
      tileHeight: o.size ?? 12,
      joint: 0,
    },
  },
});

const room = (floorLevel: number): ModelObject =>
  ({
    id: nextId(),
    type: 'room',
    data: {
      geometry: {
        boundary: [
          { x: 0, y: 0 },
          { x: 120, y: 0 },
          { x: 120, y: 96 },
          { x: 0, y: 96 },
        ],
      },
      status: 'new',
      level: LEVEL,
      attributes: {
        name: 'Bath',
        roomType: 'bathroom',
        ceilingHeight: 96,
        ceilingType: 'flat',
        floorLevel,
        photos: [],
        ceiling: null,
      },
    },
  }) as unknown as ModelObject;

const floorTile = (roomId: string, start: Point): TileLayoutObject => ({
  id: nextId(),
  type: 'tile_layout',
  data: {
    geometry: { host: { kind: 'floor', roomId }, start },
    status: 'new',
    level: LEVEL,
    attributes: { pattern: 'straight', tileWidth: 12, tileHeight: 12, joint: 0 },
  },
});

type Seg = { a: [number, number, number]; b: [number, number, number] };
const segs = (flat: number[]): Seg[] => {
  const out: Seg[] = [];
  for (let i = 0; i < flat.length; i += 6)
    out.push({
      a: [flat[i]!, flat[i + 1]!, flat[i + 2]!],
      b: [flat[i + 3]!, flat[i + 4]!, flat[i + 5]!],
    });
  return out;
};
// The x of every line up the wall (constant x), as a sorted set.
const upright = (flat: number[]) =>
  [
    ...new Set(
      segs(flat)
        .filter((s) => s.a[0] === s.b[0])
        .map((s) => s.a[0]),
    ),
  ].sort((p, q) => p - q);

describe('EZD-1614 tile on wall faces in 3D', () => {
  it('AC-EZD-1614-2: moving the start point 3" along the wall moves every joint line 3"', () => {
    const w = wall(0, 120);
    const at0 = tileLines3d(wallTile(w.id, { x: 0, y: 0 }), [w])!;
    const at3 = tileLines3d(wallTile(w.id, { x: 3, y: 0 }), [w])!;
    const inner0 = upright([...at0.joints, ...at0.cuts]).filter((x) => x > 0 && x < 120);
    const inner3 = upright([...at3.joints, ...at3.cuts]).filter((x) => x > 0 && x < 120);
    expect(inner0).toEqual([12, 24, 36, 48, 60, 72, 84, 96, 108]);
    expect(inner3).toEqual([3, 15, 27, 39, 51, 63, 75, 87, 99, 111]);
    for (const x of inner0) expect(inner3).toContain(x + 3);
    // From 3" the end columns are cut: 0-3" and 111-120".
    expect(at0.cuts).toEqual([]);
    expect(upright(at3.cuts)).toEqual([0, 3, 111, 120]);
  });

  it('the lines stand on the left face, off it by the lift, from the floor to the set height', () => {
    const w = wall(0, 120);
    const l = tileLines3d(wallTile(w.id, { x: 0, y: 0 }), [w])!;
    expect(l.host).toEqual({ kind: 'wall', wallId: w.id, side: 'left' });
    const all = segs(l.joints).flatMap((s) => [s.a, s.b]);
    // Left face of a wall drawn +x with its thickness to the right is on the line; out is +y.
    expect(new Set(all.map((p) => p[1]))).toEqual(new Set([TILE_LINE_LIFT_IN]));
    expect(Math.min(...all.map((p) => p[2]))).toBe(0);
    expect(Math.max(...all.map((p) => p[2]))).toBe(48);
  });

  it('the wall tile is cut around a window in 3D as in the elevation', () => {
    const w = wall(0, 120);
    const win = window36(w.id, 60);
    const l = tileLines3d(wallTile(w.id, { x: 0, y: 0 }, { height: 96 }), [w, win])!;
    // No line runs inside the window (x 42-78", up 36-84").
    for (const s of segs([...l.joints, ...l.cuts])) {
      const mx = (s.a[0] + s.b[0]) / 2;
      const mz = (s.a[2] + s.b[2]) / 2;
      expect(mx > 42 && mx < 78 && mz > 36 && mz < 84).toBe(false);
    }
    // The cuts along the window's sides, x 42" and 78", from 36" to 84".
    const sides = segs(l.cuts).filter((s) => s.a[0] === s.b[0] && (s.a[0] === 42 || s.a[0] === 78));
    for (const x of [42, 78]) {
      const spans = sides.filter((s) => s.a[0] === x);
      expect(spans.reduce((t, s) => t + Math.abs(s.b[2] - s.a[2]), 0)).toBe(48);
    }
  });

  it('a wall drawn the other way shows the pieces of its elevation (the same lines, mapped onto the face)', () => {
    // Wall from x 120 to 0, run on its left face (y -2.25) going +x: elevation x is model x (offset 120, along -1).
    const w = wall(120, 0);
    const r = run(w.id, { x: 0, y: -2.25 });
    const win = window36(w.id, 60);
    const t = { ...wallTile(w.id, { x: 4, y: 0 }, { height: 96 }) };
    t.data.attributes.joint = 0.125;
    const objects = [w, r, win, t];
    const elev = cabinetRunLayout(r, objects).tile!;
    const expected = elev.pieces
      .flatMap((p) => tilePieceEdges(p, elev.openings))
      .map(([a, b]) => [a.x, a.y, b.x, b.y].map((v) => v.toFixed(6)).join(' '))
      .sort();
    const l = tileLines3d(t, objects)!;
    const got = segs([...l.joints, ...l.cuts])
      .map((s) => [s.a[0], s.a[2], s.b[0], s.b[2]].map((v) => v.toFixed(6)).join(' '))
      .sort();
    expect(got).toEqual(expected);
    // Out from the left face of a wall drawn -x is -y.
    expect(new Set(segs(l.joints).map((s) => s.a[1]))).toEqual(new Set([-TILE_LINE_LIFT_IN]));
  });

  it('over 20,000 tiles nothing is drawn and the face keeps its plain finish', () => {
    // 1/2" tiles on 120" x 96": 240 x 192 = 46,080 tiles.
    const w = wall(0, 120);
    const l = tileLines3d(wallTile(w.id, { x: 0, y: 0 }, { height: 96, size: 0.5 }), [w])!;
    expect(l.tooMany).toBe(true);
    expect(l.joints).toEqual([]);
    expect(l.cuts).toEqual([]);
  });
});

describe('EZD-1614 tile on floors in 3D', () => {
  it('lies on the room floor and moves with its start point', () => {
    const r = room(-1.5);
    const at0 = tileLines3d(floorTile(r.id, { x: 0, y: 0 }), [r])!;
    const at3 = tileLines3d(floorTile(r.id, { x: 3, y: 0 }), [r])!;
    expect(at0.host).toEqual({ kind: 'floor', roomId: r.id });
    expect(new Set(segs(at0.joints).map((s) => s.a[2]))).toEqual(
      new Set([-1.5 + TILE_LINE_LIFT_IN]),
    );
    expect(upright(at0.joints).filter((x) => x > 0 && x < 120)).toEqual([
      12, 24, 36, 48, 60, 72, 84, 96, 108,
    ]);
    expect(upright([...at3.joints, ...at3.cuts]).filter((x) => x > 0 && x < 120)).toEqual([
      3, 15, 27, 39, 51, 63, 75, 87, 99, 111,
    ]);
  });

  it('every layout whose host stands, in model order', () => {
    const r = room(0);
    const w = wall(0, 120);
    const a = floorTile(r.id, { x: 0, y: 0 });
    const b = wallTile(w.id, { x: 0, y: 0 });
    const orphan = wallTile(nextId(), { x: 0, y: 0 });
    expect(tileLines3dAll([r, w, a, orphan, b]).map((l) => l.id)).toEqual([a.id, b.id]);
  });
});
