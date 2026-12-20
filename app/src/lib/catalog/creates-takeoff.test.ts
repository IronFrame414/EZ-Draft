// EZD-3029 (2.5D model build spec "Model data > Catalog item"; audit decision row "Spec Q8"): a stored row's created items
// and takeoff items as the server answers them. Expected values: the AC-EZD-3029-1 item (creates circuit, water_supply,
// drain; one takeoff item EA 1), the ticket's kinds, units and limits (8 created items, 20 takeoff items, names 1 to 120
// characters, quantity positive), and none for a row with neither column set.
import { describe, expect, it } from 'vitest';
import {
  CREATED_KINDS,
  CREATES_MAX,
  createsDataOf,
  TAKEOFF_ITEM_NAME_MAX,
  TAKEOFF_ITEM_UNITS,
  TAKEOFF_ITEMS_MAX,
} from './creates-takeoff';

describe('EZD-3029 createsDataOf', () => {
  it('reads the AC item in order', () => {
    expect(
      createsDataOf({
        creates: [{ kind: 'circuit' }, { kind: 'water_supply' }, { kind: 'drain' }],
        takeoff_items: [{ name: 'Dishwasher install kit', unit: 'EA', quantity: 1 }],
      }),
    ).toEqual({
      creates: [{ kind: 'circuit' }, { kind: 'water_supply' }, { kind: 'drain' }],
      takeoffItems: [{ name: 'Dishwasher install kit', unit: 'EA', quantity: 1 }],
    });
  });

  it('reads null for a row with neither, and an empty list as empty', () => {
    expect(createsDataOf({ creates: null, takeoff_items: null })).toEqual({
      creates: null,
      takeoffItems: null,
    });
    expect(createsDataOf({})).toEqual({ creates: null, takeoffItems: null });
    expect(createsDataOf({ creates: [], takeoff_items: [] })).toEqual({
      creates: [],
      takeoffItems: [],
    });
  });

  it('reads a list with an entry outside the shapes as null', () => {
    expect(createsDataOf({ creates: [{ kind: 'circuit' }, { kind: 'vent' }] }).creates).toBeNull();
    expect(createsDataOf({ creates: [{ kind: 'circuit', amps: 20 }] }).creates).toBeNull();
    expect(createsDataOf({ creates: { kind: 'circuit' } }).creates).toBeNull();
    for (const bad of [
      { name: 'Kit', unit: 'EA', quantity: 0 },
      { name: 'Kit', unit: 'FT', quantity: 1 },
      { name: '', unit: 'EA', quantity: 1 },
      { name: 'x'.repeat(121), unit: 'EA', quantity: 1 },
      { name: 'Kit', unit: 'EA', quantity: '1' },
      { name: 'Kit', unit: 'EA' },
    ]) {
      expect(createsDataOf({ takeoff_items: [bad] }).takeoffItems, JSON.stringify(bad)).toBeNull();
    }
    expect(
      createsDataOf({ takeoff_items: [{ name: 'x'.repeat(120), unit: 'SF', quantity: 0.5 }] })
        .takeoffItems,
    ).toEqual([{ name: 'x'.repeat(120), unit: 'SF', quantity: 0.5 }]);
  });

  it('holds the ticket kinds, units and limits', () => {
    expect(CREATED_KINDS).toEqual(['circuit', 'water_supply', 'drain', 'gas', 'ice_maker_box']);
    expect(TAKEOFF_ITEM_UNITS).toEqual(['EA', 'LF', 'SF']);
    expect([CREATES_MAX, TAKEOFF_ITEMS_MAX, TAKEOFF_ITEM_NAME_MAX]).toEqual([8, 20, 120]);
  });
});
