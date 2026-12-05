// EZD-1602 (S09:54 "load calc reads ratings from catalog specs first, then standard defaults"; assumptions EZD-607
// "Rating order"): the appliance defaults the load calc reads also hold each catalog item's rating (volts × amps) under
// `catalog:<id>` when the page's catalog specs are given; without them the map is the defaults alone, as before.
import { describe, expect, it, vi } from 'vitest';
import { createCatalogSpecs } from '../catalog/catalog-specs';
import { APPLIANCE_RATINGS_URL, createApplianceDefaults } from './defaults-source';

const ITEM = 'a0000000-0000-4000-8000-000000000001';
const rows = [{ applianceType: 'dishwasher', name: 'Dishwasher', volts: 120, amps: 12.5 }];

const fetchImpl = vi.fn(async (url: string) =>
  url === APPLIANCE_RATINGS_URL
    ? Response.json({ rows })
    : Response.json({ specs: { [ITEM]: { volts: 120, amps: 10 } } }),
);

describe('EZD-1602 catalog ratings with the appliance defaults', () => {
  it('both are read; the item rates 1,200 VA beside the 1,500 VA default; one map while neither changes', async () => {
    const source = createApplianceDefaults(fetchImpl, createCatalogSpecs(fetchImpl));
    const heard = vi.fn();
    source.subscribe(heard);
    await source.load();
    expect(source.get()).toEqual({ dishwasher: 1500, [`catalog:${ITEM}`]: 1200 });
    expect(source.get()).toBe(source.get());
    expect(heard).toHaveBeenCalled();
  });

  it('without the catalog specs only the defaults are read', async () => {
    const own = vi.fn(fetchImpl);
    const source = createApplianceDefaults(own);
    await source.load();
    expect(source.get()).toEqual({ dishwasher: 1500 });
    expect(own.mock.calls.map((c) => c[0])).toEqual([APPLIANCE_RATINGS_URL]);
  });
});
