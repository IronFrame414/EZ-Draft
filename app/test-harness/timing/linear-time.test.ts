// EZD-2054 (AC-EZD-2054-2): the linear-time check tells a linear function from a quadratic one by how its CPU time
// grows from n/4 to n (4 times for linear, 16 for quadratic, bound 8; see linear-time.ts), not by a wall-clock limit.
// Expected values: the bound 8 is 4 * sqrt(4); the quadratic stubs do n * (n + 1) / 2 steps, so a 4 times larger
// input does about 16 times the work.
import { describe, expect, it } from 'vitest';
import {
  FACTOR,
  RATIO_BOUND,
  fill,
  measureScaling,
  median,
  scalesLinearly,
} from './linear-time';

// A deliberately quadratic stub: every start reads to the end, as the pre-EZD-142 email regex did.
function quadratic(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    for (let j = i; j < s.length; j++) h = (h + s.charCodeAt(j)) | 0;
  }
  return h;
}

// A linear stub with enough work per character to be timed.
function linear(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    for (let k = 0; k < 64; k++) h = (h * 31 + c + k) | 0;
  }
  return h;
}

// The email pattern scrub.ts used before EZD-142 (vault/tickets/sweep-2026-10-24.md item 1: about 28 s on 262,144
// bytes with no @): a real quadratic scrub.
const LEGACY_EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;
const legacyEmailScrub = (s: string) => s.replace(LEGACY_EMAIL, '<email>');

describe('EZD-2054 linear-time check', () => {
  it('L1 the bound sits between linear (4) and quadratic (16) growth', () => {
    expect(FACTOR).toBe(4);
    expect(RATIO_BOUND).toBe(8);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(fill('http://', 262144, 'x')).toBe('http://'.repeat(37449) + 'x');
    expect(fill('a@b.', 262144)).toBe('a@b.'.repeat(65536));
  });

  it('L2 a deliberately quadratic stub fails the check', () => {
    const s = measureScaling(quadratic, (n) => fill('a', n), 8192);
    expect(s.smallSize).toBe(2048);
    expect(s.largeSize).toBe(8192);
    expect(s.ratio).toBeGreaterThan(RATIO_BOUND);
    expect(scalesLinearly(s)).toBe(false);
  });

  it('L3 the pre-EZD-142 email regex fails the check', () => {
    const s = measureScaling(legacyEmailScrub, (n) => fill('a', n), 8192);
    expect(s.ratio).toBeGreaterThan(RATIO_BOUND);
    expect(scalesLinearly(s)).toBe(false);
  });

  it('L4 a linear stub passes the check', () => {
    const s = measureScaling(linear, (n) => fill('a', n), 262144);
    expect(s.smallSize).toBe(65536);
    expect(s.largeSize).toBe(262144);
    expect(scalesLinearly(s)).toBe(true);
  });
});
