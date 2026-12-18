// EZD-1602 (vault/build/assumptions/EZD-1602.md Settled "Pointers owed to EZD-1602"; add-product-fields.ts
// InstallSpecs, the shape EZD-1606 saves): the specs the plan reads from install_specs, the load calc keys, and the
// page's read of GET /api/catalog?view=specs. Ratings are volts × amps (09a: VA = V × A).
import { describe, expect, it, vi } from 'vitest';
import {
  CATALOG_SPECS_URL,
  catalogRatingKey,
  catalogRatings,
  catalogSpecOf,
  createCatalogSpecs,
  specFor,
  tileBoxCoverage,
} from './catalog-specs';

const ITEM = 'A0000000-0000-4000-8000-000000000001';

describe('EZD-1602 catalog specs', () => {
  it('reads the cutout, volts and amps; drops what is not a positive number or 120 / 240 V', () => {
    expect(
      catalogSpecOf({ cutout: { width: 31, depth: 17 }, volts: 240, amps: 40, gas: true, roughIn: { width: 1 } }),
    ).toEqual({ cutout: { width: 31, depth: 17 }, volts: 240, amps: 40 });
    expect(catalogSpecOf({ cutout: { width: 31, depth: null } })).toEqual({ cutout: { width: 31, depth: null } });
    expect(catalogSpecOf({ cutout: { width: null, depth: null }, volts: 208, amps: -1 })).toBeNull();
    expect(catalogSpecOf({})).toBeNull();
    expect(catalogSpecOf(null)).toBeNull();
    expect(catalogSpecOf([1])).toBeNull();
  });

  it('ratings are volts × amps for items with both, keyed by lower-case id', () => {
    expect(catalogRatingKey(ITEM)).toBe(`catalog:${ITEM.toLowerCase()}`);
    expect(
      catalogRatings({ a: { volts: 120, amps: 10 }, b: { volts: 240 }, c: { cutout: { width: 30, depth: 16 } } }),
    ).toEqual({ 'catalog:a': 1200 });
  });

  it('finds an item whatever the case of its id', () => {
    expect(specFor({ [ITEM.toLowerCase()]: { amps: 5 } }, ITEM)).toEqual({ amps: 5 });
    expect(specFor({}, ITEM)).toBeNull();
    expect(specFor({}, null)).toBeNull();
  });

  it('the page reads the route once at a time, keeps the last map on a failed read, and tells listeners', async () => {
    const fetchImpl = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({ specs: { [ITEM]: { volts: 120, amps: 10 }, x: { gas: true } } }),
    );
    const source = createCatalogSpecs(fetchImpl);
    const heard = vi.fn();
    source.subscribe(heard);
    const [a, b] = await Promise.all([source.load(), source.load()]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]![0]).toBe(CATALOG_SPECS_URL);
    expect(a).toBe(b);
    expect(source.get()).toEqual({ [ITEM.toLowerCase()]: { volts: 120, amps: 10 } });
    expect(heard).toHaveBeenCalledTimes(1);
    fetchImpl.mockImplementationOnce(async () => new Response('no', { status: 500 }));
    await source.load();
    expect(source.get()).toEqual({ [ITEM.toLowerCase()]: { volts: 120, amps: 10 } });
  });
});

// EZD-2179 (09i Floor tile "the catalog item's coverage per box"): the specs read carries a tile item's SF per box,
// and the takeoff's map holds it by lower-case id.
describe('EZD-2179 coverage per box in the specs', () => {
  it('reads boxCoverage when it is a number above 0', () => {
    expect(catalogSpecOf({ boxCoverage: 15 })).toEqual({ boxCoverage: 15 });
    expect(catalogSpecOf({ boxCoverage: 0 })).toBeNull();
    expect(catalogSpecOf({ boxCoverage: '15' })).toBeNull();
  });

  it('the takeoff map holds each item with a coverage, by lower-case id', () => {
    expect(
      tileBoxCoverage({ [ITEM]: { boxCoverage: 12 }, other: { volts: 120, amps: 15 } }),
    ).toEqual({ [ITEM.toLowerCase()]: 12 });
  });
});
