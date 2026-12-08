// EZD-1406 (AC-EZD-1406-1 "A delta over tolerance turns amber and shows the notice"; S17 "Plan canvas: tap point",
// "drag point", "Measured value field", "Measurement readout", States "Within tolerance" / "Over tolerance";
// vault/build/assumptions/EZD-1406.md Settled "Tolerance value" (greater than turns amber), "Test numbers" (tolerance
// 1/8"; drawing 36", measured 36 1/4", delta +1/4": over; 36 1/8": within; deltas to 1/16"), "Readout label").
// The model is measure-test-model.ts: SB36's front corners (15, 24) and (51, 24) are 36" apart.
import { describe, expect, it } from 'vitest';
import {
  NO_POINTS,
  compare,
  dragPoint,
  drawingSpan,
  formatDelta,
  formatMeasure,
  measuredTarget,
  readMeasured,
  snapPoint,
  tapPoints,
} from './measure';
import { measureTargets } from './measure-targets';
import { M_B15, M_FLOOR, M_SB36, M_WALL, measureStored } from './measure-test-model';
import { parseObjects } from './plan/plan-drawing';

const targets = measureTargets(parseObjects(measureStored()))[M_FLOOR.toLowerCase()] ?? [];
const R = 2;

describe('EZD-1406 measure snaps', () => {
  it('a tap near a corner snaps to it, before a side middle or a side', () => {
    const p = snapPoint(targets, { x: 15.6, y: 23.3 }, R);
    expect(p.at).toEqual({ x: 15, y: 24 });
    // B15 and SB36 share the corner.
    expect(p.corners.sort()).toEqual([M_B15, M_SB36].sort());
  });

  it('with no corner in reach, a side middle; with none, the nearest point on a side', () => {
    expect(snapPoint(targets, { x: 33.5, y: 23 }, R).at).toEqual({ x: 33, y: 24 });
    const side = snapPoint(targets, { x: 100, y: -1 }, R);
    expect(side.at).toEqual({ x: 100, y: 0 });
    expect(side.on).toContain(M_WALL);
  });

  it('a tap with nothing in reach stays where it is, on nothing', () => {
    expect(snapPoint(targets, { x: 100, y: 80 }, R)).toEqual({ at: { x: 100, y: 80 }, corners: [], on: [] });
  });
});

describe('EZD-1406 two taps, a third starts over, a drag moves a point', () => {
  const a = snapPoint(targets, { x: 15, y: 24 }, R);
  const b = snapPoint(targets, { x: 51, y: 24 }, R);
  const two = tapPoints(tapPoints(NO_POINTS, a), b);

  it('A then B: the drawing value is the span, 36", on SB36', () => {
    expect(drawingSpan(two)).toBe(36);
    expect(measuredTarget(two)).toBe(M_SB36);
  });

  it('a third tap starts a new measurement at A', () => {
    const c = snapPoint(targets, { x: 100, y: 80 }, R);
    expect(tapPoints(two, c)).toEqual({ a: c, b: null });
  });

  it('dragging B to the far wall corner updates the span live and leaves SB36', () => {
    const moved = dragPoint(two, 'b', snapPoint(targets, { x: 144, y: 0 }, R));
    expect(drawingSpan(moved)).toBeCloseTo(Math.hypot(129, 24), 9);
    expect(measuredTarget(moved)).toBe(null);
  });

  it('two wall corners measure the wall', () => {
    const w = tapPoints(tapPoints(NO_POINTS, snapPoint(targets, { x: 0, y: -4.5 }, R)), snapPoint(targets, { x: 144, y: -4.5 }, R));
    expect(measuredTarget(w)).toBe(M_WALL);
    expect(drawingSpan(w)).toBe(144);
  });
});

describe('EZD-1406 AC-EZD-1406-1: measured against drawing at the 1/8" tolerance', () => {
  it('36 1/4" against 36" is +1/4", over: amber and the notice', () => {
    const measured = readMeasured('36 1/4"');
    expect(measured).toBe(36.25);
    const c = compare(36, measured as number, 0.125);
    expect(c.over).toBe(true);
    expect(formatDelta(c.delta)).toBe('+1/4"');
  });

  it('36 1/8" (a delta exactly at the tolerance) is within: neutral, no notice', () => {
    const c = compare(36, readMeasured('36 1/8') as number, 0.125);
    expect(c.over).toBe(false);
    expect(formatDelta(c.delta)).toBe('+1/8"');
  });

  it('short is compared the same way: 35 3/4" is −1/4", over', () => {
    const c = compare(36, readMeasured('35 3/4"') as number, 0.125);
    expect(c.over).toBe(true);
    expect(formatDelta(c.delta)).toBe('−1/4"');
  });

  it('a span with float noise still counts an exact 1/8" as within', () => {
    expect(compare(36.0000000001, 36.125, 0.125).over).toBe(false);
  });

  it('with nothing typed the tapped span stands: delta 0"', () => {
    expect(readMeasured('  ')).toBe(null);
    expect(formatDelta(compare(36, 36, 0.125).delta)).toBe('0"');
  });

  it('typed lengths follow Q-0561; 12 6 is refused', () => {
    expect(readMeasured("3'")).toBe(36);
    expect(readMeasured('36.25')).toBe(36.25);
    expect(readMeasured("12'-6\"")).toBe(150);
    expect(readMeasured('12 6')).toBe('refused');
  });
});

describe('EZD-1406 lengths to 1/16"', () => {
  it('below 4\' in inches, as the board: 36 1/4", 36", 1/8", 47 15/16"', () => {
    expect(formatMeasure(36.25)).toBe('36 1/4"');
    expect(formatMeasure(36)).toBe('36"');
    expect(formatMeasure(0.125)).toBe('1/8"');
    expect(formatMeasure(47.9375)).toBe('47 15/16"');
  });

  it("from 4' in feet and inches: 144\" is 12' 0\", 150 1/16\" is 12' 6 1/16\"", () => {
    expect(formatMeasure(48)).toBe("4' 0\"");
    expect(formatMeasure(144)).toBe("12' 0\"");
    expect(formatMeasure(150.0625)).toBe("12' 6 1/16\"");
  });
});
