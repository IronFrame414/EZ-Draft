// EZD-720 (AC-EZD-720-1 "Switching to the Client set shows the countertop sheets"; AC-EZD-720-2 "the Permit set never
// contains them"). Expected sets: vault/build/assumptions/EZD-720.md Settled (A-8 Countertop plan and A-9 Edge
// details join the client set with the first countertop piece and leave with the last; the permit set refuses
// them), S13 Decision 10 (the client set holds R-1). Counts and membership only (Settled "Numbers for tests").
import { describe, expect, it } from 'vitest';
import {
  ADD_SHEET_TYPES,
  COUNTERTOP_SHEETS,
  defaultSheetSet,
  isCountertopSheet,
  sheetAllowedInSet,
  sheetsForSet,
  withCountertopSheets,
  withFloorSheets,
} from './sheet-set';

const numbers = (s: readonly { number: string }[]) => s.map((x) => x.number);

describe('EZD-720 client set countertop sheets', () => {
  it('AC-1: with a countertop piece the client set holds A-8 Countertop plan and A-9 Edge details, then R-1', () => {
    const client = withCountertopSheets(sheetsForSet('client', []), 'client', 1);
    expect(numbers(client)).toEqual(['A-8', 'A-9', 'R-1']);
    expect(client.slice(0, 2)).toEqual([
      { number: 'A-8', title: 'Countertop plan', group: 'architectural', viewports: [] },
      { number: 'A-9', title: 'Edge details', group: 'architectural', viewports: [] },
    ]);
    expect(numbers(withCountertopSheets(sheetsForSet('client', ['rcp']), 'client', 3))).toEqual(['A-8', 'A-9', 'R-1']);
  });

  it('they leave the client set with the last piece', () => {
    const withTops = withCountertopSheets(sheetsForSet('client', []), 'client', 2);
    expect(numbers(withCountertopSheets(withTops, 'client', 0))).toEqual(['R-1']);
  });

  it('applying it again changes nothing', () => {
    const once = withCountertopSheets(sheetsForSet('client', []), 'client', 1);
    expect(withCountertopSheets(once, 'client', 1)).toEqual(once);
  });

  it('AC-2: the permit set never contains them, with any number of pieces, even when handed them', () => {
    for (const trades of [[], ['rcp']] as const) {
      const permit = sheetsForSet('permit', trades);
      expect(withCountertopSheets(permit, 'permit', 0)).toEqual(permit);
      expect(withCountertopSheets(permit, 'permit', 5)).toEqual(permit);
      const handed = [...permit, ...COUNTERTOP_SHEETS];
      expect(withCountertopSheets(handed, 'permit', 5)).toEqual(permit);
    }
    const floors = withFloorSheets(defaultSheetSet(['rcp']), [
      { id: 'a', name: 'Floor 1' },
      { id: 'b', name: 'Floor 2' },
    ]);
    expect(withCountertopSheets(floors, 'permit', 2).some((s) => isCountertopSheet(s.number))).toBe(false);
  });

  it('AC-2: the permit set refuses the countertop sheets; the client set takes them; other sheets go in either', () => {
    expect(sheetAllowedInSet('permit', 'A-8')).toBe(false);
    expect(sheetAllowedInSet('permit', 'A-9')).toBe(false);
    expect(sheetAllowedInSet('client', 'A-8')).toBe(true);
    expect(sheetAllowedInSet('client', 'A-9')).toBe(true);
    expect(sheetAllowedInSet('permit', 'A-2')).toBe(true);
    expect(sheetAllowedInSet('permit', 'R-1')).toBe(true);
  });

  it('AC-2: Add sheet offers no countertop sheet type', () => {
    expect(ADD_SHEET_TYPES.some((t) => /countertop|edge/.test(t))).toBe(false);
  });
});
