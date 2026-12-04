// EZD-626 (vault/build/assumptions/EZD-626.md): the plan geometry of G-024, G-044, G-049 and G-054. Model inches.
import { describe, expect, it } from 'vitest';
import { readListedClearances, pointToOutline } from '.';

const square = [
  { x: 0, y: 0 },
  { x: 20, y: 0 },
  { x: 20, y: 20 },
  { x: 0, y: 20 },
];

describe('EZD-626 fuel gas geometry', () => {
  it('a point inside an outline is 0 from it; outside, the distance to its nearest edge or corner', () => {
    expect(pointToOutline({ x: 10, y: 10 }, square)).toBe(0);
    expect(pointToOutline({ x: 92, y: 10 }, square)).toBe(72);
    expect(pointToOutline({ x: 23, y: 24 }, square)).toBe(5);
  });

  it('reads the side and back clearances after their words, or one bare number for both', () => {
    expect(readListedClearances('Sides 1 in., back 0, front 24 in.')).toEqual({ side: 1, back: 0 });
    expect(readListedClearances('rear: 6"')).toEqual({ side: null, back: 6 });
    expect(readListedClearances('1 in. sides, 6 in. front, 0 in. back')).toEqual({ side: 1, back: 0 });
    expect(readListedClearances('side 2.5')).toEqual({ side: 2.5, back: null });
    expect(readListedClearances('3 in. all around')).toEqual({ side: 3, back: 3 });
    expect(readListedClearances('zero clearance')).toEqual({ side: null, back: null });
  });
});
