// EZD-902 (S11 "Snap to reference"; vault/build/assumptions/EZD-902.md Settled "Snap, measure, dimension"): the
// reference snap index joins the EZD-206 snap with the same capture distance (SNAP_CAPTURE_PX at the view's scale).
// Lines are the fixture architect DXF's A-WALL lines 100 (0,0)-(240,0) and 101 (240,0)-(240,180)
// (scripts/fixtures/generate-architect.mjs); every expected point is worked by hand from those coordinates.
import { describe, expect, it } from 'vitest';
import { ID, wallObj } from '../walls/test-utils/fixtures';
import {
  createReferenceSnapIndex,
  referenceSegmentGrid,
  type ReferenceSnapLayer,
} from './reference-snap';
import { snap, type SnapRequest } from './snap';
import { createWallSnapIndex } from './wall-snap-index';

type Seg = [number, number, number, number];

// A layer as the worker builds it: `segs` snapped (straight unless listed in `curved`), `hatch` after them, and the
// snap points (by default every snapped segment's ends) in one grid cell.
function layer(
  segs: Seg[],
  o: { hatch?: Seg[]; curved?: number[]; points?: Array<[number, number]> } = {},
): ReferenceSnapLayer {
  const all = [...segs, ...(o.hatch ?? [])];
  const lines = new Float32Array(all.length * 6);
  all.forEach(([x0, y0, x1, y1], i) => lines.set([x0, y0, 0, x1, y1, 0], i * 6));
  const straight = new Uint8Array(segs.length).map((_, i) => (o.curved?.includes(i) ? 0 : 1));
  const pts = o.points ?? segs.flatMap(([x0, y0, x1, y1]) => [[x0, y0], [x1, y1]] as Array<[number, number]>);
  const points = new Float32Array(pts.flat());
  return {
    lines,
    segments: segs.length,
    straight,
    segmentGrid: referenceSegmentGrid(lines, segs.length),
    points,
    pointGrid: { originX: -10000, originY: -10000, cellSize: 20000, cols: 1, rows: 1 },
    pointCells: new Uint32Array([0, pts.length]),
  };
}

const A_WALL: Seg[] = [
  [0, 0, 240, 0],
  [240, 0, 240, 180],
];

const NO_WALLS = createWallSnapIndex([]);

function req(cursor: { x: number; y: number }, o: Partial<SnapRequest> = {}): SnapRequest {
  return { cursor, pixelsPerInch: 1, anchor: null, referenceDirection: null, ...o };
}

function indexOf(l: ReferenceSnapLayer, origin = { x: 0, y: 0 }) {
  const ix = createReferenceSnapIndex();
  ix.setOrigin(origin);
  ix.addLayer('A-WALL', l);
  return ix;
}

