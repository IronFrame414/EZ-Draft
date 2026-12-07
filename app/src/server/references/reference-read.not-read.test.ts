// EZD-922a (R26 R16; vault/build/assumptions/EZD-922a.md Settled "Not drawn readout" "The counts come from EZD-901a's
// stored not-read counts"): reference_drawing.not_read as the list sends it.
import { describe, expect, it } from 'vitest';
import { notReadCounts } from './reference-read';

describe('EZD-922a not-read counts on the reference list', () => {
  it('keeps each type with a positive whole count', () => {
    expect(notReadCounts({ LEADER: 1, MLINE: 3 })).toEqual({ LEADER: 1, MLINE: 3 });
    expect(notReadCounts({ LEADER: 0, A: -2, B: 0.5, C: '4', D: null })).toEqual({});
  });

  it('anything but an object of counts is none', () => {
    expect(notReadCounts(null)).toEqual({});
    expect(notReadCounts([3])).toEqual({});
    expect(notReadCounts('LEADER')).toEqual({});
  });
});
