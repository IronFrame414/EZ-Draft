// EZD-1617 (AC-EZD-1617-1 "Changing the Tile markup changes the sell price only for tile items"; S15e Pricing "Default
// markup % | One markup % per category. Sell price = cost x (1 + markup) | Hidden without See sell prices"; S09
// Decision 4; 13b R2; CLAUDE.md rule 4). Expected values come from vault/build/assumptions/EZD-1617.md Settled rows:
// "a tile item and a cabinet item, cost 100.00, both with no markup; set Tile markup to 30 → tile sell 130.00, cabinet
// unchanged"; "Items with their own markup keep theirs. Project price snapshots do not change"; "New items with no
// markup take the category's"; sell rounded half up to the cent (EZD-1605): 33.33 × 1.225 = 40.829 25 → 40.83.
// Calls go through the gated serverDb.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import type { Database } from '../db/database.types';
import { createCatalogItem, type NewItemInput } from './catalog';
import { loadCatalogSettings } from './catalog-settings';

type Err = { code?: string; message?: string } | null;
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

describe('EZD-1617 category markup', () => {
  let tenantA = '';
  let tenantB = '';
  let projectA = '';
  let owner: Session; // settings_catalog + see_sell_prices + see_company_costs, company A
  let noSell: Session; // settings_catalog only, company A
  let ownerB: Session; // settings_catalog + see_sell_prices, company B

  const save = async (s: Session, settings: unknown) => {
    const r = await s.serverDb.rpc('save_catalog_settings', { p_settings: settings as never });
    return { data: r.data as { tenant_id: string; changed: string[] }[] | null, error: r.error as Err };
  };
  const item = async (
    tenant: string,
    category: string,
    cost: number | null,
    extra: { markup?: number; sell?: number; deleted?: boolean } = {},
  ) =>
    (
      await harnessSql()<{ id: string }[]>`
        insert into public.catalog_item (tenant_id, category, name, unit_cost, markup_pct, sell_price, deleted_at)
        values (${tenant}::uuid, ${category}, 'Item', ${cost}, ${extra.markup ?? null}, ${extra.sell ?? null},
          ${extra.deleted ? new Date() : null})
        returning id`
    )[0]!.id;
  const sellOf = async (id: string) => {
    const [r] = await harnessSql()<{ sell: string | null }[]>`
      select sell_price::text as sell from public.catalog_item where id = ${id}::uuid`;
    return r?.sell ?? null;
  };
  const markupOf = async (tenant: string, key: string) => {
    const [r] = await harnessSql()<{ m: string | null }[]>`
      select markup_pct::text as m from public.catalog_category where tenant_id = ${tenant}::uuid and key = ${key}`;
    return r?.m ?? null;
  };

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    [projectA] = (await createProjects(tenantA, 1)) as [string];
    const m1 = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, m1.membershipId, [
      'view_projects',
      'settings_catalog',
      'see_sell_prices',
      'see_company_costs',
      'edit_catalog',
    ]);
    owner = await signIn(m1.email);
    const m2 = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, m2.membershipId, ['view_projects', 'settings_catalog']);
    noSell = await signIn(m2.email);
    const m3 = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, m3.membershipId, ['view_projects', 'settings_catalog', 'see_sell_prices']);
    ownerB = await signIn(m3.email);
  }, 60000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-1617-1: setting the Tile markup to 30 changes the sell price only for tile items', async () => {
    const tile = await item(tenantA, 'tile', 100);
    const cabinet = await item(tenantA, 'cabinets', 100);
    const ownMarkup = await item(tenantA, 'tile', 100, { markup: 10, sell: 110 });
    const noCost = await item(tenantA, 'tile', null, { sell: 55 });
    const gone = await item(tenantA, 'tile', 100, { deleted: true });
    // A project price snapshot of the tile item (EZD-1608: only an accepted refresh changes it).
    await harnessSql()`
      insert into public.project_price_snapshot (tenant_id, project_id, catalog_item_id, unit_cost, sell_price)
      values (${tenantA}::uuid, ${projectA}::uuid, ${tile}::uuid, 100, 120)`;

    const r = await save(owner, { categories: [{ key: 'tile', name: null, allowance: null, markup: 30 }] });
    expect(r.error).toBeNull();
    expect(r.data?.[0]?.changed).toEqual(['categories']);

    expect(await markupOf(tenantA, 'tile')).toBe('30.00');
    expect(await sellOf(tile)).toBe('130.00');
    expect(await sellOf(cabinet)).toBeNull();
    expect(await sellOf(ownMarkup)).toBe('110.00');
    expect(await sellOf(noCost)).toBe('55.00');
    expect(await sellOf(gone)).toBeNull();
    const [snap] = await harnessSql()<{ sell: string }[]>`
      select sell_price::text as sell from public.project_price_snapshot where catalog_item_id = ${tile}::uuid`;
    expect(snap?.sell).toBe('120.00');
  });

  it('a markup is rounded half up to the cent: cost 33.33 at 22.5% sells at 40.83', async () => {
    const lamp = await item(tenantA, 'lighting', 33.33);
    const r = await save(owner, { categories: [{ key: 'lighting', name: null, allowance: null, markup: 22.5 }] });
    expect(r.error).toBeNull();
    expect(await sellOf(lamp)).toBe('40.83');
  });

  it('a custom category takes a markup too; a row without the key keeps the saved markup', async () => {
    const added = await save(owner, {
      categories: [{ key: null, name: 'Shelving + brackets', allowance: null, markup: 25 }],
    });
    expect(added.error).toBeNull();
    const [row] = await harnessSql()<{ key: string; m: string }[]>`
      select key, markup_pct::text as m from public.catalog_category
      where tenant_id = ${tenantA}::uuid and is_custom`;
    expect(row?.m).toBe('25.00');
    const shelf = await item(tenantA, row!.key, 80);
    const again = await save(owner, {
      categories: [
        { key: row!.key, name: 'Shelving + brackets', allowance: null, markup: 50 },
        { key: 'tile', name: null, allowance: null },
      ],
    });
    expect(again.error).toBeNull();
    expect(await sellOf(shelf)).toBe('120.00');
    expect(await markupOf(tenantA, 'tile')).toBe('30.00');
  });

  it('without See sell prices a markup is refused (42501) and a save without one keeps the markups', async () => {
    const refused = await save(noSell, { categories: [{ key: 'tile', name: null, allowance: null, markup: 5 }] });
    expect(refused.error?.code).toBe('42501');
    expect(await markupOf(tenantA, 'tile')).toBe('30.00');
    // The whole list (a custom category not listed is removed), with no markup on any row.
    const customs = await harnessSql()<{ key: string; name: string }[]>`
      select key, name from public.catalog_category where tenant_id = ${tenantA}::uuid and is_custom`;
    const kept = await save(noSell, {
      allowance_categories: [{ id: null, name: 'Tile' }],
      categories: [
        { key: 'tile', name: null, allowance: 'Tile' },
        ...customs.map((c) => ({ key: c.key, name: c.name, allowance: null })),
      ],
    });
    expect(kept.error).toBeNull();
    expect(await markupOf(tenantA, 'tile')).toBe('30.00');
    expect(await markupOf(tenantA, customs[0]!.key)).toBe('50.00');
  });

  it('a negative markup is refused (22023) and nothing changes', async () => {
    const r = await save(owner, { categories: [{ key: 'tile', name: null, allowance: null, markup: -1 }] });
    expect(r.error?.code).toBe('22023');
    const text = await save(owner, { categories: [{ key: 'tile', name: null, allowance: null, markup: '30' }] });
    expect(text.error?.code).toBe('22023');
    expect(await markupOf(tenantA, 'tile')).toBe('30.00');
  });

  it("another company's markup save never touches company A's markups or items", async () => {
    const tile = await item(tenantA, 'paint', 100);
    const r = await save(ownerB, { categories: [{ key: 'paint', name: null, allowance: null, markup: 90 }] });
    expect(r.error).toBeNull();
    expect(await markupOf(tenantA, 'paint')).toBeNull();
    expect(await markupOf(tenantB, 'paint')).toBe('90.00');
    expect(await sellOf(tile)).toBeNull();
    // Company B reads only its own categories (RLS).
    const seen = await db(ownerB).from('catalog_category').select('tenant_id');
    expect(new Set((seen.data ?? []).map((c) => c.tenant_id))).toEqual(new Set([tenantB]));
  });

  it('the settings read gives markupPct only with See sell prices', async () => {
    const withSell = await loadCatalogSettings(db(owner), { withSell: true });
    expect(withSell.categories.find((c) => c.key === 'tile')?.markupPct).toBe(30);
    expect(withSell.categories.find((c) => c.key === 'hardware')?.markupPct).toBeNull();
    const without = await loadCatalogSettings(db(noSell));
    expect(without.categories.every((c) => !('markupPct' in c))).toBe(true);
  });

  it("a new item with no markup of its own sells at its category's markup; its markup stays empty", async () => {
    const input: NewItemInput = {
      projectId: null,
      library: true,
      readId: null,
      name: 'Subway tile',
      category: 'tile',
      subcategory: null,
      brand: null,
      model: null,
      sku: null,
      finish: null,
      width: null,
      depth: null,
      height: null,
      unitCost: 100,
      markupPct: null,
      leadTimeText: null,
      leadTimeDays: null,
      supplier: null,
      allowanceCategory: null,
      sourceUrl: null,
      installSpecs: {},
      aiConfidence: {},
    };
    const made = await createCatalogItem(db(owner), input, { seeCosts: true, seeSell: true });
    expect(made).not.toBeNull();
    const [row] = await harnessSql()<{ m: string | null; sell: string }[]>`
      select markup_pct::text as m, sell_price::text as sell from public.catalog_item where id = ${made!.item.id}::uuid`;
    expect(row).toEqual({ m: null, sell: '130.00' });
    const own = await createCatalogItem(db(owner), { ...input, markupPct: 10 }, { seeCosts: true, seeSell: true });
    const [ownRow] = await harnessSql()<{ sell: string }[]>`
      select sell_price::text as sell from public.catalog_item where id = ${own!.item.id}::uuid`;
    expect(ownRow?.sell).toBe('110.00');
  });
});
