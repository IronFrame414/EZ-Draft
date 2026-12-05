// EZD-912 (Q-0786; vault/build/assumptions/EZD-912.md Settled "The gray copy of the architect's linework": reference
// lines within 24 in. of the section line on each side and along its length, a bubble's within its circle; Open row
// "Where the strip sits": detail x along the cut from its first point, y = offset to its left − 24). Expected values
// are worked by hand from those rules.
import { describe, expect, it } from 'vitest';
import { createReferenceSnapIndex, referenceSegmentGrid, type ReferenceSnapLayer } from '../snap';
import {
  REFERENCE_COPY_REACH_IN,
  bubbleCopyBox,
  bubbleReferenceCopy,
  bubbleReferenceTexts,
  referenceTextsOf,
  sectionReferenceTexts,
  shownReferenceLayers,
  referenceSegmentsIn,
  sectionCopyBox,
  sectionReferenceCopy,
} from './reference-copy';

const close = (got: number[], want: number[]) => {
  expect(got).toHaveLength(want.length);
  got.forEach((v, i) => expect(v).toBeCloseTo(want[i]!, 9));
};

describe('EZD-912 sectionReferenceCopy', () => {
  const east = { a: { x: 0, y: 0 }, b: { x: 100, y: 0 } };

  it('reaches 24 in.', () => {
    expect(REFERENCE_COPY_REACH_IN).toBe(24);
  });

  it('keeps a line 12 in. to the left, cut to the line length, at y = 12 − 24', () => {
    close(sectionReferenceCopy(east, [-50, 12, 150, 12]), [0, -12, 100, -12]);
  });

  it('keeps a line 12 in. to the right at y = −12 − 24', () => {
    close(sectionReferenceCopy(east, [10, -12, 90, -12]), [10, -36, 90, -36]);
  });

  it('drops a line 30 in. away on either side', () => {
    expect(sectionReferenceCopy(east, [0, 30, 100, 30, 0, -30, 100, -30])).toEqual([]);
  });

  it('cuts a crossing line at 24 in. on each side', () => {
    close(sectionReferenceCopy(east, [50, -100, 50, 100]), [50, -48, 50, 0]);
  });

  it('drops a line past the ends of the section line', () => {
    expect(sectionReferenceCopy(east, [-30, -10, -1, 10, 101, 0, 130, 5])).toEqual([]);
  });

  it('turns with the line: north, a line 10 in. to the west is 10 in. to its left', () => {
    const north = { a: { x: 5, y: 0 }, b: { x: 5, y: 100 } };
    close(sectionReferenceCopy(north, [-5, 20, -5, 60]), [20, -14, 60, -14]);
  });

  it('keeps nothing for a line of no length', () => {
    expect(sectionReferenceCopy({ a: { x: 1, y: 1 }, b: { x: 1, y: 1 } }, [0, 0, 2, 2])).toEqual([]);
  });

  it('asks for the box around the band', () => {
    expect(sectionCopyBox(east)).toEqual({ minX: -24, minY: -24, maxX: 124, maxY: 24 });
  });
});

describe('EZD-912 bubbleReferenceCopy', () => {
  it('keeps the part inside the circle, about its centre', () => {
    close(bubbleReferenceCopy({ x: 100, y: 50 }, 10, [80, 50, 120, 50]), [-10, 0, 10, 0]);
  });

  it('keeps a line wholly inside as it is', () => {
    close(bubbleReferenceCopy({ x: 0, y: 0 }, 10, [-3, -4, 3, 4]), [-3, -4, 3, 4]);
  });

  it('drops a line outside the circle', () => {
    expect(bubbleReferenceCopy({ x: 0, y: 0 }, 10, [-20, 15, 20, 15])).toEqual([]);
  });

  it('asks for the box around the circle', () => {
    expect(bubbleCopyBox({ x: 1, y: 2 }, 3)).toEqual({ minX: -2, minY: -1, maxX: 4, maxY: 5 });
  });
});

