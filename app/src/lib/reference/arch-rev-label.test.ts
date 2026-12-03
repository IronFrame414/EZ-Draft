// EZD-921 (S11 Decisions 9 "Architect versions are labeled "Arch rev" plus the architect's letter ... so they never
// read like permit "Rev N""; R31; vault/build/assumptions/EZD-921.md Settled "Where the letter is typed" "1–3
// characters, A–Z and 0–9, upper-cased; blank is refused", "One label" "Arch rev {X}", "A row with a null letter shows
// no revision text"). Expected values come from those rows.
import { describe, expect, it } from 'vitest';
import { catalogFor } from '../../server/messages/catalog';
import { createT } from '../messages/t';
import {
  ARCH_REV_FIRST,
  archRevLabel,
  nextArchRev,
  normalizeArchRev,
  receivedDate,
  revInput,
} from './arch-rev-label';

const t = createT('en', catalogFor('office', 'en') as never);

describe('EZD-921 architect revision letter', () => {
  it('a new reference starts with A', () => {
    expect(ARCH_REV_FIRST).toBe('A');
  });

  it('upper-cases and trims a typed letter', () => {
    expect(normalizeArchRev('c')).toBe('C');
    expect(normalizeArchRev(' b ')).toBe('B');
    expect(normalizeArchRev('a1')).toBe('A1');
    expect(normalizeArchRev('12')).toBe('12');
    expect(normalizeArchRev('abc')).toBe('ABC');
  });

  it('refuses blank, longer than 3, or anything but A–Z and 0–9', () => {
    expect(normalizeArchRev('')).toBeNull();
    expect(normalizeArchRev('   ')).toBeNull();
    expect(normalizeArchRev('ABCD')).toBeNull();
    expect(normalizeArchRev('C-1')).toBeNull();
    expect(normalizeArchRev('Ç')).toBeNull();
  });

  it('the field keeps only A–Z and 0–9, upper-cased, at most 3', () => {
    expect(revInput('c')).toBe('C');
    expect(revInput('c-1')).toBe('C1');
    expect(revInput('rev b')).toBe('REV');
    expect(revInput('abcd')).toBe('ABC');
    expect(revInput(' ')).toBe('');
  });

  it('labels a version "Arch rev {X}", never "Rev {X}" alone', () => {
    expect(archRevLabel('C', t)).toBe('Arch rev C');
    expect(archRevLabel('B', t)).toBe('Arch rev B');
    expect(archRevLabel('C', t)).not.toMatch(/(?<!Arch )Rev C/);
  });

  it('a reference with no letter has no revision text', () => {
    expect(archRevLabel(null, t)).toBeNull();
    expect(archRevLabel(undefined, t)).toBeNull();
    expect(archRevLabel('', t)).toBeNull();
  });

  it('the received date reads as month, day and year', () => {
    expect(receivedDate('2026-11-21T15:00:00Z', 'UTC')).toBe('Nov 21, 2026');
    expect(receivedDate(null)).toBeNull();
    expect(receivedDate('not a date')).toBeNull();
  });
});

// EZD-908 (R31 "prefilled with the next letter"; AC-EZD-908-1 "A second upload becomes Arch rev C" after B;
// vault/build/assumptions/EZD-908.md Open "Next letter"): the letter after the newest version's.
describe('EZD-908 next architect letter', () => {
  it('B is followed by C (the AC pair)', () => {
    expect(nextArchRev('B')).toBe('C');
  });

  it('steps each run and carries left', () => {
    expect(nextArchRev('A')).toBe('B');
    expect(nextArchRev('Z')).toBe('AA');
    expect(nextArchRev('AZ')).toBe('BA');
    expect(nextArchRev('2')).toBe('3');
    expect(nextArchRev('9')).toBe('10');
    expect(nextArchRev('A9')).toBe('B0');
  });

  it('a version with no letter counts as the first; past three characters starts over at A', () => {
    expect(nextArchRev(null)).toBe('B');
    expect(nextArchRev('')).toBe('B');
    expect(nextArchRev('ZZZ')).toBe('A');
  });
});
