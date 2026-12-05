// EZD-1602 (vault/build/assumptions/EZD-1602.md Settled "Pointers owed to EZD-1602": "(a) ... reads install_specs.cutout
// W × D (entered in EZD-1605) ... tested with an item row written directly. (b) ... reads the linked item's
// install_specs volts and amps"): the plan's read of the install specs (GET /api/catalog?view=specs), through a
// member's session (RLS). Rows are written directly in the EZD-1606 install_specs shape (add-product-fields.ts
// InstallSpecs); another company's item is never read.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
} from '../../../test-harness/rls/fixtures';
import { loadCatalogSpecs } from './catalog';

describe('EZD-1602 catalog install specs read', () => {
  let tenantA = '';
  let tenantB = '';
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    const add = async (key: string, tenant: string, category: string, specs: unknown) => {
      const [row] = await harnessSql()<{ id: string }[]>`
        insert into public.catalog_item (tenant_id, category, subcategory, name, install_specs)
        values (${tenant}::uuid, ${category}, null, ${key}, ${harnessSql().json(specs as never)})
        returning id`;
      ids[key] = row!.id;
    };
    await add('sink', tenantA, 'plumbing_fixtures', { cutout: { width: 31, depth: 17 }, water: true, drain: true });
    await add('dishwasher', tenantA, 'appliances', { volts: 120, amps: 10, water: true });
    await add('plain', tenantA, 'paint', {});
    await add('other', tenantB, 'appliances', { volts: 240, amps: 40 });
  }, 60000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it("a member reads their company's cutout sizes and ratings, nothing else and no other company's", async () => {
    const member = await createMember({ tenantId: tenantA, scope: 'all' });
    const session = await signIn(member.email);
    const specs = await loadCatalogSpecs(session.serverDb as never);
    expect(specs).toEqual({
      [ids.sink!]: { cutout: { width: 31, depth: 17 } },
      [ids.dishwasher!]: { volts: 120, amps: 10 },
    });
  });
});
