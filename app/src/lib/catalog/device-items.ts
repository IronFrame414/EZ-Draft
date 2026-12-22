// EZD-3032 (2.5D model build spec "Model data > Device and fixture": the type "comes from the catalog"; AC-EZD-3032-1;
// vault/build/assumptions/EZD-3032.md): the Generic catalog item the device seed (supabase/migrations
// 20261222120000_catalog_devices.sql) adds for each device kind. The seed keys each item by its category and its
// symbol id as the sub-category. A kind the seed has no item for (detectors, low voltage, 240V receptacle, EV charger,
// disconnect) has none. Browser and server; types only from the geometry package.
import type { DeviceKind } from '@ezdraft/geometry/schema';
import type { SymbolId } from '@ezdraft/geometry/drawing';
import type { CatalogCategory } from './catalog';

/** The Generic line the device seed writes. */
export const DEVICE_SEED_LINE = 'Generic';

export type SeededDeviceItem = { category: CatalogCategory; subcategory: SymbolId };

export const DEVICE_KIND_ITEMS: Readonly<Partial<Record<DeviceKind, SeededDeviceItem>>> = {
  receptacle_duplex: { category: 'electrical', subcategory: 'receptacle' },
  receptacle_gfci: { category: 'electrical', subcategory: 'receptacle_gfci' },
  receptacle_dedicated: { category: 'electrical', subcategory: 'receptacle_dedicated' },
  receptacle_floor: { category: 'electrical', subcategory: 'receptacle_floor' },
  switch_single: { category: 'electrical', subcategory: 'switch' },
  switch_3way: { category: 'electrical', subcategory: 'switch_3way' },
  switch_dimmer: { category: 'electrical', subcategory: 'switch_dimmer' },
  wall_sconce: { category: 'lighting', subcategory: 'wall_sconce' },
  recessed_light: { category: 'lighting', subcategory: 'recessed_light' },
  pendant: { category: 'lighting', subcategory: 'pendant' },
  ceiling_fan: { category: 'lighting', subcategory: 'ceiling_fan' },
  ice_maker_box: { category: 'plumbing_fixtures', subcategory: 'ice_maker_box' },
};

type Candidate = {
  category: string;
  subcategory: string | null;
  line: string | null;
  deleted?: true;
};

/**
 * The company's seeded catalog item for a device kind, from its catalog list: the live Generic item with the kind's
 * category and sub-category. Null when the kind has no seeded type, or the company has no such live item.
 */
export function catalogItemForDeviceKind<T extends Candidate>(kind: DeviceKind, items: readonly T[]): T | null {
  const want = DEVICE_KIND_ITEMS[kind];
  if (want === undefined) return null;
  return (
    items.find(
      (i) =>
        i.deleted !== true &&
        i.line === DEVICE_SEED_LINE &&
        i.category === want.category &&
        i.subcategory === want.subcategory,
    ) ?? null
  );
}
