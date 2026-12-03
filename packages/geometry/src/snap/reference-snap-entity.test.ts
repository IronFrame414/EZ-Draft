// EZD-907 (S11 Tool: Pick; vault/build/assumptions/EZD-907.md Settled "Delete and edit": "Pick on a reference entity only
// highlights it and shows {layer} · {type}"): the reference index finds the shown entity nearest a click, with its
// layer, its DXF type code and all of its segments. Lines are the fixture architect DXF's A-WALL lines 100 (0,0)-(240,0)
// and 101 (240,0)-(240,180) (scripts/fixtures/generate-architect.mjs), here as two LINE entities, and a two-segment
// LWPOLYLINE on A-DOOR; every expected value is worked by hand from those coordinates. Type codes are the converter's
// (LINE 1, LWPOLYLINE 5).
import { describe, expect, it } from 'vitest';
import {
  createReferenceSnapIndex,
  referenceSegmentGrid,
  type ReferenceSnapLayer,
} from './reference-snap';

type Seg = [number, number, number, number];

function layer(segs: Seg[], entity?: number[], types?: number[]): ReferenceSnapLayer {
  const lines = new Float32Array(segs.length * 6);
  segs.forEach(([x0, y0, x1, y1], i) => lines.set([x0, y0, 0, x1, y1, 0], i * 6));
  return {
    lines,
    segments: segs.length,
    straight: new Uint8Array(segs.length).fill(1),
    ...(entity ? { segmentEntity: Uint32Array.from(entity) } : {}),
    ...(types ? { entityTypes: Uint8Array.from(types) } : {}),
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
);
// A-DOOR: one LWPOLYLINE of two segments, (100, 40)-(130, 40)-(130, 70).
const DOOR = layer(
  [
    [100, 40, 130, 40],
    [130, 40, 130, 70],
  ],
  [0, 0],
  [5],
);

function index(origin = { x: 0, y: 0 }) {
  const ix = createReferenceSnapIndex();
  ix.setOrigin(origin);
  ix.addLayer('A-WALL', WALL);
  ix.addLayer('A-DOOR', DOOR);
  return ix;
}

describe('EZD-907 Pick on a reference entity', () => {
  it('finds the nearest line within the tolerance: its layer, type and segment', () => {
    // (120, 2) is 2" above line 100 and 38" from anything else.
    expect(index().entityAt({ x: 120, y: 2 }, 3.75)).toEqual({
      layer: 'A-WALL',
      type: 1,
      segments: [0, 0, 240, 0],
    });
    // (237, 90) is 3" from line 101.
    expect(index().entityAt({ x: 237, y: 90 }, 3.75)).toEqual({
      layer: 'A-WALL',
      type: 1,
      segments: [240, 0, 240, 180],
    });
  });

  it('a polyline comes back whole, with both its segments', () => {
    // (131, 60) is 1" from the polyline's second segment.
    expect(index().entityAt({ x: 131, y: 60 }, 3.75)).toEqual({
      layer: 'A-DOOR',
      type: 5,
      segments: [100, 40, 130, 40, 130, 40, 130, 70],
    });
  });

  it('nothing past the tolerance, and a hidden layer is not hit', () => {
    // (120, 5) is 5" from line 100: past 3.75".
    expect(index().entityAt({ x: 120, y: 5 }, 3.75)).toBeNull();
    const ix = index();
    ix.setLayerShown('A-DOOR', false);
    expect(ix.entityAt({ x: 131, y: 60 }, 3.75)).toBeNull();
  });

  it('works through the origin, and a layer without entity records gives the one segment and no type', () => {
    // With the origin at (1000, 500) line 100 runs (1000, 500)-(1240, 500).
    expect(index({ x: 1000, y: 500 }).entityAt({ x: 1120, y: 502 }, 3.75)).toEqual({
      layer: 'A-WALL',
      type: 1,
      segments: [1000, 500, 1240, 500],
    });
    const bare = createReferenceSnapIndex();
    bare.addLayer(
      'A-WALL',
      layer([
        [0, 0, 240, 0],
        [240, 0, 240, 180],
      ]),
    );
    expect(bare.entityAt({ x: 120, y: 2 }, 3.75)).toEqual({
      layer: 'A-WALL',
      type: null,
      segments: [0, 0, 240, 0],
    });
  });
});
