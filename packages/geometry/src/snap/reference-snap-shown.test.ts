// EZD-904 (S11 "Layer eye icon"; AC-EZD-904-1 "removes it from the canvas"; S11 Decisions 7 "Snap on/off"): a hidden
// reference layer neither snaps nor is hit by a click (so it raises no read-only notice), and stays hidden when the
// index is cleared and the layer added again (a layout switch). The line is the fixture's A-WALL line 100 (0,0)-(240,0)
// (scripts/fixtures/generate-architect.mjs); the expected points are worked by hand from it.
import { describe, expect, it } from 'vitest';
import {
  createReferenceSnapIndex,
  referenceSegmentGrid,
  type ReferenceSnapLayer,
} from './reference-snap';

function wallLayer(): ReferenceSnapLayer {
  const lines = new Float32Array([0, 0, 0, 240, 0, 0]);
  return {
    lines,
    segments: 1,
    straight: new Uint8Array([1]),
    segmentGrid: referenceSegmentGrid(lines, 1),
    points: new Float32Array([0, 0, 240, 0]),
    pointGrid: { originX: -10000, originY: -10000, cellSize: 20000, cols: 1, rows: 1 },
    pointCells: new Uint32Array([0, 2]),
  };
}

const ALL = { endpoints: true, midpoints: true, faces: true };

describe('EZD-904 a hidden reference layer', () => {
  it('neither snaps nor is hit; shown again it does both', () => {
    const ix = createReferenceSnapIndex();
    ix.setOrigin({ x: 0, y: 0 });
    ix.addLayer('A-WALL', wallLayer());
    // (238, 3) is 3.61" from the end (240, 0); the line passes 3" below it.
    expect(ix.candidates({ x: 238, y: 3 }, 10, ALL).endpoint?.point).toEqual({ x: 240, y: 0 });
    expect(ix.hit({ x: 120, y: 1 }, 2)).toBe(true);

    ix.setLayerShown('A-WALL', false);
    expect(ix.candidates({ x: 238, y: 3 }, 10, ALL)).toEqual({
      endpoint: null,
      midpoint: null,
      nearest: null,
    });
    expect(ix.hit({ x: 120, y: 1 }, 2)).toBe(false);

    ix.setLayerShown('A-WALL', true);
    expect(ix.candidates({ x: 121, y: 2 }, 10, ALL).midpoint?.point).toEqual({ x: 120, y: 0 });
    expect(ix.hit({ x: 120, y: 1 }, 2)).toBe(true);
  });

  it('stays hidden when the index is cleared and the layer added again', () => {
    const ix = createReferenceSnapIndex();
    ix.setLayerShown('A-WALL', false);
    ix.addLayer('A-WALL', wallLayer());
    expect(ix.hit({ x: 120, y: 1 }, 2)).toBe(false);
    ix.clear();
    ix.addLayer('A-WALL', wallLayer());
    expect(ix.hit({ x: 120, y: 1 }, 2)).toBe(false);
    ix.setLayerShown('A-WALL', true);
    expect(ix.hit({ x: 120, y: 1 }, 2)).toBe(true);
  });

  it('snap off keeps the layer hit by a click but gives no snap (Decisions 7)', () => {
    const ix = createReferenceSnapIndex();
    ix.addLayer('A-WALL', wallLayer());
    ix.setLayerSnap('A-WALL', false);
    expect(ix.candidates({ x: 238, y: 3 }, 10, ALL).endpoint).toBeNull();
    expect(ix.hit({ x: 120, y: 1 }, 2)).toBe(true);
  });
});
