// EZD-3151 (AC-EZD-3151-1..4): the layout solved from the written dimensions. Expected numbers come from the
// acceptance criteria (120 x 96 in., 80.0 SF; the L-shape's 8'; the door at 60 in.) and plain trigonometry.
import { describe, expect, it } from 'vitest';
import { polygonArea } from '../drawing/detail-hatch';
import { solveSketchLayout, type SketchSolveInput, type SolvedSketchLayout } from './solve-layout';

type Px = [string, number, number];
function loop(
  points: Px[],
  written: Record<string, [string, number]>,
  openings: SketchSolveInput['openings'] = [],
) {
  const walls = points.map((p, i) => ({
    id: `w${i + 1}`,
    from: p[0],
    to: points[(i + 1) % points.length]![0],
  }));
  return {
    corners: points.map(([id, x, y]) => ({ id, x, y })),
    walls,
    openings,
    dimensions: Object.entries(written).map(([wall, [text, inches]]) => ({
      text,
      inches,
      measures: { wall },
    })),
  } satisfies SketchSolveInput;
}
const wall = (s: SolvedSketchLayout, id: string) => s.walls.find((w) => w.id === id)!;
const angleDeg = (s: SolvedSketchLayout, id: string) => {
  const w = wall(s, id);
  return (Math.atan2(w.to.y - w.from.y, w.to.x - w.from.x) * 180) / Math.PI;
};

// A rectangle whose 10' top is drawn 100 px and its 8' right side 150 px, slightly off square.
const rectangle = loop(
  [
    ['a', 0, 0],
    ['b', 100, 3],
    ['c', 98, 150],
    ['d', 2, 151],
  ],
  { w1: ["10'", 120], w2: ["8'", 96] },
  [{ kind: 'door', wall: 'w1', at: 0.5, widthText: null, widthIn: null }],
);

