// EZD-2035 (AC-EZD-2035-2 "A vertical section line across a wall in elevation gives the same closed regions as
// EZD-811's perpendicular plan cut of that wall: a 4 1/2" wall gives three rectangles 1/2", 3 1/2" and 1/2" wide by
// 96" high; each cabinet box and countertop the line crosses adds one closed region of its stored depth by its
// height"). Expected values come from the AC, EZD-203's default wall (drywall 1/2", stud 3 1/2", drywall 1/2"; 96"
// high) and board S04's run (34 1/2" base boxes 24" deep under a 1 1/2" top, an 18" gap, 30" uppers 12" deep).
import { describe, expect, it } from 'vitest';
import type { ModelObject } from '../schema';
import { createWallData } from '../walls/wall';
import { sectionCut } from './section-cut';
import { elevationSectionCut } from './elevation-cut';

const LEVEL = '00000000-0000-4000-8000-000000000001';
const WALL = '00000000-0000-4000-8000-000000000002';
let n = 100;
const nextId = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

// An east-west wall from (0,0) to (120,0); its thickness lies to the right (south): the left face is y = 0.
function wall(): ModelObject {
  const made = createWallData({ start: { x: 0, y: 0 }, end: { x: 120, y: 0 }, level: LEVEL });
  if (!made.ok) throw new Error('wall');
  return { id: WALL, type: 'wall', data: made.data } as ModelObject;
}

const box = (code: string, width: number, boxType: 'base' | 'wall', depth: number, height: number): ModelObject =>
  ({
    id: nextId(),
    type: 'cabinet_box',
    data: {
      status: 'new',
      level: LEVEL,
      attributes: {
        code,
        boxType,
        width,
        depth,
        height,
        faceLayout: 'door_1',
        hingeSide: 'left',
        finishedEnds: 'none',
        catalogItemId: null,
        finish: null,
      },
    },
  }) as ModelObject;

const filler = (width: number): ModelObject =>
  ({
    id: nextId(),
    type: 'cabinet_filler',
    data: {
      status: 'new',
      level: LEVEL,
      attributes: { code: `F${width}`, width, depth: 24, height: 34.5, scribe: 0, catalogItemId: null, finish: null },
    },
  }) as ModelObject;

