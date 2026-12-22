// EZD-3154 (AC-EZD-3154-1, -2): a scan drawn to scale. Expected numbers come from the acceptance criteria: a
// calibration of 2 pixels per inch (0.5 in. per pixel), walls drawn 240 and 192 pixels long, so 240 / 2 = 120 in. and
// 192 / 2 = 96 in.; a written 10'-6" (126 in.) on the 240-pixel wall differs from its measured 10'-0" (120 in.).
import { describe, expect, it } from 'vitest';
import { solveSketchLayout, type SketchSolveInput, type SolvedSketchLayout } from './solve-layout';

// A rectangle drawn 240 px wide and 192 px tall, from the image's top-left (y down).
const corners = [
  { id: 'a', x: 100, y: 100 },
  { id: 'b', x: 340, y: 100 },
  { id: 'c', x: 340, y: 292 },
  { id: 'd', x: 100, y: 292 },
];
const walls = [
  { id: 'w1', from: 'a', to: 'b' },
  { id: 'w2', from: 'b', to: 'c' },
  { id: 'w3', from: 'c', to: 'd' },
  { id: 'w4', from: 'd', to: 'a' },
];
const scale = { inchesPerPixel: 1 / 2, toleranceIn: 0.5 };
const plain: SketchSolveInput = { corners, walls, openings: [], dimensions: [] };
const written: SketchSolveInput = {
  ...plain,
  dimensions: [{ text: `10'-6"`, inches: 126, measures: { wall: 'w1' } }],
};
const wall = (s: SolvedSketchLayout, id: string) => s.walls.find((w) => w.id === id)!;

describe('EZD-3154 solveSketchLayout on a scan drawn to scale', () => {
  it('AC-EZD-3154-1: no written dimensions solves to 120 x 96 in., every wall measured, nothing unresolved', () => {
    const s = solveSketchLayout({ ...plain, scale });
    expect(wall(s, 'w1').lengthIn).toBeCloseTo(120, 9);
    expect(wall(s, 'w2').lengthIn).toBeCloseTo(96, 9);
    expect(wall(s, 'w3').lengthIn).toBeCloseTo(120, 9);
    expect(wall(s, 'w4').lengthIn).toBeCloseTo(96, 9);
    expect(s.walls.map((w) => w.source)).toEqual(['measured', 'measured', 'measured', 'measured']);
    expect(s.unresolved).toEqual([]);
    expect(s.inchesPerPixel).toBe(0.5);
    // The room closes: the last wall ends at the first corner.
    expect(wall(s, 'w4').to.x).toBeCloseTo(wall(s, 'w1').from.x, 9);
    expect(wall(s, 'w4').to.y).toBeCloseTo(wall(s, 'w1').from.y, 9);
  });

  it('the same sketch without a scale is a hand sketch: every wall still needs a length', () => {
    const s = solveSketchLayout(plain);
    expect(s.walls.every((w) => w.source === 'estimated')).toBe(true);
    expect(s.unresolved.filter((u) => u.kind === 'missing_dimension')).toHaveLength(4);
  });

  it('AC-EZD-3154-2: a written 10\'-6" on the 240-pixel wall is listed with both values and 126 in. is used', () => {
    const s = solveSketchLayout({ ...written, scale });
    expect(s.unresolved).toEqual([
      { kind: 'scale_mismatch', wall: 'w1', text: `10'-6"`, writtenIn: 126, measuredIn: 120, use: 'written' },
    ]);
    expect(wall(s, 'w1').lengthIn).toBe(126);
    expect(wall(s, 'w1').source).toBe('written');
    expect(wall(s, 'w1').dimension).toBe(`10'-6"`);
  });

  it('AC-EZD-3154-2: once the user picks the measured value the wall is 120 in., marked measured', () => {
    const s = solveSketchLayout({ ...written, scale: { ...scale, useMeasured: ['w1'] } });
    expect(wall(s, 'w1').lengthIn).toBeCloseTo(120, 9);
    expect(wall(s, 'w1').source).toBe('measured');
    expect(wall(s, 'w1').dimension).toBeNull();
    expect(s.unresolved).toEqual([
      { kind: 'scale_mismatch', wall: 'w1', text: `10'-6"`, writtenIn: 126, measuredIn: 120, use: 'measured' },
    ]);
  });

  it('a written length within the tolerance of its scaled drawn length is not listed', () => {
    const s = solveSketchLayout({
      ...plain,
      dimensions: [{ text: `10' 1/2"`, inches: 120.5, measures: { wall: 'w1' } }],
      scale,
    });
    expect(s.unresolved).toEqual([]);
    expect(wall(s, 'w1').lengthIn).toBe(120.5);
  });

  it('a written length just over the tolerance is listed', () => {
    const s = solveSketchLayout({
      ...plain,
      dimensions: [{ text: `10' 9/16"`, inches: 120 + 9 / 16, measures: { wall: 'w1' } }],
      scale,
    });
    expect(s.unresolved.map((u) => u.kind)).toEqual(['scale_mismatch']);
  });
});
