// EZD-3025 (2.5D build spec "Snapping"; AC-EZD-3025-1..3): a 1" grid, wall endpoints within 6" whatever the zoom,
// and angles within 8 degrees of the four square directions from the reference direction.
import { describe, expect, it } from 'vitest';
import { ID, wallObj } from '../walls/test-utils/fixtures';
import { createWallSnapIndex } from './wall-snap-index';
import {
  DEFAULT_SNAP_INCREMENT_IN,
  DEFAULT_SNAP_SETTINGS,
  SNAP_CAPTURE_DEG,
  SNAP_ENDPOINT_CAPTURE_IN,
  snap,
  type SnapRequest,
} from './snap';

type Pt = { x: number; y: number };
const deg = Math.PI / 180;
const center = { thicknessSide: 'center' as const };
// A wall from (0, 0) east to (120, 0).
const wall = wallObj(ID.W1, { x: 0, y: 0 }, { x: 120, y: 0 }, center);
const ix = () => createWallSnapIndex([wall]);
const none = () => createWallSnapIndex([]);
const ORIGIN = { x: 0, y: 0 };

const req = (cursor: Pt, o: Partial<SnapRequest> = {}): SnapRequest => ({
  cursor,
  pixelsPerInch: 1,
  anchor: null,
  referenceDirection: null,
  ...o,
});

const near = (p: Pt, x: number, y: number) => {
  expect(p.x).toBeCloseTo(x, 9);
  expect(p.y).toBeCloseTo(y, 9);
};

// Angles only, so the length is not rounded.
const ANGLES = {
  ...DEFAULT_SNAP_SETTINGS,
  endpoints: false,
  midpoints: false,
  faces: false,
  increment: false,
};

describe('EZD-3025 snap values', () => {
  it('the values are 6", 8 degrees and 1"', () => {
    expect(SNAP_ENDPOINT_CAPTURE_IN).toBe(6);
    expect(SNAP_CAPTURE_DEG).toBe(8);
    expect(DEFAULT_SNAP_INCREMENT_IN).toBe(1);
    expect(DEFAULT_SNAP_SETTINGS.incrementIn).toBe(1);
  });

  // AC-EZD-3025-1. Points 5" and 7" past the wall's west end along its line, at 2 and 8 pixels per inch: there 10
  // pixels are 5" and 1.25", so the 7" point is out of every face and midpoint reach too. At 2 px/in the 5" point is
  // 10 px out; at 8 px/in it is 40 px out, which the old 10-pixel capture would have missed.
  it('a point 5" from a wall endpoint snaps to it and one 7" away does not, at two zoom levels', () => {
    for (const ppi of [2, 8]) {
      const in5 = snap(ix(), req({ x: -5, y: 0 }, { pixelsPerInch: ppi }));
      expect(in5).toEqual({ point: { x: 0, y: 0 }, kind: 'endpoint', wallId: ID.W1 });
      const out7 = snap(ix(), req({ x: -7, y: 0 }, { pixelsPerInch: ppi }));
      expect(out7.kind).not.toBe('endpoint');
      expect(out7.point).toEqual({ x: -7, y: 0 });
    }
  });

  it('a point 5" off an endpoint in any direction snaps; the endpoint reach is a circle of 6"', () => {
    const r = snap(ix(), req({ x: -3, y: 4 }, { pixelsPerInch: 8 }));
    expect(r).toEqual({ point: { x: 0, y: 0 }, kind: 'endpoint', wallId: ID.W1 });
  });

  // AC-EZD-3025-2. A 100" segment from the origin, the reference direction east.
  it('7 degrees off square snaps to square, 9 degrees does not, 44 degrees does not snap to 45', () => {
    const o = { anchor: ORIGIN, referenceDirection: { x: 1, y: 0 }, settings: ANGLES };
    const at = (a: number): Pt => ({ x: 100 * Math.cos(a * deg), y: 100 * Math.sin(a * deg) });
    // 7 degrees off 0 and 7 degrees off 90 snap, the length projected onto the square direction.
    let r = snap(none(), req(at(7), o));
    expect(r.kind).toBe('angle');
    near(r.point, 100 * Math.cos(7 * deg), 0);
    r = snap(none(), req(at(97), o));
    expect(r.kind).toBe('angle');
    near(r.point, 0, 100 * Math.cos(7 * deg));
    r = snap(none(), req(at(-83), o));
    expect(r.kind).toBe('angle');
    near(r.point, 0, -100 * Math.cos(7 * deg));
    for (const a of [9, 99, 44, 46, 136]) {
      const cursor = at(a);
      r = snap(none(), req(cursor, o));
      expect(r.kind).toBeNull();
      expect(r.point).toEqual(cursor);
    }
  });

  it('the angle is measured from the reference direction, not the page', () => {
    // Reference direction 30 degrees; a segment at 37 degrees is 7 off it and snaps onto 30.
    const ref = { x: Math.cos(30 * deg), y: Math.sin(30 * deg) };
    const o = { anchor: ORIGIN, referenceDirection: ref, settings: ANGLES };
    const r = snap(none(), req({ x: 100 * Math.cos(37 * deg), y: 100 * Math.sin(37 * deg) }, o));
    expect(r.kind).toBe('angle');
    const k = 100 * Math.cos(7 * deg);
    near(r.point, k * ref.x, k * ref.y);
  });

  // AC-EZD-3025-3. A clicked segment east from the origin with no other snap in reach, the default settings.
  it('a clicked length snaps to the nearest 1": 34.4" to 34", 34.5" to 35"', () => {
    const cases: [number, number][] = [
      [34.4, 34],
      [34.5, 35],
    ];
    for (const [len, want] of cases) {
      const r = snap(none(), req({ x: len, y: 0 }, { anchor: ORIGIN, referenceDirection: null }));
      near(r.point, want, 0);
    }
  });
});