// A run on the wall's left face (started on the wall line, away from its thickness), along +x from x = 0.
const run = (base: ModelObject[], upper: ModelObject[]): ModelObject =>
  ({
    id: nextId(),
    type: 'cabinet_run',
    data: {
      geometry: { hostWallId: WALL, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
      level: LEVEL,
      attributes: { name: 'Run', base: base.map((b) => b.id), upper: upper.map((b) => b.id) },
    },
  }) as ModelObject;

// A 39" long countertop piece, 25 1/2" deep from the wall face, 1 1/2" thick.
const top = (y0 = 0): ModelObject =>
  ({
    id: nextId(),
    type: 'countertop_piece',
    data: {
      geometry: {
        outline: [
          { x: 0, y: y0 },
          { x: 39, y: y0 },
          { x: 39, y: y0 + 25.5 },
          { x: 0, y: y0 + 25.5 },
        ],
      },
      status: 'new',
      level: LEVEL,
      attributes: {
        label: 'A',
        name: '',
        materialItemId: null,
        thickness: 1.5,
        edges: [0, 1, 2, 3].map(() => ({ kind: 'exposed', overhang: 0, backsplashHeight: null, profileId: null })),
      },
    },
  }) as ModelObject;

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;
const sizes = (rs: { a: { x: number; y: number }; b: { x: number; y: number } }[]) =>
  rs.map((r) => [r6(r.b.x - r.a.x), r6(r.b.y - r.a.y)]);

describe('EZD-2035 elevationSectionCut', () => {
  it('AC-2: a vertical line across a 4 1/2" wall gives EZD-811\'s three rectangles, 1/2", 3 1/2", 1/2" by 96"', () => {
    const objects = [wall()];
    for (const side of ['left', 'right'] as const) {
      const rs = elevationSectionCut({ wallId: WALL, side }, 60, objects);
      expect(rs.map((r) => r.kind)).toEqual(['wall_layer', 'wall_layer', 'wall_layer']);
      expect(sizes(rs)).toEqual([
        [0.5, 96],
        [3.5, 96],
        [0.5, 96],
      ]);
      for (const r of rs) expect(r.a.y).toBe(0);
      expect(r6(rs[0]!.a.x)).toBe(0);
    }
    // The same rectangles as the perpendicular plan cut of that wall (EZD-811).
    const plan = sectionCut({ a: { x: 60, y: 10 }, b: { x: 60, y: -14.5 } }, LEVEL, [
      { id: WALL, data: (objects[0] as Extract<ModelObject, { type: 'wall' }>).data },
    ]);
    expect(sizes(elevationSectionCut({ wallId: WALL, side: 'left' }, 60, objects))).toEqual(sizes(plan));
  });

  it('AC-2: each box and countertop the line crosses adds one region of its stored depth by its height', () => {
    const b15 = box('B15', 15, 'base', 24, 34.5);
    const b24 = box('B24', 24, 'base', 24, 34.5);
    const w30 = box('W30', 30, 'wall', 12, 30);
    const ct = top();
    const objects = [wall(), b15, b24, w30, run([b15, b24], [w30]), ct];
    const rs = elevationSectionCut({ wallId: WALL, side: 'left' }, 10, objects);
    const of = (id: string) => rs.filter((r) => r.objectId === id);
    // B15 (x 0 to 15): 24" deep by 34 1/2" from the floor. B24 is not crossed.
    expect(sizes(of(b15.id))).toEqual([[24, 34.5]]);
    expect(of(b15.id)[0]!.a.y).toBe(0);
    expect(of(b24.id)).toEqual([]);
    // W30: 12" deep by 30", from the upper row's bottom (36" top + 18" gap = 54") to 84".
    expect(sizes(of(w30.id))).toEqual([[12, 30]]);
    expect(of(w30.id)[0]!.a.y).toBe(54);
    // The countertop: 25 1/2" deep by its 1 1/2" thickness, on the base box (34 1/2").
    expect(sizes(of(ct.id))).toEqual([[25.5, 1.5]]);
    expect(of(ct.id)[0]!.a.y).toBe(34.5);
    // The wall's three layers, unchanged.
    expect(sizes(of(WALL))).toEqual([
      [0.5, 96],
      [3.5, 96],
      [0.5, 96],
    ]);
    // Left to right from the room: the countertop's front at 0, the boxes' backs and the wall face at 25 1/2".
    expect(r6(of(ct.id)[0]!.a.x)).toBe(0);
    expect(r6(of(b15.id)[0]!.a.x)).toBe(1.5);
    expect(r6(of(b15.id)[0]!.b.x)).toBe(25.5);
    expect(r6(of(w30.id)[0]!.a.x)).toBe(13.5);
    expect(of(WALL).map((r) => r6(r.a.x))).toEqual([25.5, 26, 29.5]);
    expect(rs).toHaveLength(6);
  });

  it('a countertop across the room (an island or the opposite wall) is not cut', () => {
    const b15 = box('B15', 15, 'base', 24, 34.5);
    const ct = top();
    // The same piece 60" out in the room, past a 34 1/2" aisle.
    const island = top(60);
    const objects = [wall(), b15, run([b15], []), ct, island];
    const rs = elevationSectionCut({ wallId: WALL, side: 'left' }, 10, objects);
    expect(rs.filter((r) => r.kind === 'countertop').map((r) => r.objectId)).toEqual([ct.id]);
    // Detail x still starts at this face's countertop front, 25 1/2" out from the wall face.
    expect(r6(rs.find((r) => r.objectId === ct.id)!.a.x)).toBe(0);
    expect(rs.filter((r) => r.objectId === WALL).map((r) => r6(r.a.x))).toEqual([25.5, 26, 29.5]);
    // With no box and no countertop at the face, the far piece alone gives no region.
    expect(elevationSectionCut({ wallId: WALL, side: 'left' }, 10, [wall(), island])).toHaveLength(3);
  });

  it('on a wall at 30 degrees, a countertop whose back edge lies on the wall face is cut', () => {
    // The wall runs 120" from (0,0) at 30 degrees; its left face is the wall line. The piece is 39" along the
    // wall by 25 1/2" out from the face, 1 1/2" thick.
    const c = Math.cos(Math.PI / 6);
    const sn = Math.sin(Math.PI / 6);
    const made = createWallData({ start: { x: 0, y: 0 }, end: { x: 120 * c, y: 120 * sn }, level: LEVEL });
    if (!made.ok) throw new Error('wall');
    const angled = { id: WALL, type: 'wall', data: made.data } as ModelObject;
    const at = (along: number, outBy: number) => ({ x: along * c - outBy * sn, y: along * sn + outBy * c });
    const ct = top();
    if (ct.type !== 'countertop_piece') throw new Error('type');
    ct.data.geometry.outline = [at(0, 0), at(39, 0), at(39, 25.5), at(0, 25.5)];
    for (const s of [7, 10, 13.3, 21.7, 30]) {
      const rs = elevationSectionCut({ wallId: WALL, side: 'left' }, s, [angled, ct]);
      const tops = rs.filter((r) => r.kind === 'countertop');
      expect(sizes(tops)).toEqual([[25.5, 1.5]]);
      expect(tops[0]!.a.y).toBe(34.5);
      expect(r6(tops[0]!.a.x)).toBe(0);
      expect(sizes(rs.filter((r) => r.kind === 'wall_layer'))).toEqual([
        [0.5, 96],
        [3.5, 96],
        [0.5, 96],
      ]);
    }
  });

  it('a filler is not a cabinet box; a line past the run cuts only the wall; an unknown wall cuts nothing', () => {
    const f = filler(3);
    const b = box('B15', 15, 'base', 24, 34.5);
    const objects = [wall(), f, b, run([f, b], [])];
    expect(elevationSectionCut({ wallId: WALL, side: 'left' }, 1.5, objects).map((r) => r.kind)).toEqual([
      'wall_layer',
      'wall_layer',
      'wall_layer',
    ]);
    expect(elevationSectionCut({ wallId: WALL, side: 'left' }, 100, objects)).toHaveLength(3);
    // The run stands on the left face: the right face's elevation does not cut its boxes.
    expect(elevationSectionCut({ wallId: WALL, side: 'right' }, 10, objects)).toHaveLength(3);
    expect(elevationSectionCut({ wallId: nextId(), side: 'left' }, 10, objects)).toEqual([]);
  });
});
