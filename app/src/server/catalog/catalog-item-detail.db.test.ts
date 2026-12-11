// EZD-1607 (CLAUDE.md rule 4; AC-EZD-1607-1 "Starring an item lists it under Standard spec"; S09 Decisions 8 and 11;
// vault/build/assumptions/EZD-1607.md Settled "Deleting an item that is placed or snapshotted", "Standard spec star";
// 20261205170000_catalog_item_deleted_at.sql): the item detail's server functions through a member's session client.
// One company cannot read, star, edit or delete another company's item; a starred item is in the drawer read as Standard
// spec (drawer-filter's collection); a deleted item leaves the lists and the detail but its row and its install specs
// stay readable by id (placed objects keep working). Expected values from the Settled rows and the policy template.
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { filterDrawer } from '../../components/catalog-drawer/drawer-filter';
import type { Database } from '../db/database.types';
import {
  deleteCatalogItem,
  listCatalogItems,
  loadCatalogSpecs,
  loadDrawerCatalog,
  loadItemDetail,
  updateCatalogItem,
} from './catalog';

const NO_MONEY = { seeCosts: false, seeSell: false };
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

describe('EZD-1607 catalog item detail', () => {
  let tenantA = '';
  let tenantB = '';
  let editor: Session;
  let stranger: Session;
  let itemId = '';

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    const a = await createMember({ tenantId: tenantA, scope: 'all' });
    const b = await createMember({ tenantId: tenantB, scope: 'all' });
    editor = await signIn(a.email);
    stranger = await signIn(b.email);
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, subcategory, name, install_specs)
      values (${tenantA}::uuid, 'plumbing_fixtures', 'sink', 'Undermount sink',
        ${harnessSql().json({ cutout: { width: 30.5, depth: 17.25 } })})
      returning id`;
    itemId = row!.id;
  }, 60000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('another company cannot read, star, edit or delete the item', async () => {
    expect(await loadItemDetail(db(stranger), itemId, NO_MONEY)).toBeNull();
    expect(await updateCatalogItem(db(stranger), itemId, { isStandardSpec: true, name: 'Taken' }, NO_MONEY)).toBeNull();
    expect(await deleteCatalogItem(db(stranger), itemId)).toBeNull();
    // A direct write through their own session touches nothing either.
    const upd = await stranger.serverDb
      .from('catalog_item')
      .update({ deleted_at: new Date().toISOString(), is_standard_spec: true })
      .eq('id', itemId)
      .select('id');
    expect(upd.error).toBeNull();
    expect(upd.data).toEqual([]);
    const [row] = await harnessSql()<{ name: string; starred: boolean; deleted: boolean }[]>`
      select name, is_standard_spec as starred, deleted_at is not null as deleted
      from public.catalog_item where id = ${itemId}::uuid`;
    expect(row).toEqual({ name: 'Undermount sink', starred: false, deleted: false });
  });

  it('AC-EZD-1607-1: starred, the item is listed under Standard spec', async () => {
    const before = await loadDrawerCatalog(db(editor), { withCost: false, withSell: false });
    const ctx = { projectId: null, placedIds: new Set<string>(), now: new Date(), recentWindowDays: 30 };
    const standard = { source: { kind: 'collection', collection: 'standard' } as const, sub: null, leadTime: false, query: '' };
    expect(filterDrawer(before.items, standard, ctx).shown.map((i) => i.id)).not.toContain(itemId);
    const saved = await updateCatalogItem(db(editor), itemId, { isStandardSpec: true }, NO_MONEY);
    expect(saved?.fields).toEqual(['isStandardSpec']);
    expect(saved?.item.isStandardSpec).toBe(true);
    const after = await loadDrawerCatalog(db(editor), { withCost: false, withSell: false });
    expect(filterDrawer(after.items, standard, ctx).shown.map((i) => i.id)).toContain(itemId);
  });

  it('a deleted item leaves the drawer and the detail; the plain list marks it deleted; its row and install specs stay readable by id', async () => {
    const gone = await deleteCatalogItem(db(editor), itemId);
    expect(gone).toEqual({ tenantId: tenantA, projectId: null, category: 'plumbing_fixtures' });
    expect(await deleteCatalogItem(db(editor), itemId)).toBeNull();
    expect(await loadItemDetail(db(editor), itemId, NO_MONEY)).toBeNull();
    expect(await updateCatalogItem(db(editor), itemId, { name: 'Back' }, NO_MONEY)).toBeNull();
    const drawer = await loadDrawerCatalog(db(editor), { withCost: false, withSell: false });
    expect(drawer.items.map((i) => i.id)).not.toContain(itemId);
    // The plain list (names and cost of items already in use) keeps it, marked deleted; a live item has no mark.
    const listed = await listCatalogItems(db(editor));
    expect(listed.find((i) => i.id === itemId)).toMatchObject({ name: 'Undermount sink', deleted: true });
    expect(listed.filter((i) => i.id !== itemId).every((i) => !('deleted' in i))).toBe(true);
    const byId = await editor.serverDb.from('catalog_item').select('name').eq('id', itemId).single();
    expect(byId.data).toEqual({ name: 'Undermount sink' });
    expect((await loadCatalogSpecs(db(editor)))[itemId]).toEqual({ cutout: { width: 30.5, depth: 17.25 } });
  });
});
