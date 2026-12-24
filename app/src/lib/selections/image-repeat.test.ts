// EZD-3127 AC-EZD-3127-1 (the repeat half): a 24 in. x 24 in. product image repeats 5 across and 4 up a 120 in. x
// 96 in. surface (120 / 24 and 96 / 24, the AC's own numbers); a size of zero or less has no repeat.
import { describe, expect, it } from 'vitest';
import { imageRepeat } from './image-repeat';

describe('EZD-3127 image repeat from the real size', () => {
  it('AC-EZD-3127-1 24 x 24 on 120 x 96 is 5 across and 4 up', () => {
    expect(imageRepeat({ width: 120, height: 96 }, { width: 24, height: 24 })).toEqual({ across: 5, up: 4 });
  });

  it('a size that does not divide evenly gives the plain ratio (the last copy is cut at the edge)', () => {
    // 30 / 24 = 1.25; 96 / 48 = 2.
    expect(imageRepeat({ width: 30, height: 96 }, { width: 24, height: 48 })).toEqual({ across: 1.25, up: 2 });
  });

  it('a surface or image size of zero, below zero or not a number has no repeat', () => {
    expect(imageRepeat({ width: 120, height: 96 }, { width: 0, height: 24 })).toBeNull();
    expect(imageRepeat({ width: 120, height: 96 }, { width: 24, height: -1 })).toBeNull();
    expect(imageRepeat({ width: 0, height: 96 }, { width: 24, height: 24 })).toBeNull();
    expect(imageRepeat({ width: 120, height: Number.NaN }, { width: 24, height: 24 })).toBeNull();
  });
});
