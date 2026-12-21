// EZD-3094 (AC-EZD-3094-1, -2; spec additions 2026-12-19-model-2-5d-build-spec.md "Export": hidden lines removed;
// "3D view": demo items are hidden). Expected values come from the AC text and the cabinet's sizes: a 24" x 24" x
// 34 1/2" base box seen from above is its 24" square outline, from the front its 24" x 34 1/2" rectangle; a wall in
// front of it hides it, and the same wall marked Demo is left out, so only the box shows.
//
// The model: one floor, an island run (no host wall) starting at (0, 0) along +x, whose front is the axis's left
// side (north), so its one 24" base box covers x 0 to 24, y 0 to 24, z 0 to 34 1/2" (sample-kitchen.ts island).
import { describe, expect, it } from 'vitest';
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  type CabinetBoxData,
  type CabinetRunData,
  type StoredObject,
  type WallData,
} from '@ezdraft/geometry';
import {
  cameraView,
  canonicalSegments,
  hiddenLineDrawing,
  type HiddenLineCamera,
} from './hidden-line';
import type { SheetSegment } from '.';

const TOL = 1e-3;
const CTX = { ceilingAt: () => null, heightOf: () => null };
const uid = (n: number) => `3094aaaa-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const LEVEL = uid(1);
const obj = (n: number, type: string, data: unknown): StoredObject => ({
  id: uid(n),
  type,
  schema_version: CURRENT_SCHEMA_VERSION,
  data,
});

const floor = obj(1, 'floor', { name: 'Floor 1', order: 1 });
const boxData: CabinetBoxData = {
  status: 'new',
  level: LEVEL,
  attributes: {
    code: 'B24',
    boxType: 'base',
    width: 24,
    depth: 24,
    height: 34.5,
    faceLayout: 'drawer_door_1',
    hingeSide: 'left',
    finishedEnds: 'none',
    catalogItemId: null,
    finish: null,
  },
};
const cabinet = obj(2, 'cabinet_box', boxData);
const runData: CabinetRunData = {
  geometry: { hostWallId: null, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
  level: LEVEL,
  attributes: { name: 'Island', base: [cabinet.id], upper: [] },
};
const run = obj(3, 'cabinet_run', runData);
const CABINET = [floor, cabinet, run];

// A 96" wall 4' south of the box, running from x = -24" to 48", its thickness further south.
function wall(status: WallData['status']): StoredObject {
  const made = createWallData({
    start: { x: -24, y: -48 },
    end: { x: 48, y: -48 },
    level: LEVEL,
    thicknessSide: 'right',
    status,
    height: 96,
  });
  if (!made.ok) throw new Error(made.reason);
  return obj(4, 'wall', made.data);
}

// From above, north up; from the south looking north, up up. The camera's distance does not change the drawing.
const TOP: HiddenLineCamera = { position: [12, 12, 500], target: [12, 12, 0], up: [0, 1, 0] };
const FRONT: HiddenLineCamera = { position: [12, -500, 17], target: [12, 0, 17], up: [0, 0, 1] };

function onOutline(s: SheetSegment, x0: number, y0: number, x1: number, y1: number): boolean {
  const near = (a: number, b: number) => Math.abs(a - b) <= TOL;
  const within = (v: number, lo: number, hi: number) => v >= lo - TOL && v <= hi + TOL;
  const both = (f: (p: { x: number; y: number }) => boolean) => f(s.a) && f(s.b);
  return (
    (both((p) => near(p.x, x0)) && both((p) => within(p.y, y0, y1))) ||
    (both((p) => near(p.x, x1)) && both((p) => within(p.y, y0, y1))) ||
    (both((p) => near(p.y, y0)) && both((p) => within(p.x, x0, x1))) ||
    (both((p) => near(p.y, y1)) && both((p) => within(p.x, x0, x1)))
  );
}

// The length of [lo, hi] covered by the segments lying on the line `side` = `at` (overlaps counted once).
function covered(segs: SheetSegment[], side: 'x' | 'y', at: number, lo: number, hi: number): number {
  const other = side === 'x' ? 'y' : 'x';
  const spans = segs
    .filter((s) => Math.abs(s.a[side] - at) <= TOL && Math.abs(s.b[side] - at) <= TOL)
    .map((s) => [Math.min(s.a[other], s.b[other]), Math.max(s.a[other], s.b[other])] as const)
    .sort((p, q) => p[0] - q[0]);
  let total = 0;
  let end = lo;
  for (const [a, b] of spans) {
    const from = Math.max(a, end);
    const to = Math.min(b, hi);
    if (to > from) total += to - from;
    end = Math.max(end, b);
  }
  return total;
}

// The union of the segments is exactly the rectangle's outline: every segment on it, every side drawn whole.
function expectOutline(segs: SheetSegment[], x0: number, y0: number, x1: number, y1: number) {
  expect(segs.length).toBeGreaterThan(0);
  for (const s of segs) expect(onOutline(s, x0, y0, x1, y1), JSON.stringify(s)).toBe(true);
  expect(covered(segs, 'x', x0, y0, y1)).toBeCloseTo(y1 - y0, 3);
  expect(covered(segs, 'x', x1, y0, y1)).toBeCloseTo(y1 - y0, 3);
  expect(covered(segs, 'y', y0, x0, x1)).toBeCloseTo(x1 - x0, 3);
  expect(covered(segs, 'y', y1, x0, x1)).toBeCloseTo(x1 - x0, 3);
}

describe('EZD-3094 hidden-line drawing of a 3D view', () => {
  it('AC-EZD-3094-1 from straight above the 24" x 24" x 34 1/2" box is its 24" square outline', () => {
    expectOutline(hiddenLineDrawing(CABINET, TOP, CTX), 0, 0, 24, 24);
  });

  it('AC-EZD-3094-1 from the front the box is its 24" x 34 1/2" rectangle', () => {
    expectOutline(hiddenLineDrawing(CABINET, FRONT, CTX), 0, 0, 24, 34.5);
  });

  it('the drawing is a parallel projection: the camera’s distance and a tilted up give the same lines', () => {
    const near: HiddenLineCamera = { position: [12, -40, 17], target: [12, 0, 17], up: [0, 0.5, 3] };
    expect(hiddenLineDrawing(CABINET, near, CTX)).toEqual(hiddenLineDrawing(CABINET, FRONT, CTX));
    // The drawing's axes: right is east and up is up from the front; from above, east and north.
    expect(cameraView(near)).toEqual({ right: [1, 0, 0], up: [0, 0, 1] });
    const top = cameraView(TOP);
    for (const [v, want] of [
      [top.right, [1, 0, 0]],
      [top.up, [0, 1, 0]],
    ] as const)
      for (let k = 0; k < 3; k++) expect(v[k]).toBeCloseTo(want[k]!, 12);
  });

  it('a camera with no direction, or whose up lies along it, is refused', () => {
    expect(() => cameraView({ position: [1, 2, 3], target: [1, 2, 3], up: [0, 0, 1] })).toThrow(
      'hidden_line_camera',
    );
    expect(() => cameraView({ position: [0, 0, 9], target: [0, 0, 0], up: [0, 0, 1] })).toThrow(
      'hidden_line_camera',
    );
  });

  it('AC-EZD-3094-2 a wall between the camera and the cabinet hides every edge of the cabinet', () => {
    const segs = hiddenLineDrawing([...CABINET, wall('existing')], FRONT, CTX);
    // Only the wall's 72" x 96" face outline (x -24" to 48", z 0 to 96") is drawn; the cabinet's edges (x 0 and
    // 24", z 34 1/2") would lie inside it.
    expectOutline(segs, -24, 0, 48, 96);
  });

  it('AC-EZD-3094-2 with the wall marked Demo the cabinet’s edges are returned and the wall’s are not', () => {
    const segs = hiddenLineDrawing([...CABINET, wall('demo')], FRONT, CTX);
    expectOutline(segs, 0, 0, 24, 34.5);
  });

  it('the same model and camera give the same list every time, each segment from its lower end', () => {
    const model = [...CABINET, wall('demo')];
    const first = hiddenLineDrawing(model, FRONT, CTX);
    expect(hiddenLineDrawing(model, FRONT, CTX)).toEqual(first);
    expect(
      canonicalSegments([
        { a: { x: 5, y: 1 }, b: { x: -0, y: 2 } },
        { a: { x: 0, y: 0 }, b: { x: 0, y: 3 } },
      ]),
    ).toEqual([
      { a: { x: 0, y: 0 }, b: { x: 0, y: 3 } },
      { a: { x: 0, y: 2 }, b: { x: 5, y: 1 } },
    ]);
  });

  it('a model with no solids gives an empty list', () => {
    expect(hiddenLineDrawing([], FRONT, CTX)).toEqual([]);
    expect(hiddenLineDrawing([floor], TOP, CTX)).toEqual([]);
  });
});
