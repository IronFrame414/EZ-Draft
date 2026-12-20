// EZD-3067 (AC-EZD-3067-2, -3; 2.5D build spec "Behavior": "While a wall is being drawn, the hint bar shows the typed
// or measured length live"; ticket: "feet and inches to 1/8""). Expected text from the acceptance criteria.
import { describe, expect, it } from 'vitest';
import { formatLiveLength, typedLiveText } from './live-length';

describe('EZD-3067 live length text', () => {
  it('AC-EZD-3067-2 150" is 12\' 6" and 34 1/2" is 2\' 10 1/2"', () => {
    expect(formatLiveLength(150)).toBe(`12' 6"`);
    expect(formatLiveLength(34.5)).toBe(`2' 10 1/2"`);
  });

  it('AC-EZD-3067-2 rounds to the nearest 1/8", half up', () => {
    expect(formatLiveLength(10.125)).toBe(`10 1/8"`);
    expect(formatLiveLength(10.0625)).toBe(`10 1/8"`);
    expect(formatLiveLength(10.06)).toBe(`10"`);
    expect(formatLiveLength(96.375)).toBe(`8' 0 3/8"`);
    expect(formatLiveLength(0)).toBe(`0"`);
  });

  it('AC-EZD-3067-3 the typed text of a length field replaces the measured length', () => {
    expect(typedLiveText(true, 'length', "12'6")).toBe("12'6");
    expect(typedLiveText(true, 'length', '')).toBeNull();
    expect(typedLiveText(false, 'length', "12'6")).toBeNull();
    expect(typedLiveText(true, 'angle', '90')).toBeNull();
  });
});
