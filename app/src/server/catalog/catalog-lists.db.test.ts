// EZD-1609 (assumptions EZD-1609 Settled "The S09 free-text Supplier and Allowance category fields ... become pick lists
// from these tables: Supplier from active suppliers, Allowance category from its list. An item with no lead time uses
// its supplier's default lead time, which also feeds 'Lead time under 2 wk'"). Read as a member (gated serverDb).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { loadDrawerCatalog } from './catalog';
import { loadCatalogLists } from './catalog-settings';

describe('EZD-1609 catalog pick lists and supplier lead time', () => {
  let tenantA = '';
  let tenantB = '';
  let member: Session;

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    const m = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, m.membershipId, ['view_projects']);
    member = await signIn(m.email);
    await harnessSql()`
      insert into public.supplier (tenant_id, name, default_lead_time_days, archived_at) values
        (${tenantA}::uuid, 'Stone Yard', 10, null),
        (${tenantA}::uuid, 'Coastal Cabinets', 21, null),
        (${tenantA}::uuid, 'Old Tile Co', 5, now()),
        (${tenantB}::uuid, 'Other Company Supply', 3, null)`;
    await harnessSql()`
      insert into public.allowance_category (tenant_id, name) values
        (${tenantA}::uuid, 'Tile'), (${tenantA}::uuid, 'Cabinets'), (${tenantB}::uuid, 'Elsewhere')`;
    await harnessSql()`
      insert into public.catalog_item (tenant_id, category, name, supplier, lead_time_days) values
        (${tenantA}::uuid, 'countertops', 'Quartz slab', 'stone yard', null),
        (${tenantA}::uuid, 'cabinets', 'Base 30', 'Coastal Cabinets', null),
        (${tenantA}::uuid, 'tile', 'Subway 3x6', 'Stone Yard', 30),
        (${tenantA}::uuid, 'paint', 'Eggshell white', 'Corner store', null)`;
  }, 60000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it("lists the company's active suppliers and its allowance categories, by name", async () => {
    expect(await loadCatalogLists(member.serverDb as never)).toEqual({
      suppliers: [
        { name: 'Coastal Cabinets', leadTimeDays: 21 },
        { name: 'Stone Yard', leadTimeDays: 10 },
      ],
      allowanceCategories: ['Cabinets', 'Tile'],
      // The company has no custom category (custom-category.test.ts covers one).
      categories: [],
    });
  });

  it("an item with no lead time takes its supplier's default (ignoring case); its own lead time wins", async () => {
    const drawer = await loadDrawerCatalog(member.serverDb as never, { withCost: false, withSell: false });
    const lead = (name: string) => drawer.items.find((i) => i.name === name)?.leadTimeDays;
    expect(lead('Quartz slab')).toBe(10);
    expect(lead('Base 30')).toBe(21);
    expect(lead('Subway 3x6')).toBe(30);
    expect(lead('Eggshell white')).toBeNull();
  });
});
