// EZD-1602 (S09 Controls "Product card drag"; 03-data-model.md#Q-0704; vault/build/assumptions/EZD-1602.md Settled
// "Fixtures and openings have no catalog link field" and the Open row that replaces its schema step): fixtures and
// openings carry `catalogItemId`, a uuid or null; absent reads as no link, so every stored object stays valid and the
// version stays (migrate.ts rule). The objects are the v7 sample's own range and door.
import { describe, expect, it } from 'vitest';
import { CURRENT_SCHEMA_VERSION } from './migrate';
import { parseStoredObject } from './index';
import v7 from './samples/v7.json';

const ITEM = 'a0000000-0000-4000-8000-000000000001';
type Sample = {
  id: string;
  type: string;
  schema_version: number;
  data: { attributes: Record<string, unknown> };
};
const sample = (type: string): Sample =>
  structuredClone((v7 as unknown as { objects: Sample[] }).objects.find((o) => o.type === type)!);

const withLink = (o: Sample, link: unknown): Sample => ({
  ...o,
  data: { ...o.data, attributes: { ...o.data.attributes, catalogItemId: link } },
});

describe('EZD-1602 catalog link on fixtures and openings', () => {
  it('the version stays 7', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(9); // EZD-3003: the v8 to v9 step
  });

  for (const type of ['fixture', 'opening']) {
    it(`${type}: a uuid, null and no field all parse; the link is kept as given`, () => {
      const base = sample(type);
      expect(parseStoredObject(base).ok).toBe(true);
      for (const link of [ITEM, null]) {
        const r = parseStoredObject(withLink(base, link));
        expect(r.ok).toBe(true);
        if (r.ok)
          expect(
            (r.object.data as { attributes: Record<string, unknown> }).attributes.catalogItemId,
          ).toBe(link);
      }
    });

    it(`${type}: a link that is not a uuid is refused`, () => {
      for (const link of ['p1', '', 7])
        expect(parseStoredObject(withLink(sample(type), link)).ok).toBe(false);
    });
  }
});
