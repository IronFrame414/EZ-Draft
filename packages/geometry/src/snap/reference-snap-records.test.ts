// EZD-906 (S11 Tool: Convert "Click or box-select reference entities to convert"; vault/build/assumptions/EZD-906.md
// Settled "Convert tool": picks are identified by their record index in EZD-901a's layer buffer, on visible layers
// only, a box picking every entity inside it). Lines are the fixture architect DXF's A-WALL LINEs 100 (0,0)-(240,0)
// and 101 (240,0)-(240,180) (scripts/fixtures/generate-architect.mjs), records 0 and 1 of the layer, and an A-DOOR
// LWPOLYLINE of two segments whose record is 3 (records 0 to 2 standing for text and hatches, which have no linework).
// Every expected value is worked by hand from these coordinates.
import { describe, expect, it } from 'vitest';
import { referenceRecordsIn } from '../detail/reference-records';
import {
  createReferenceSnapIndex,
  referenceSegmentGrid,
  type ReferenceSnapIndex,
  type ReferenceSnapLayer,
} from './reference-snap';

const recordsIn = (ix: ReferenceSnapIndex, a: { x: number; y: number }, b: { x: number; y: number }) =>
  referenceRecordsIn(ix.shownLayers!(), a, b);

type Seg = [number, number, number, number];

function layer(
  segs: Seg[],
  entity: number[],
  types: number[],
  records?: number[],
): ReferenceSnapLayer {
  const lines = new Float32Array(segs.length * 6);
  segs.forEach(([x0, y0, x1, y1], i) => lines.set([x0, y0, 0, x1, y1, 0], i * 6));
  return {
    lines,
    segments: segs.length,
    straight: new Uint8Array(segs.length).fill(1),
    segmentEntity: Uint32Array.from(entity),
    entityTypes: Uint8Array.from(types),
    ...(records ? { entityRecord: Uint32Array.from(records) } : {}),
    segmentGrid: referenceSegmentGrid(lines, segs.length),
    points: new Float32Array(0),
    pointGrid: { originX: 0, originY: 0, cellSize: 1, cols: 0, rows: 0 },
    pointCells: new Uint32Array([0]),
  };
}

const WALL = layer(
  [
    [0, 0, 240, 0],
    [240, 0, 240, 180],
  ],
  [0, 1],
  [1, 1],
  [0, 1],
);
const DOOR = layer(
  [
    [100, 40, 130, 40],
    [130, 40, 130, 70],
  ],
  [0, 0],
  [5],
  [3],
);

function index(origin = { x: 0, y: 0 }) {
  const ix = createReferenceSnapIndex();
  ix.setOrigin(origin);
  ix.addLayer('A-WALL', WALL);
  ix.addLayer('A-DOOR', DOOR);
  return ix;
}

describe('EZD-906 reference records for the Convert tool', () => {
  it('a click hit carries the record index of its entity', () => {
    expect(index().entityAt({ x: 120, y: 2 }, 4)).toMatchObject({ layer: 'A-WALL', record: 0 });
    expect(index().entityAt({ x: 131, y: 55 }, 4)).toMatchObject({ layer: 'A-DOOR', record: 3 });
  });

  it('a box picks only entities wholly inside it, each once, with its segments', () => {
    // (90, 30) to (250, 80): the whole polyline; line 101 runs up to y 180 and line 100 lies outside.
    expect(recordsIn(index(), { x: 90, y: 30 }, { x: 250, y: 80 })).toEqual([
      { layer: 'A-DOOR', type: 5, record: 3, segments: [100, 40, 130, 40, 130, 40, 130, 70] },
    ]);
    // Corners in any order; (-1, -1) to (241, 181) holds all three.
    const all = recordsIn(index(), { x: 241, y: 181 }, { x: -1, y: -1 });
    expect(all.map((h) => [h.layer, h.record])).toEqual([
      ['A-WALL', 0],
      ['A-WALL', 1],
      ['A-DOOR', 3],
    ]);
  });

  it('works in the index inches: the origin is added back', () => {
    const ix = index({ x: 1000, y: 500 });
    expect(recordsIn(ix, { x: 990, y: 495 }, { x: 1250, y: 505 })).toEqual([
      { layer: 'A-WALL', type: 1, record: 0, segments: [1000, 500, 1240, 500] },
    ]);
  });

  it('a hidden layer is not picked, and a layer without record indexes gives nothing', () => {
    const ix = index();
    ix.setLayerShown('A-DOOR', false);
    expect(recordsIn(ix, { x: 90, y: 30 }, { x: 250, y: 80 })).toEqual([]);
    const bare = createReferenceSnapIndex();
    bare.addLayer('A-WALL', layer([[0, 0, 240, 0]], [0], [1]));
    expect(recordsIn(bare, { x: -1, y: -1 }, { x: 241, y: 1 })).toEqual([]);
    expect(bare.entityAt({ x: 120, y: 0 }, 1)).toEqual({
      layer: 'A-WALL',
      type: 1,
      segments: [0, 0, 240, 0],
    });
  });
});