describe('EZD-912 referenceSegmentsIn over ReferenceSnapIndex.shownLayers', () => {
  // Two lines in the layer's own inches: one from (0, 0) to (10, 0) and one far away, at (100, 100)-(110, 100).
  const layer = (): ReferenceSnapLayer => {
    const lines = Float32Array.from([0, 0, 0, 10, 0, 0, 100, 100, 0, 110, 100, 0]);
    return {
      lines,
      segments: 2,
      straight: Uint8Array.from([1, 1]),
      segmentGrid: referenceSegmentGrid(lines, 2),
      points: new Float32Array(0),
      pointGrid: { originX: 0, originY: 0, cellSize: 1, cols: 0, rows: 0 },
      pointCells: new Uint32Array(1),
    };
  };

  it('answers the shown lines in the box, in plan inches (origin added)', () => {
    const index = createReferenceSnapIndex();
    index.setOrigin({ x: 5, y: 5 });
    index.addLayer('A-WALL', layer());
    expect(referenceSegmentsIn(shownReferenceLayers(index.shownLayers!()), { minX: 0, minY: 0, maxX: 20, maxY: 20 })).toEqual([
      5, 5, 15, 5,
    ]);
  });

  it('answers nothing from a hidden layer', () => {
    const index = createReferenceSnapIndex();
    index.addLayer('A-WALL', layer());
    index.setLayerShown('A-WALL', false);
    expect(
      referenceSegmentsIn(shownReferenceLayers(index.shownLayers!()), { minX: -1, minY: -1, maxX: 200, maxY: 200 }),
    ).toEqual([]);
  });
});

// Settled "Text and hatches are kept as lines and text". A text's middle is half its width along its baseline and
// 0.35 em above it; a text is kept whole when its middle is inside.
describe('EZD-912 reference text', () => {
  it('finds each text\'s middle, with the origin added', () => {
    const got = referenceTextsOf({
      origin: { x: 100, y: 0 },
      layers: [
        {
          texts: [
            { x: 50, y: 10, em: 4, rot: 0, width: 9.6, text: 'NOTE' },
            // Turned 90°: along is +y, up is −x.
            { x: 0, y: 0, em: 10, rot: Math.PI / 2, width: 20, text: 'UP' },
          ],
        },
        {},
      ],
    });
    expect(got).toHaveLength(2);
    expect(got[0]).toMatchObject({ text: 'NOTE', height: 4 });
    expect(got[0]!.x).toBeCloseTo(154.8, 9);
    expect(got[0]!.y).toBeCloseTo(11.4, 9);
    expect(got[0]!.rotationDeg).toBeCloseTo(0, 9);
    expect(got[1]!.x).toBeCloseTo(96.5, 9);
    expect(got[1]!.y).toBeCloseTo(10, 9);
    expect(got[1]!.rotationDeg).toBeCloseTo(90, 9);
  });

  const t = (x: number, y: number, rotationDeg = 0) => ({ x, y, rotationDeg, height: 4, text: 'T' });

  it('keeps text in the band of a section line, in detail inches, turned with the cut', () => {
    const north = { a: { x: 5, y: 0 }, b: { x: 5, y: 100 } };
    // 10" west of a north cut is 10" to its left: y = 10 − 24; 20" along; the cut's 90° comes off the turn.
    const got = sectionReferenceTexts(north, [t(-5, 20), t(40, 20), t(5, 120), t(5, 50, 90)]);
    expect(got).toHaveLength(2);
    expect(got[0]!.x).toBeCloseTo(20, 9);
    expect(got[0]!.y).toBeCloseTo(-14, 9);
    expect(got[0]!.rotationDeg).toBeCloseTo(-90, 9);
    expect(got[1]!.x).toBeCloseTo(50, 9);
    expect(got[1]!.y).toBeCloseTo(-24, 9);
    expect(got[1]!.rotationDeg).toBeCloseTo(0, 9);
  });

  it('keeps text inside a bubble, about its centre', () => {
    const got = bubbleReferenceTexts({ x: 100, y: 50 }, 10, [t(103, 46, 30), t(120, 50)]);
    expect(got).toEqual([{ x: 3, y: -4, rotationDeg: 30, height: 4, text: 'T' }]);
  });
});
