// EZD-3032 (AC-EZD-3032-1; the ticket's type list and EZD-3030's symbol ids): catalogItemForDeviceKind maps each
// device kind with a seeded type to that item, and the rest to none.
import { describe, expect, it } from 'vitest';
import { DEVICE_KINDS } from '@ezdraft/geometry/schema';
import { SYMBOL_IDS } from '@ezdraft/geometry/drawing';
import { DEVICE_KIND_ITEMS, catalogItemForDeviceKind } from './device-items';

type Row = { id: string; category: string; subcategory: string | null; line: string | null; deleted?: true };
const row = (id: string, category: string, subcategory: string, line: string | null = 'Generic'): Row => ({
  id,
  category,
  subcategory,
  line,
});

// The ticket's 12 device types that are device kinds, with their symbol id and category.
const EXPECTED: Record<string, [string, string]> = {
  receptacle_duplex: ['electrical', 'receptacle'],
  receptacle_gfci: ['electrical', 'receptacle_gfci'],
  receptacle_dedicated: ['electrical', 'receptacle_dedicated'],
  receptacle_floor: ['electrical', 'receptacle_floor'],
  switch_single: ['electrical', 'switch'],
  switch_3way: ['electrical', 'switch_3way'],
  switch_dimmer: ['electrical', 'switch_dimmer'],
  wall_sconce: ['lighting', 'wall_sconce'],
  recessed_light: ['lighting', 'recessed_light'],
  pendant: ['lighting', 'pendant'],
  ceiling_fan: ['lighting', 'ceiling_fan'],
  ice_maker_box: ['plumbing_fixtures', 'ice_maker_box'],
};

describe('EZD-3032 catalogItemForDeviceKind', () => {
  const items: Row[] = Object.entries(EXPECTED).map(([kind, [c, s]]) => row(`id-${kind}`, c, s));

  it('maps each seeded device kind to its Generic item', () => {
    for (const [kind, [c, s]] of Object.entries(EXPECTED)) {
      const found = catalogItemForDeviceKind(kind as never, items);
      expect(found?.id, kind).toBe(`id-${kind}`);
      expect([found?.category, found?.subcategory], kind).toEqual([c, s]);
    }
  });

  it('every mapped sub-category is a symbol id', () => {
    const ids = new Set(SYMBOL_IDS.map((s) => s.id as string));
    for (const v of Object.values(DEVICE_KIND_ITEMS)) expect(ids.has(v!.subcategory), v!.subcategory).toBe(true);
  });

  it('a kind with no seeded type has none', () => {
    for (const kind of DEVICE_KINDS) {
      if (kind in EXPECTED) continue;
      expect(catalogItemForDeviceKind(kind, items), kind).toBeNull();
    }
    expect(catalogItemForDeviceKind('receptacle_240v', items)).toBeNull();
    expect(catalogItemForDeviceKind('smoke_detector', items)).toBeNull();
  });

  it('skips a deleted item, another line and another category with the same sub-category', () => {
    const others: Row[] = [
      { ...row('deleted', 'electrical', 'receptacle'), deleted: true },
      row('vendor', 'electrical', 'receptacle', 'Leviton'),
      row('custom', 'lighting', 'receptacle'),
    ];
    expect(catalogItemForDeviceKind('receptacle_duplex', others)).toBeNull();
    expect(catalogItemForDeviceKind('receptacle_duplex', [...others, row('live', 'electrical', 'receptacle')])?.id).toBe(
      'live',
    );
  });
});
