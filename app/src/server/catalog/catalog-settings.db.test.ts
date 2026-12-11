// EZD-1609 (S15e Settings: Catalog; AC-EZD-1609-1 "A custom category in use cannot be removed"; CLAUDE.md rule 4).
// Expected values come from S15e and vault/build/assumptions/EZD-1609.md Settled rows: "Removing a custom category:
// refused while any catalog item (company or project-only) has it, with the count; allowed when none does. Test: custom
// 'Shelving + brackets' with one item is refused; after the item moves to Cabinets, it is removed"; standard categories
// are fixed; allowance category renames update the items' text and removal is refused while used; names unique ignoring
// case; supplier lead time whole days 0-365; writes need settings_catalog. Calls go through the gated serverDb.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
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

type Err = { code?: string; message?: string; details?: string; hint?: string } | null;

describe('EZD-1609 catalog settings', () => {
  let tenantA = '';
  let tenantB = '';
  let projectA = '';
  let owner: Session; // settings_catalog, company A
  let plain: Session; // company A, no settings_catalog
  let ownerB: Session; // settings_catalog, company B

  const save = async (s: Session, settings: unknown) => {
    const r = await s.serverDb.rpc('save_catalog_settings', { p_settings: settings as never });
    return { data: r.data as { tenant_id: string; changed: string[] }[] | null, error: r.error as Err };
  };
  const customs = async (tenant: string) =>
    (
      await harnessSql()<{ key: string; name: string }[]>`
        select key, name from public.catalog_category where tenant_id = ${tenant}::uuid and is_custom order by name`
    ).map((r) => ({ ...r }));
  const insertItem = (tenant: string, category: string, extra: { project?: string; allowance?: string } = {}) =>
    harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, project_id, category, name, allowance_category)
      values (${tenant}::uuid, ${extra.project ?? null}, ${category}, 'Item', ${extra.allowance ?? null})
      returning id`;

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    [projectA] = (await createProjects(tenantA, 1)) as [string];
    const m1 = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, m1.membershipId, ['view_projects', 'settings_catalog']);
    owner = await signIn(m1.email);
    const m2 = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, m2.membershipId, ['view_projects']);
    plain = await signIn(m2.email);
    const m3 = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, m3.membershipId, ['view_projects', 'settings_catalog']);
    ownerB = await signIn(m3.email);
  }, 60000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  describeTenantIsolation('allowance_category', {
    makeRow: (t) => ({ tenant_id: t, name: 'Isolation allowance' }),
  });
  describeTenantIsolation('catalog_category', {
    makeRow: (t) => ({ tenant_id: t, key: 'custom_isolation', name: 'Isolation shelf', is_custom: true }),
  });
  describeTenantIsolation('supplier', {
    makeRow: (t) => ({ tenant_id: t, name: 'Isolation supply', default_lead_time_days: 21 }),
  });

  it('AC-EZD-1609-1: a custom category in use cannot be removed; once unused it is removed', async () => {
    const added = await save(owner, { categories: [{ key: null, name: 'Shelving + brackets', allowance: null }] });
    expect(added.error).toBeNull();
    expect(added.data?.[0]?.changed).toEqual(['categories']);
    const [shelving] = await customs(tenantA);
    expect(shelving?.name).toBe('Shelving + brackets');
    const key = shelving!.key;
    expect(key).toMatch(/^custom_/);

    const [item] = await insertItem(tenantA, key);

    const refused = await save(owner, { categories: [] });
    expect(refused.error?.code).toBe('23503');
    expect(refused.error?.message).toBe('category_in_use');
    expect(refused.error?.details).toBe('1');
    expect(refused.error?.hint).toBe(key);
    expect(await customs(tenantA)).toEqual([{ key, name: 'Shelving + brackets' }]);

    await harnessSql()`update public.catalog_item set category = 'cabinets' where id = ${item!.id}::uuid`;
    const removed = await save(owner, { categories: [] });
    expect(removed.error).toBeNull();
    expect(removed.data?.[0]?.changed).toEqual(['categories']);
    expect(await customs(tenantA)).toEqual([]);
  });

  it('a project-only item also keeps its custom category (company or project-only)', async () => {
    await save(owner, { categories: [{ key: null, name: 'Closet systems', allowance: null }] });
    const [closet] = await customs(tenantA);
    await insertItem(tenantA, closet!.key, { project: projectA });
    const refused = await save(owner, { categories: [] });
    expect(refused.error?.message).toBe('category_in_use');
    expect(refused.error?.details).toBe('1');
  });

  it('catalog_item takes a standard key or a custom key of its own company, nothing else (23514)', async () => {
    const [closet] = await customs(tenantA);
    const codeOf = async (work: PromiseLike<unknown>) => {
      try {
        await work;
        return null;
      } catch (e) {
        return (e as { code?: string }).code ?? 'no_code';
      }
    };
    expect(await codeOf(insertItem(tenantA, 'tile'))).toBeNull();
    expect(await codeOf(insertItem(tenantA, closet!.key))).toBeNull();
    expect(await codeOf(insertItem(tenantB, closet!.key))).toBe('23514');
    expect(await codeOf(insertItem(tenantA, 'custom_nothere'))).toBe('23514');
    expect(await codeOf(insertItem(tenantA, 'furniture'))).toBe('23514');
  });

  it('a custom name may not repeat, ignoring case (23505)', async () => {
    const [closet] = await customs(tenantA);
    const r = await save(owner, {
      categories: [
        { key: closet!.key, name: 'Closet systems', allowance: null },
        { key: null, name: 'closet SYSTEMS', allowance: null },
      ],
    });
    expect(r.error?.code).toBe('23505');
  });

  it('without settings_catalog the save is refused (42501) and nothing changes', async () => {
    const before = await customs(tenantA);
    const r = await save(plain, { categories: [{ key: null, name: 'Nope', allowance: null }] });
    expect(r.error?.code).toBe('42501');
    expect(await customs(tenantA)).toEqual(before);
  });

  it("another company's save never touches company A's rows", async () => {
    const before = await customs(tenantA);
    const r = await save(ownerB, { categories: [] });
    expect(r.error).toBeNull();
    expect(await customs(tenantA)).toEqual(before);
  });

  it('allowance categories: a rename updates the items, removal is refused while used, a category maps to one', async () => {
    const added = await save(owner, {
      allowance_categories: [
        { id: null, name: 'Cabinets' },
        { id: null, name: 'Tile' },
      ],
    });
    expect(added.error).toBeNull();
    expect(added.data?.[0]?.changed).toEqual(['allowance_categories']);
    const rows = await harnessSql()<{ id: string; name: string }[]>`
      select id, name from public.allowance_category where tenant_id = ${tenantA}::uuid order by name`;
    const cab = rows.find((r) => r.name === 'Cabinets')!;
    const tile = rows.find((r) => r.name === 'Tile')!;
    const [item] = await insertItem(tenantA, 'tile', { allowance: 'Tile' });
    // The whole category list is sent: the custom one in use stays listed.
    const [closet] = await customs(tenantA);
    const closetRow = { key: closet!.key, name: closet!.name, allowance: null };

    const renamed = await save(owner, {
      allowance_categories: [
        { id: cab.id, name: 'Cabinets' },
        { id: tile.id, name: 'Tile + stone' },
      ],
    });
    expect(renamed.error).toBeNull();
    const [after] = await harnessSql()<{ allowance_category: string }[]>`
      select allowance_category from public.catalog_item where id = ${item!.id}::uuid`;
    expect(after?.allowance_category).toBe('Tile + stone');

    const refused = await save(owner, { allowance_categories: [{ id: cab.id, name: 'Cabinets' }] });
    expect(refused.error?.message).toBe('allowance_in_use');
    expect(refused.error?.details).toBe('1');

    // The Cabinet category falls under the Cabinets allowance category; while mapped, it cannot be removed.
    const mapped = await save(owner, { categories: [{ key: 'cabinets', allowance: 'Cabinets' }, closetRow] });
    expect(mapped.error).toBeNull();
    const [map] = await harnessSql()<{ allowance_category_id: string }[]>`
      select allowance_category_id from public.catalog_category
      where tenant_id = ${tenantA}::uuid and key = 'cabinets'`;
    expect(map?.allowance_category_id).toBe(cab.id);
    const stillMapped = await save(owner, { allowance_categories: [{ id: tile.id, name: 'Tile + stone' }] });
    expect(stillMapped.error?.message).toBe('allowance_in_use');

    // Unmapped in the same save, it is removed.
    const gone = await save(owner, {
      categories: [{ key: 'cabinets', allowance: null }, closetRow],
      allowance_categories: [{ id: tile.id, name: 'Tile + stone' }],
    });
    expect(gone.error).toBeNull();
    expect([...(gone.data?.[0]?.changed ?? [])].sort()).toEqual(['allowance_categories', 'categories']);
  });

  it('a standard category name is not taken as a custom row; a standard key never has a name', async () => {
    const r = await save(owner, { categories: [{ key: 'tile', name: 'Tiles', allowance: null }] });
    expect(r.error?.code).toBe('22023');
  });

  it('suppliers: added, edited, archived; names unique ignoring case; lead time whole days 0-365', async () => {
    const added = await save(owner, {
      suppliers: [
        { id: null, name: 'Coastal Cabinets', contact: 'Dana', phone: '555-0100', email: null, lead_time_days: 21, archived: false },
        { id: null, name: 'Stone Yard', contact: null, phone: null, email: null, lead_time_days: 10, archived: false },
      ],
    });
    expect(added.error).toBeNull();
    expect(added.data?.[0]?.changed).toEqual(['suppliers']);
    const rows = await harnessSql()<{ id: string; name: string; default_lead_time_days: number }[]>`
      select id, name, default_lead_time_days from public.supplier where tenant_id = ${tenantA}::uuid order by name`;
    expect(rows.map((r) => [r.name, r.default_lead_time_days])).toEqual([
      ['Coastal Cabinets', 21],
      ['Stone Yard', 10],
    ]);
    const stone = rows[1]!;

    const dup = await save(owner, {
      suppliers: [{ id: null, name: 'stone yard', contact: null, phone: null, email: null, lead_time_days: null, archived: false }],
    });
    expect(dup.error?.code).toBe('23505');
    const long = await save(owner, {
      suppliers: [{ id: stone.id, name: 'Stone Yard', contact: null, phone: null, email: null, lead_time_days: 366, archived: false }],
    });
    expect(long.error?.code).toBe('22023');

    const archived = await save(owner, {
      suppliers: [{ id: stone.id, name: 'Stone Yard', contact: null, phone: null, email: null, lead_time_days: 10, archived: true }],
    });
    expect(archived.error).toBeNull();
    const [s] = await harnessSql()<{ archived: boolean }[]>`
      select archived_at is not null as archived from public.supplier where id = ${stone.id}::uuid`;
    expect(s?.archived).toBe(true);

    const same = await save(owner, {
      suppliers: [{ id: stone.id, name: 'Stone Yard', contact: null, phone: null, email: null, lead_time_days: 10, archived: true }],
    });
    expect(same.data?.[0]?.changed).toEqual([]);
  });

  it('catalog_settings_counts counts live items per category, allowance and in all, project-only ones included', async () => {
    const r = await owner.serverDb.rpc('catalog_settings_counts');
    expect(r.error).toBeNull();
    const rows = (r.data ?? []) as { kind: string; key: string; items: number }[];
    const live = await harnessSql()<{ n: number }[]>`
      select count(*)::integer as n from public.catalog_item where tenant_id = ${tenantA}::uuid and deleted_at is null`;
    expect(rows.find((x) => x.kind === 'total')?.items).toBe(live[0]!.n);
    const [closet] = await customs(tenantA);
    // One project-only item (above) and one company item (the trigger test).
    expect(rows.find((x) => x.kind === 'category' && x.key === closet!.key)?.items).toBe(2);
    expect(rows.find((x) => x.kind === 'allowance' && x.key === 'tile + stone')?.items).toBe(1);
  });
});