describe('EZD-3151 solveSketchLayout', () => {
  it('AC-EZD-3151-1: written lengths win over drawn ones and the loop computes the rest', () => {
    const s = solveSketchLayout(rectangle);
    expect(s.walls.map((w) => w.source)).toEqual(['written', 'written', 'computed', 'computed']);
    expect(s.unresolved).toEqual([]);
    expect(wall(s, 'w1').lengthIn).toBe(120);
    expect(wall(s, 'w2').lengthIn).toBe(96);
    expect(wall(s, 'w3').lengthIn).toBeCloseTo(120, 9);
    expect(wall(s, 'w4').lengthIn).toBeCloseTo(96, 9);
    // Squared: the top runs along x, the side straight down (y up in the plan).
    expect(angleDeg(s, 'w1')).toBe(0);
    expect(angleDeg(s, 'w2')).toBe(-90);
    const xs = s.corners.map((c) => c.at.x);
    const ys = s.corners.map((c) => c.at.y);
    expect(Math.max(...xs) - Math.min(...xs)).toBeCloseTo(120, 9);
    expect(Math.max(...ys) - Math.min(...ys)).toBeCloseTo(96, 9);
    const sf = Math.abs(polygonArea(s.corners.map((c) => c.at))) / 144;
    expect(sf.toFixed(1)).toBe('80.0');
    // The last wall ends where the first starts: the room closes.
    expect(wall(s, 'w4').to.x).toBeCloseTo(wall(s, 'w1').from.x, 9);
    expect(wall(s, 'w4').to.y).toBeCloseTo(wall(s, 'w1').from.y, 9);
  });

  it("AC-EZD-3151-2: an L-shape with five written sides computes the sixth as 8'", () => {
    const s = solveSketchLayout(
      loop(
        [
          ['p0', 0, 200],
          ['p1', 150, 200],
          ['p2', 150, 140],
          ['p3', 60, 140],
          ['p4', 60, 80],
          ['p5', 0, 80],
        ],
        { w1: ["10'", 120], w2: ["4'", 48], w3: ["6'", 72], w4: ["4'", 48], w5: ["4'", 48] },
      ),
    );
    expect(wall(s, 'w6').source).toBe('computed');
    expect(wall(s, 'w6').lengthIn).toBeCloseTo(96, 9);
    expect(s.unresolved).toEqual([]);
  });

  it("AC-EZD-3151-3: opposite sides written 10' and 9' are one conflict naming both; no length changes", () => {
    const s = solveSketchLayout(
      loop(
        [
          ['a', 0, 0],
          ['b', 100, 0],
          ['c', 100, 80],
          ['d', 0, 80],
        ],
        { w1: ["10'", 120], w3: ["9'", 108] },
      ),
    );
    const conflicts = s.unresolved.filter((u) => u.kind === 'conflict');
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0]).toEqual({
      kind: 'conflict',
      walls: ['w1', 'w3'],
      dimensions: ["10'", "9'"],
    });
    expect(wall(s, 'w1').lengthIn).toBe(120);
    expect(wall(s, 'w3').lengthIn).toBe(108);
  });

  it('AC-EZD-3151-3: a wall drawn at 30 degrees keeps its angle', () => {
    // a -> c rises at 30 degrees, c -> b drops straight down, b -> a is the written 10' base.
    const s = solveSketchLayout(
      loop(
        [
          ['a', 0, 100],
          ['c', 100 * Math.sqrt(3), 0],
          ['b', 100 * Math.sqrt(3), 100],
        ],
        { w3: ["10'", 120] },
      ),
    );
    expect(angleDeg(s, 'w1')).toBeCloseTo(30, 9);
    expect(wall(s, 'w1').source).toBe('computed');
    expect(wall(s, 'w1').lengthIn).toBeCloseTo(120 / Math.cos(Math.PI / 6), 9);
    expect(wall(s, 'w2').lengthIn).toBeCloseTo(120 * Math.tan(Math.PI / 6), 9);
    expect(s.unresolved).toEqual([]);
  });

  it('AC-EZD-3151-3: a wall the loop cannot fix is estimated at the median scale and listed missing', () => {
    // Bottom written 10' over 100 px (1.2 in./px). The top is fixed by the loop; the two sides are not.
    const s = solveSketchLayout(
      loop(
        [
          ['a', 0, 50],
          ['b', 100, 50],
          ['c', 100, 0],
          ['d', 0, 0],
        ],
        { w1: ["10'", 120] },
      ),
    );
    expect(wall(s, 'w3').source).toBe('computed');
    expect(wall(s, 'w3').lengthIn).toBeCloseTo(120, 9);
    expect(wall(s, 'w2').source).toBe('estimated');
    expect(wall(s, 'w4').source).toBe('estimated');
    expect(wall(s, 'w2').lengthIn).toBeCloseTo(60, 9);
    expect(wall(s, 'w4').lengthIn).toBeCloseTo(60, 9);
    expect(s.unresolved).toEqual([
      { kind: 'missing_dimension', wall: 'w2' },
      { kind: 'missing_dimension', wall: 'w4' },
    ]);
  });

  it('AC-EZD-3151-3: an open wall uses the median inches-per-pixel of the written walls', () => {
    // Written ratios 1.2 (10' over 100 px), 0.8 (8' over 120 px) and 1.5 (5' over 40 px): the median is 1.2.
    const s = solveSketchLayout({
      corners: [
        { id: 'a', x: 0, y: 0 },
        { id: 'b', x: 100, y: 0 },
        { id: 'c', x: 100, y: 120 },
        { id: 'd', x: 140, y: 120 },
        { id: 'e', x: 140, y: 170 },
      ],
      walls: [
        { id: 'w1', from: 'a', to: 'b' },
        { id: 'w2', from: 'b', to: 'c' },
        { id: 'w3', from: 'c', to: 'd' },
        { id: 'w4', from: 'd', to: 'e' },
      ],
      openings: [],
      dimensions: [
        { text: "10'", inches: 120, measures: { wall: 'w1' } },
        { text: "8'", inches: 96, measures: { from: 'c', to: 'b' } },
        { text: "5'", inches: 60, measures: { wall: 'w3' } },
      ],
    });
    expect(s.inchesPerPixel).toBeCloseTo(1.2, 9);
    expect(wall(s, 'w2').source).toBe('written');
    expect(wall(s, 'w4').source).toBe('estimated');
    expect(wall(s, 'w4').lengthIn).toBeCloseTo(60, 9);
    expect(s.unresolved).toEqual([{ kind: 'missing_dimension', wall: 'w4' }]);
  });

  it('lists two different written lengths on one wall as a conflict and keeps the first', () => {
    const input = loop(
      [
        ['a', 0, 0],
        ['b', 100, 0],
        ['c', 100, 80],
        ['d', 0, 80],
      ],
      { w1: ["10'", 120], w2: ["8'", 96] },
    );
    input.dimensions.push({ text: "11'", inches: 132, measures: { wall: 'w1' } });
    const s = solveSketchLayout(input);
    expect(wall(s, 'w1').lengthIn).toBe(120);
    expect(s.unresolved).toEqual([{ kind: 'conflict', walls: ['w1'], dimensions: ["10'", "11'"] }]);
  });

  it('lists a dimension between corners no wall joins as unplaced', () => {
    const input = loop(
      [
        ['a', 0, 0],
        ['b', 100, 0],
        ['c', 100, 80],
        ['d', 0, 80],
      ],
      { w1: ["10'", 120], w2: ["8'", 96] },
    );
    const s = solveSketchLayout({
      ...input,
      dimensions: [
        ...input.dimensions,
        { text: "12'", inches: 144, measures: { from: 'a', to: 'c' } },
      ],
    });
    expect(s.unresolved).toEqual([{ kind: 'unplaced_dimension', dimension: "12'" }]);
  });

  it('AC-EZD-3151-4: a door at the middle of the 120 in. wall is centered at 60 in., and output repeats', () => {
    const s = solveSketchLayout(rectangle);
    expect(s.openings).toEqual([
      { kind: 'door', wall: 'w1', at: 0.5, centerIn: 60, widthText: null, widthIn: null },
    ]);
    expect(solveSketchLayout(rectangle)).toEqual(s);
    expect(solveSketchLayout(structuredClone(rectangle))).toEqual(s);
  });
});
