// EZD-3154 (AC-EZD-3154-1, -2): the layout review of a scan read as drawn to scale. Expected numbers come from the
// acceptance criteria: 2 pixels per inch (0.5 in. per pixel); walls drawn 240 and 192 pixels, so 120 in. and 96 in.;
// a written 10'-6" (126 in.) on the 240-pixel wall against its measured 10'-0" (120 in.). The tolerance is the
// company's measurement tolerance while Not set, 1/2 in. (lib/imports/measurement-tolerance.ts).
import { describe, expect, it } from 'vitest';
import {
  layoutConfirmBlocked,
  parseLayoutFix,
  readTypedLength,
  layoutSummaryScale,
  solveLayoutReview,
  type LayoutItem,
  type LayoutScale,
} from './layout-review';
import { DEFAULT_MEASUREMENT_TOLERANCE_IN } from './measurement-tolerance';

const rect: LayoutItem[] = [
  { id: 'c1', type: 'layout_corner', x: 10, y: 10 },
  { id: 'c2', type: 'layout_corner', x: 250, y: 10 },
  { id: 'c3', type: 'layout_corner', x: 250, y: 202 },
  { id: 'c4', type: 'layout_corner', x: 10, y: 202 },
  { id: 'w1', type: 'layout_wall', number: 1, from: 'c1', to: 'c2' },
  { id: 'w2', type: 'layout_wall', number: 2, from: 'c2', to: 'c3' },
  { id: 'w3', type: 'layout_wall', number: 3, from: 'c3', to: 'c4' },
  { id: 'w4', type: 'layout_wall', number: 4, from: 'c4', to: 'c1' },
];
const written: LayoutItem[] = [
  ...rect,
  { id: 'd1', type: 'layout_dimension', text: `10'-6"`, inches: 126, measures: { wall: 'w1' } },
];
const scale: LayoutScale = { inchesPerPixel: 0.5, toleranceIn: DEFAULT_MEASUREMENT_TOLERANCE_IN };

describe('EZD-3154 layout review drawn to scale', () => {
  it('AC-EZD-3154-1: no written dimensions: 120 x 96 in., every wall measured, Confirm open', () => {
    const r = solveLayoutReview(rect, {}, scale);
    expect(r.solved.walls.map((w) => Math.round(w.lengthIn * 1e6) / 1e6)).toEqual([120, 96, 120, 96]);
    expect(r.solved.walls.map((w) => w.source)).toEqual(['measured', 'measured', 'measured', 'measured']);
    expect(r.unresolved).toEqual([]);
    expect(r.mismatches).toEqual([]);
    expect(layoutConfirmBlocked(r)).toBe(false);
  });

  it('a hand sketch of the same drawing still lists every wall as needing a length', () => {
    const r = solveLayoutReview(rect, {});
    expect(r.unresolved.map((u) => u.kind)).toEqual(Array(4).fill('missing_dimension'));
    expect(layoutConfirmBlocked(r)).toBe(true);
  });

  it('AC-EZD-3154-2: 10\'-6" written on the 240-pixel wall is listed with 10\'-0" measured and 126 in. is used', () => {
    const r = solveLayoutReview(written, {}, scale);
    expect(r.mismatches).toEqual([
      { kind: 'scale_mismatch', wall: 'w1', text: `10'-6"`, writtenIn: 126, measuredIn: 120, use: 'written' },
    ]);
    expect(r.solved.walls[0]!.lengthIn).toBe(126);
    // Listed for review, not blocking: the written one is used unless the user picks the other.
    expect(r.unresolved).toEqual([]);
    expect(layoutConfirmBlocked(r)).toBe(false);
  });

  it('AC-EZD-3154-2: after Use measured the wall is 120 in. and still listed, now using the measured value', () => {
    const r = solveLayoutReview(written, { w1: { deleted: false, fix: { use: 'measured' } } }, scale);
    expect(r.solved.walls[0]!.lengthIn).toBeCloseTo(120, 9);
    expect(r.solved.walls[0]!.source).toBe('measured');
    expect(r.mismatches.map((m) => m.use)).toEqual(['measured']);
    expect(r.unresolved).toEqual([]);
  });

  it('a length the user typed is not checked against the scale', () => {
    const typed = readTypedLength(`11'`);
    if (!typed.ok) throw new Error('typed');
    const r = solveLayoutReview(written, { w1: { deleted: false, fix: typed.fix } }, scale);
    expect(r.solved.walls[0]!.lengthIn).toBe(132);
    expect(r.mismatches).toEqual([]);
  });

  it('the measured pick is a wall fix read back from the saved row; not an opening fix', () => {
    expect(parseLayoutFix(rect[4]!, { use: 'measured' })).toEqual({ use: 'measured' });
    expect(parseLayoutFix(rect[4]!, { use: 'other' })).toBeNull();
    expect(
      parseLayoutFix(
        { id: 'o1', type: 'layout_opening', number: 1, kind: 'door', wall: 'w1', at: 0.5, widthText: null, widthIn: null },
        { use: 'measured' },
      ),
    ).toBeNull();
  });

  it('the session summary carries the scale; a hand sketch summary has none', () => {
    expect(layoutSummaryScale({ walls: 4, openings: 0, rooms: 0, scale: { inchesPerPixel: 0.5 } })).toBe(0.5);
    expect(layoutSummaryScale({ walls: 4, openings: 0, rooms: 0 })).toBeNull();
    expect(layoutSummaryScale({ scale: { inchesPerPixel: 0 } })).toBeNull();
    expect(layoutSummaryScale(null)).toBeNull();
  });
});
