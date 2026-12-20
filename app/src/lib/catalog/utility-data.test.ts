// EZD-3028 (2.5D model build spec "Model data > Catalog item"): a stored row's electrical and plumbing data as the
// server answers it. Expected values: the AC-EZD-3028-1 item, the ticket's volts 120 or 240, and none for a row with
// neither column set.
import { describe, expect, it } from 'vitest';
import { CATALOG_VOLTS, utilityDataOf } from './utility-data';

describe('EZD-3028 utilityDataOf', () => {
  it('reads the AC item', () => {
    expect(
      utilityDataOf({
        electrical: { va: 1200, volts: 120, dedicated: true },
        plumbing: { fixtureUnits: 2, supplySize: 0.5, drainSize: 1.5 },
      }),
    ).toEqual({
      electrical: { va: 1200, volts: 120, dedicated: true },
      plumbing: { fixtureUnits: 2, supplySize: 0.5, drainSize: 1.5 },
    });
  });

  it('reads null for a row with neither, and for a value outside the shapes', () => {
    expect(utilityDataOf({ electrical: null, plumbing: null })).toEqual({
      electrical: null,
      plumbing: null,
    });
    expect(utilityDataOf({})).toEqual({ electrical: null, plumbing: null });
    expect(
      utilityDataOf({
        electrical: { va: 1200, volts: 208, dedicated: true },
        plumbing: { fixtureUnits: 2, supplySize: '0.5', drainSize: 1.5 },
      }),
    ).toEqual({ electrical: null, plumbing: null });
  });

  it('takes the volts a utility point takes', () => {
    expect(CATALOG_VOLTS).toEqual([120, 240]);
  });
});
