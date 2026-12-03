// EZD-903 (AC-EZD-903-1 "After alignment a reference corner sits on the model corner"): the alignment math. Expected
// values are the hand-worked example in vault/build/assumptions/EZD-903.md Settled "Worked example for AC-1":
// reference corner P1 (0, 0), P2 (120, 0); model corner M1 (100, 50), M2 (100, 170) → rotation 90°, offset
// (100, 50), residual 0"; with M2 (100, 171) the residual is 1".
import { describe, expect, it } from 'vitest';
import {
  alignmentOf,
  applyAlignment,
  normalizeDegrees,
  onePointAlignment,
  samePoint,
  twoPointAlignment,
} from './alignment';

const P1 = { x: 0, y: 0 };
const P2 = { x: 120, y: 0 };
const M1 = { x: 100, y: 50 };
const M2 = { x: 100, y: 170 };

describe('EZD-903 two-point alignment (AC-EZD-903-1)', () => {
  it('puts the reference corners on the model corners: rotation 90°, offset (100, 50), residual 0"', () => {
    const a = twoPointAlignment(P1, P2, M1, M2)!;
    expect(a.method).toBe('two_point');
    expect(a.rotation_deg).toBe(90);
    expect(Math.abs(a.offset_x - 100)).toBeLessThanOrEqual(1 / 64);
    expect(Math.abs(a.offset_y - 50)).toBeLessThanOrEqual(1 / 64);
    expect(a.residual_in).toBeLessThanOrEqual(1 / 64);
    expect(samePoint(applyAlignment(a, P1), M1)).toBe(true);
    expect(samePoint(applyAlignment(a, P2), M2)).toBe(true);
  });

  it('leaves a 1" residual when the model span is 1" longer (M2 at (100, 171))', () => {
    const a = twoPointAlignment(P1, P2, M1, { x: 100, y: 171 })!;
    expect(a.rotation_deg).toBe(90);
    expect(Math.abs(a.residual_in - 1)).toBeLessThanOrEqual(1 / 64);
    // P1 still sits exactly on M1.
    expect(samePoint(applyAlignment(a, P1), M1)).toBe(true);
  });

  it('has no answer when a pair is one point', () => {
    expect(twoPointAlignment(P1, P1, M1, M2)).toBeNull();
    expect(twoPointAlignment(P1, P2, M1, M1)).toBeNull();
  });
});

describe('EZD-903 one-point alignment', () => {
  it('puts P1 on M1 with the typed rotation and no residual', () => {
    const a = onePointAlignment(P1, M1, 90);
    expect(a).toMatchObject({ method: 'one_point', rotation_deg: 90, residual_in: 0 });
    expect(samePoint(applyAlignment(a, P1), M1)).toBe(true);
    // (120, 0) turned 90° counter-clockwise is (0, 120), then moved by (100, 50).
    expect(samePoint(applyAlignment(a, P2), M2)).toBe(true);
  });

  it('a corner off the file origin: P1 (24, 12) on M1 (0, 0) at 0° moves by (-24, -12)', () => {
    const a = onePointAlignment({ x: 24, y: 12 }, { x: 0, y: 0 }, 0);
    expect(a.offset_x).toBe(-24);
    expect(a.offset_y).toBe(-12);
  });
});

describe('EZD-903 rotation range', () => {
  it('keeps rotations in (-180, 180]', () => {
    expect(normalizeDegrees(270)).toBe(-90);
    expect(normalizeDegrees(-180)).toBe(180);
    expect(normalizeDegrees(180)).toBe(180);
    expect(normalizeDegrees(-90)).toBe(-90);
    expect(normalizeDegrees(360)).toBe(0);
  });
});

describe('EZD-903 alignmentOf', () => {
  it('reads a stored alignment and refuses anything else', () => {
    const stored = {
      method: 'two_point',
      offset_x: 100,
      offset_y: 50,
      rotation_deg: 90,
      residual_in: 0,
    };
    expect(alignmentOf(stored)).toEqual(stored);
    expect(alignmentOf(null)).toBeNull();
    expect(alignmentOf({ ...stored, method: 'three_point' })).toBeNull();
    expect(alignmentOf({ ...stored, offset_x: 'x' })).toBeNull();
  });
});
