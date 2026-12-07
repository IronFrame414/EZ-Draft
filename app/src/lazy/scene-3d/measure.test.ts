// EZD-1012 (AC-EZD-1012-1 "A measured wall length matches the plan"; vault/build/assumptions/EZD-1012.md Settled
// "Wall 12' 6" end to end reads 12' 6", as on Plan" and "snaps to mesh vertices and edges"; 04 Tool rail Measure): the
// 3D Measure tool's steps, its readout and its snaps. Expected numbers are the AC's 12' 6" wall (150") and the plan's
// snap radius (SNAP_CAPTURE_PX, 10 px).
import { describe, expect, it, vi } from 'vitest';
import {
  createMeasureTool3d,
  initialMeasure3d,
  measureText3d,
  nearestOnSegmentToRay,
  reduceMeasure3d,
  snapMeasurePoint,
  type Xyz,
} from './measure';

describe('EZD-1012 reduceMeasure3d', () => {
  const a: Xyz = [0, 0, 96];
  const b: Xyz = [150, 0, 96];
  it('press sets the first point, move stretches, press fixes, a third press starts again', () => {
    let s = reduceMeasure3d(initialMeasure3d(), { type: 'press', at: a }).state;
    expect(s).toEqual({ from: a, to: a, fixed: false });
    s = reduceMeasure3d(s, { type: 'move', at: [10, 0, 96] }).state;
    expect(s.to).toEqual([10, 0, 96]);
    s = reduceMeasure3d(s, { type: 'press', at: b }).state;
    expect(s).toEqual({ from: a, to: b, fixed: true });
    // A move after the fix leaves it.
    expect(reduceMeasure3d(s, { type: 'move', at: [1, 1, 1] }).state).toBe(s);
    s = reduceMeasure3d(s, { type: 'press', at: [5, 5, 5] }).state;
    expect(s).toEqual({ from: [5, 5, 5], to: [5, 5, 5], fixed: false });
  });
  it('Esc drops a measure; with none it ends the tool', () => {
    const s = reduceMeasure3d(initialMeasure3d(), { type: 'press', at: a }).state;
    expect(reduceMeasure3d(s, { type: 'escape' })).toEqual({ state: initialMeasure3d(), exit: false });
    expect(reduceMeasure3d(initialMeasure3d(), { type: 'escape' }).exit).toBe(true);
  });
});

describe('EZD-1012 measureText3d', () => {
  it("a 12' 6\" wall end to end reads 12' 6\", as on Plan (AC-EZD-1012-1)", () => {
    expect(measureText3d([0, 0, 96], [150, 0, 96])).toBe('12\' 6"');
    expect(measureText3d([0, 0, 0], [150, 0, 0])).toBe('12\' 6"');
  });
  it('is the straight 3D distance: 90" across and 120" up is 150", 12\' 6" (03g example 7)', () => {
    expect(measureText3d([0, 0, 0], [90, 0, 120])).toBe('12\' 6"');
  });
});

describe('EZD-1012 snapMeasurePoint', () => {
  // A top view: world x, y map to screen px 1:1 from the origin; z does not show.
  const toScreen = (p: Xyz) => ({ x: p[0], y: p[1] });
  const down = (x: number, y: number) => ({ origin: [x, y, 500] as Xyz, dir: [0, 0, -1] as Xyz });
  // The top rim of a wall 150 long, 4.5 thick, at z 96, and its two foot corners straight below.
  const edges = [
    0, 0, 96, 150, 0, 96,
    150, 0, 96, 150, 4.5, 96,
    150, 4.5, 96, 0, 4.5, 96,
    0, 4.5, 96, 0, 0, 96,
    0, 0, 0, 0, 0, 96,
  ];

  it('a corner within 10 px wins over the edge it lies on', () => {
    const s = snapMeasurePoint({ hit: [2, 2, 96], edges, cursor: { x: 2, y: 2 }, ray: down(2, 2), toScreen });
    expect(s).toEqual({ point: [0, 0, 96], kind: 'vertex' });
  });
  it('a corner and the foot below it on one pixel: the one nearer the surface hit', () => {
    const s = snapMeasurePoint({ hit: [1, 1, 96], edges, cursor: { x: 1, y: 1 }, ray: down(1, 1), toScreen });
    expect(s.point).toEqual([0, 0, 96]);
  });
  it('away from the corners, the nearest point on an edge within 10 px', () => {
    const s = snapMeasurePoint({ hit: [75, 2, 96], edges, cursor: { x: 75, y: 2 }, ray: down(75, 2), toScreen });
    expect(s.kind).toBe('edge');
    expect(s.point[0]).toBeCloseTo(75, 9);
    expect(s.point[1]).toBeCloseTo(0, 9);
    expect(s.point[2]).toBeCloseTo(96, 9);
  });
  it('nothing within 10 px: the surface point hit', () => {
    const hit: Xyz = [75, 2, 96];
    const s = snapMeasurePoint({ hit, edges, cursor: { x: 75, y: 2 }, ray: down(75, 2), toScreen, radius: 1 });
    expect(s).toEqual({ point: hit, kind: 'face' });
  });
  it('a point 11 px from every edge is not snapped', () => {
    const far = [0, 0, 96, 150, 0, 96];
    const hit: Xyz = [75, 11, 96];
    const s = snapMeasurePoint({ hit, edges: far, cursor: { x: 75, y: 11 }, ray: down(75, 11), toScreen });
    expect(s.kind).toBe('face');
  });
  it('nearestOnSegmentToRay clamps to the segment', () => {
    expect(nearestOnSegmentToRay([0, 0, 0], [10, 0, 0], [20, 0, 5], [0, 0, -1])).toEqual([10, 0, 0]);
  });
});

describe('EZD-1012 createMeasureTool3d', () => {
  it('only measures while on; set(false) drops the measure; Esc twice ends the tool', () => {
    const tool = createMeasureTool3d();
    const heard = vi.fn();
    tool.subscribe(heard);
    tool.press({ point: [0, 0, 0], kind: 'vertex' });
    expect(tool.state().from).toBeNull();
    expect(tool.escape()).toBe(false);
    tool.set(true);
    tool.press({ point: [0, 0, 96], kind: 'vertex' });
    tool.move({ point: [100, 0, 96], kind: 'edge' });
    tool.press({ point: [150, 0, 96], kind: 'vertex' });
    expect(tool.state()).toEqual({ from: [0, 0, 96], to: [150, 0, 96], fixed: true });
    expect(tool.escape()).toBe(true);
    expect(tool.on()).toBe(true);
    expect(tool.state().from).toBeNull();
    expect(tool.escape()).toBe(true);
    expect(tool.on()).toBe(false);
    expect(heard).toHaveBeenCalled();
  });
});