describe('EZD-902 reference snap', () => {
  it('snaps to a reference line endpoint within the capture distance, with no wall', () => {
    // (238, 3) is 3.61" from (240, 0): inside 10 px at 1 px per inch.
    const r = snap(NO_WALLS, req({ x: 238, y: 3 }, { reference: indexOf(layer(A_WALL)) }));
    expect(r).toEqual({ point: { x: 240, y: 0 }, kind: 'endpoint', wallId: null });
  });

  it('adds the reference origin', () => {
    const r = snap(
      NO_WALLS,
      req({ x: 338, y: 53 }, { reference: indexOf(layer(A_WALL), { x: 100, y: 50 }) }),
    );
    expect(r.point).toEqual({ x: 340, y: 50 });
    expect(r.kind).toBe('endpoint');
  });

  it('keeps the capture distance in screen pixels', () => {
    // From (235, 5) at 4 px per inch: the end (240, 0) is 7.07", past the 6" endpoint reach (EZD-3025); the nearest
    // points (235, 0) and (240, 5) are 5" (20 px), past 10 px; the increment snap rounds the cursor.
    const r = snap(
      NO_WALLS,
      req({ x: 235, y: 5 }, { pixelsPerInch: 4, reference: indexOf(layer(A_WALL)) }),
    );
    expect(r.kind).toBe('increment');
    expect(r.point).toEqual({ x: 235, y: 5 });
  });

  it('snaps to the middle of a straight line', () => {
    // (121, 4): (120, 0) is 4.12" away.
    const r = snap(NO_WALLS, req({ x: 121, y: 4 }, { reference: indexOf(layer(A_WALL)) }));
    expect(r).toEqual({ point: { x: 120, y: 0 }, kind: 'midpoint', wallId: null });
  });

  it('has no middle on a chord of a curve', () => {
    const r = snap(
      NO_WALLS,
      req({ x: 121, y: 4 }, { reference: indexOf(layer(A_WALL, { curved: [0] })) }),
    );
    expect(r).toEqual({ point: { x: 121, y: 0 }, kind: 'face', wallId: null });
  });

  it('snaps to the nearest point on a line', () => {
    const r = snap(NO_WALLS, req({ x: 60, y: 3 }, { reference: indexOf(layer(A_WALL)) }));
    expect(r).toEqual({ point: { x: 60, y: 0 }, kind: 'face', wallId: null });
  });

  it('snaps to where two lines cross', () => {
    // The diagonals of a 100" square cross at (50, 50); no snap point is near it.
    const l = layer(
      [
        [0, 0, 100, 100],
        [0, 100, 100, 0],
      ],
      { curved: [0, 1] },
    );
    const r = snap(NO_WALLS, req({ x: 52, y: 49 }, { reference: indexOf(l) }));
    expect(r.kind).toBe('endpoint');
    expect(r.point.x).toBeCloseTo(50, 9);
    expect(r.point.y).toBeCloseTo(50, 9);
  });

  it('never snaps to pattern-hatch lines', () => {
    const r = snap(
      NO_WALLS,
      req({ x: 60, y: 53 }, { reference: indexOf(layer(A_WALL, { hatch: [[0, 50, 240, 50]] })) }),
    );
    expect(r.kind).toBe('increment');
  });

  it('follows the snap settings', () => {
    const r = snap(
      NO_WALLS,
      req(
        { x: 238, y: 3 },
        {
          reference: indexOf(layer(A_WALL)),
          settings: {
            endpoints: false,
            midpoints: true,
            faces: true,
            angles: true,
            increment: true,
            incrementIn: 0.5,
          },
        },
      ),
    );
    // The nearest point on line 101 (x = 240) is (240, 3), 2" away; on line 100 it is (238, 0), 3" away.
    expect(r).toEqual({ point: { x: 240, y: 3 }, kind: 'face', wallId: null });
  });

  it('the nearer of a wall and the reference wins the rank', () => {
    const wall = createWallSnapIndex([
      wallObj(ID.W1, { x: 243, y: 0 }, { x: 243, y: 120 }, { thicknessSide: 'center' }),
    ]);
    const ref = indexOf(layer(A_WALL));
    // From (241, 1): reference (240, 0) is 1.41", wall end (243, 0) is 2.24".
    expect(snap(wall, req({ x: 241, y: 1 }, { reference: ref }))).toEqual({
      point: { x: 240, y: 0 },
      kind: 'endpoint',
      wallId: null,
    });
    // From (242.5, 1): wall end (243, 0) is 1.12", reference (240, 0) is 2.69".
    expect(snap(wall, req({ x: 242.5, y: 1 }, { reference: ref }))).toEqual({
      point: { x: 243, y: 0 },
      kind: 'endpoint',
      wallId: ID.W1,
    });
  });

  it('a layer with Snap off is not snapped to, but is still hit', () => {
    const ix = indexOf(layer(A_WALL));
    ix.setLayerSnap('A-WALL', false);
    expect(snap(NO_WALLS, req({ x: 238, y: 3 }, { reference: ix })).kind).toBe('increment');
    expect(ix.hit({ x: 60, y: 3 }, 4)).toBe(true);
  });

  it('hits a line within the tolerance only', () => {
    const ix = indexOf(layer(A_WALL), { x: 10, y: 10 });
    expect(ix.hit({ x: 70, y: 13 }, 4)).toBe(true);
    expect(ix.hit({ x: 70, y: 15 }, 4)).toBe(false);
  });

  it('clear removes every layer', () => {
    const ix = indexOf(layer(A_WALL));
    ix.clear();
    expect(ix.layerCount()).toBe(0);
    expect(snap(NO_WALLS, req({ x: 238, y: 3 }, { reference: ix })).kind).toBe('increment');
  });

  it('finds long lines from any cell they cross', () => {
    // A 6000" line next to many short ones: the grid's cells are 6000 / 64 wide; the long line is in every one.
    const segs: Seg[] = [[0, 0, 6000, 0]];
    for (let k = 0; k < 50; k++) segs.push([k * 100, 500, k * 100 + 10, 500]);
    const ix = indexOf(layer(segs));
    expect(snap(NO_WALLS, req({ x: 4321, y: 2 }, { reference: ix }))).toEqual({
      point: { x: 4321, y: 0 },
      kind: 'face',
      wallId: null,
    });
  });
});
