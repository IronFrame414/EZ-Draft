// EZD-1022 (Q-0776; AC-EZD-1022-1, -2). Expected values from the criteria: 9'-1 1/8" typed on floor 1 puts floor 2 at
// 109 1/8"; with none typed, floor 2 stands on floor 1's tallest wall, or on the Defaults wall height (96", registry
// wall_height) when floor 1 has no walls; a third floor at the sum of the two below.
import { describe, expect, it } from 'vitest';
import { floorElevations, floorToFloorHeight } from './floor-stack';

const F1 = '00000000-0000-4000-8000-0000000000f1';
const F2 = '00000000-0000-4000-8000-0000000000f2';
const F3 = '00000000-0000-4000-8000-0000000000f3';
const DEFAULT = 96;

describe('EZD-1022 floor stack', () => {
  it('AC-EZD-1022-1: floor 1 at a typed 109 1/8" puts floor 2 at 109 1/8"', () => {
    const e = floorElevations(
      [
        { id: F2, order: 2, heightToNext: null },
        { id: F1, order: 1, heightToNext: 109.125 },
      ],
      [{ level: F1, height: 120 }],
      DEFAULT,
    );
    expect(e.get(F1)).toBe(0);
    expect(e.get(F2)).toBe(109.125);
  });

  it("AC-EZD-1022-2: none typed, floor 2 stands on floor 1's tallest wall (any case of the level id)", () => {
    const e = floorElevations(
      [
        { id: F1, order: 1, heightToNext: null },
        { id: F2, order: 2, heightToNext: null },
      ],
      [
        { level: F1, height: 96 },
        { level: F1.toUpperCase(), height: 108 },
        { level: F2, height: 200 },
      ],
      DEFAULT,
    );
    expect(e.get(F2)).toBe(108);
  });

  it('AC-EZD-1022-2: none typed and no walls on floor 1, floor 2 stands on the Defaults wall height', () => {
    const e = floorElevations(
      [
        { id: F1, order: 1, heightToNext: null },
        { id: F2, order: 2, heightToNext: null },
      ],
      [{ level: F2, height: 120 }],
      DEFAULT,
    );
    expect(e.get(F2)).toBe(96);
    expect(floorToFloorHeight({ id: F1, order: 1, heightToNext: null }, [], 100)).toBe(100);
  });

  it('a third floor stands at the sum of the two below; the lowest order is at 0 whatever its number', () => {
    const e = floorElevations(
      [
        { id: F3, order: 7, heightToNext: null },
        { id: F1, order: 3, heightToNext: 109.125 },
        { id: F2, order: 5, heightToNext: null },
      ],
      [{ level: F2, height: 97.5 }],
      DEFAULT,
    );
    expect([e.get(F1), e.get(F2), e.get(F3)]).toEqual([0, 109.125, 206.625]);
  });
});
