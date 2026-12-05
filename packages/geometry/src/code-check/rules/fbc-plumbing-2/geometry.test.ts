// EZD-628: the plan geometry the Plumbing (2 of 3) rules read (P-062 inside a sink's outline, P-077 the 12 in. reach).
import { describe, expect, it } from 'vitest';
import { distanceToOutline, insideOutline } from './geometry';

const square = [
  { x: 0, y: 0 },
  { x: 30, y: 0 },
  { x: 30, y: 20 },
  { x: 0, y: 20 },
];

describe('EZD-628 plumbing geometry', () => {
  it('a point inside or on the edge of an outline is inside; one past it is not', () => {
    expect(insideOutline({ x: 15, y: 10 }, square)).toBe(true);
    expect(insideOutline({ x: 30, y: 10 }, square)).toBe(true);
    expect(insideOutline({ x: 31, y: 10 }, square)).toBe(false);
  });

  it('the distance to an outline is 0 inside and the gap to the nearest edge outside', () => {
    expect(distanceToOutline({ x: 15, y: 10 }, square)).toBe(0);
    expect(distanceToOutline({ x: 42, y: 10 }, square)).toBe(12);
    expect(distanceToOutline({ x: 33, y: 24 }, square)).toBe(5);
  });
});
