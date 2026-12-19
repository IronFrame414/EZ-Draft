// EZD-2163 (AC-EZD-2163-1; wording review 2026-12-17, row ea9895dc "header date "2026-11-26" style -> "Nov 26, 2026"
// style, as other dates"): the Scope PDF's header date. Expected text is the row's own example; the day is the
// company's (America/New_York), so a job made late in the evening there keeps that day.
import { describe, expect, it } from 'vitest';
import { scopeDate } from './scope-pdf';

describe('EZD-2163 Scope PDF header date', () => {
  it('reads "Nov 26, 2026"', () => {
    expect(scopeDate('2026-11-26T10:00:00.000Z')).toBe('Nov 26, 2026');
  });

  it('a single-digit day has no leading zero', () => {
    expect(scopeDate('2026-12-08T10:00:00.000Z')).toBe('Dec 8, 2026');
  });

  it('is the day in America/New_York: 02:30 UTC on Nov 27 is still Nov 26 there', () => {
    expect(scopeDate('2026-11-27T02:30:00.000Z')).toBe('Nov 26, 2026');
  });
});
