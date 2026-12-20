// EZD-3003 (AC-EZD-3003-4; 2.5D build spec "Project and levels": level.elevation is the finished floor height
// relative to level 1): floorElevation reads the floors' heightToNext. Expected numbers are sums worked by hand.
import { describe, expect, it } from 'vitest';
import { floorElevation } from './floor';

const floor = (id: string, order: number, heightToNext: number | null) => ({
  id,
  data: { name: `Floor ${order}`, order, heightToNext },
});

describe('EZD-3003 floorElevation', () => {
  const floors = [floor('c', 3, null), floor('a', 1, 108), floor('b', 2, 120)];

  it('the first floor is at 0', () => {
    expect(floorElevation(floors, 'a', 96)).toBe(0);
    expect(floorElevation([floor('only', 1, null)], 'only', 96)).toBe(0);
  });

  it('any other floor is at the sum of heightToNext of the floors below it', () => {
    expect(floorElevation(floors, 'b', 96)).toBe(108);
    expect(floorElevation(floors, 'c', 96)).toBe(228); // 108 + 120
  });

  it('a floor below with no height typed counts the fallback height', () => {
    const open = [floor('a', 1, null), floor('b', 2, 110), floor('c', 3, null)];
    expect(floorElevation(open, 'b', 108)).toBe(108);
    expect(floorElevation(open, 'c', 108)).toBe(218); // 108 + 110
  });

  it('matches ids in any case and gives null for a floor not in the list', () => {
    expect(floorElevation(floors, 'B', 96)).toBe(108);
    expect(floorElevation(floors, 'z', 96)).toBeNull();
  });
});
