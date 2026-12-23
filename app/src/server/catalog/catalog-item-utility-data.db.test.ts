// EZD-3028 (AC-EZD-3028-1..3; CLAUDE.md rule 4; 2.5D model build spec "Model data > Catalog item": electrical data (VA,
// voltage, dedicated circuit), plumbing data (fixture units, supply and drain sizes);
// 20261220090000_catalog_item_utility_data.sql): the catalog item's electrical and plumbing data through a member's
// session client and the database checks. Expected values: the AC's item (electrical va 1200, volts 120, dedicated;
// plumbing fixtureUnits 2, supplySize 0.5, drainSize 1.5), the AC's refused values (volts 208, a negative va, a
// dedicated that is not true or false, a negative fixtureUnits, a supplySize of 0), the ticket's volts 120 or 240, and
// the existing row policies (one company never reads or changes another's row).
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
import type { Database } from '../db/database.types';
import {
  createCatalogItem,
  loadDrawerCatalog,
  loadItemDetail,
  updateCatalogItem,
  type NewItemInput,
} from './catalog';

const NO_MONEY = { seeCosts: false, seeSell: false };
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

const typed = (name: string, extra: Partial<NewItemInput> = {}): NewItemInput => ({
  projectId: null,
  library: true,
  readId: null,
  name,
  category: 'appliances',
  subcategory: null,
  brand: null,
  model: null,
  sku: null,
  finish: null,
  width: 24,
  depth: 24,
  height: 34.5,
  leadTimeText: null,
  leadTimeDays: null,
  supplier: null,
  allowanceCategory: null,
  sourceUrl: null,
  installSpecs: {},
  aiConfidence: {},
  ...extra,
});

const ELECTRICAL = { va: 1200, volts: 120 as const, dedicated: true };
const PLUMBING = { fixtureUnits: 2, supplySize: 0.5, drainSize: 1.5 };

describe('EZD-3028 catalog item electrical and plumbing data', () => {
  let tenantA = '';
  let tenantB = '';
  let editor: Session;
  let stranger: Session;
  let itemId = '';
  let plainId = '';

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    const a = await createMember({ tenantId: tenantA, scope: 'all' });
    const b = await createMember({ tenantId: tenantB, scope: 'all' });
    editor = await signIn(a.email);
    stranger = await signIn(b.email);
    const [plain] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name, width, depth, height)
      values (${tenantA}::uuid, 'plumbing_fixtures', 'Undermount sink', 30.5, 17.25, 9)
      returning id`;
    plainId = plain!.id;
  }, 60000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-3028-1: an item saved with electrical and plumbing data reads back with every value', async () => {
    const made = await createCatalogItem(
      db(editor),
      typed('Dishwasher 24', { electrical: ELECTRICAL, plumbing: PLUMBING }),
      NO_MONEY,
    );
    expect(made).not.toBeNull();
    itemId = made!.item.id;
    const detail = await loadItemDetail(db(editor), itemId, NO_MONEY);
    expect(detail?.electrical).toEqual({ va: 1200, volts: 120, dedicated: true });
    expect(detail?.plumbing).toEqual({ fixtureUnits: 2, supplySize: 0.5, drainSize: 1.5 });
    const [row] = await harnessSql()<Record<string, unknown>[]>`
      select electrical, plumbing from public.catalog_item where id = ${itemId}::uuid`;
    expect(row).toEqual({
      electrical: { va: 1200, volts: 120, dedicated: true },
      plumbing: { fixtureUnits: 2, supplySize: 0.5, drainSize: 1.5 },
    });
  });

  it('AC-EZD-3028-1: an item detail save changes the values; an item with neither reads null', async () => {
    const saved = await updateCatalogItem(
      db(editor),
      itemId,
      { electrical: { va: 1200, volts: 240, dedicated: false } },
      NO_MONEY,
    );
    expect(saved?.fields).toEqual(['electrical']);
    expect(saved?.item.electrical).toEqual({ va: 1200, volts: 240, dedicated: false });
    expect(saved?.item.plumbing).toEqual({ fixtureUnits: 2, supplySize: 0.5, drainSize: 1.5 });
    const same = await updateCatalogItem(db(editor), itemId, { plumbing: PLUMBING }, NO_MONEY);
    expect(same?.fields).toEqual([]);
    const plain = await loadItemDetail(db(editor), plainId, NO_MONEY);
    expect(plain).toMatchObject({ id: plainId, electrical: null, plumbing: null });
    const drawer = await loadDrawerCatalog(db(editor), { withCost: false, withSell: false });
    const item = drawer.items.find((i) => i.id === itemId);
    expect(item).toMatchObject({ name: 'Dishwasher 24' });
    // EZD-3034: the drawer sends the electrical data (a dropped appliance sizes its circuit); plumbing stays on the detail.
    expect(item?.electrical).toEqual({ va: 1200, volts: 240, dedicated: false });
    expect(item).not.toHaveProperty('plumbing');
    expect(drawer.items.find((i) => i.id === plainId)).not.toHaveProperty('electrical');
  });

  it('AC-EZD-3028-2: the database refuses values outside the checks', async () => {
    const sql = harnessSql();
    // The value is sent as text and cast, so it arrives as the object itself (not a jsonb string).
    const write = (column: 'electrical' | 'plumbing', value: unknown) =>
      sql.unsafe(`update public.catalog_item set ${column} = $1::text::jsonb where id = $2::uuid`, [
        JSON.stringify(value),
        plainId,
      ]);
    const refused = async (column: 'electrical' | 'plumbing', value: unknown) => {
      await expect(write(column, value), `${column} = ${JSON.stringify(value)}`).rejects.toMatchObject({
        code: '23514',
      });
    };
    // The helper sends real objects: a valid value through it is stored as an object.
    await write('electrical', { va: 1200, volts: 120, dedicated: true });
    await write('plumbing', { fixtureUnits: 2, supplySize: 0.5, drainSize: 1.5 });
    const [sent] = await sql<{ e: string; p: string; va: number }[]>`
      select jsonb_typeof(electrical) as e, jsonb_typeof(plumbing) as p, (electrical ->> 'va')::float8 as va
      from public.catalog_item where id = ${plainId}::uuid`;
    expect(sent).toEqual({ e: 'object', p: 'object', va: 1200 });
    // The AC's five.
    await refused('electrical', { va: 1200, volts: 208, dedicated: true });
    await refused('electrical', { va: -1, volts: 120, dedicated: true });
    await refused('electrical', { va: 1200, volts: 120, dedicated: 'yes' });
    await refused('plumbing', { fixtureUnits: -1, supplySize: 0.5, drainSize: 1.5 });
    await refused('plumbing', { fixtureUnits: 2, supplySize: 0, drainSize: 1.5 });
    // The rest of the shapes: types, missing and extra keys, other sizes not positive.
    await refused('electrical', { va: 1200, volts: 120, dedicated: 1 });
    await refused('electrical', { va: 1200, volts: 120, dedicated: null });
    await refused('electrical', { va: '1200', volts: 120, dedicated: true });
    await refused('electrical', { va: 1200, volts: '120', dedicated: true });
    await refused('electrical', { va: 1200, volts: 120 });
    await refused('electrical', {});
    await refused('electrical', { volts: 120, dedicated: true });
    await refused('electrical', { va: 1200, dedicated: true });
    await refused('plumbing', {});
    await refused('plumbing', { supplySize: 0.5, drainSize: 1.5 });
    await refused('plumbing', { fixtureUnits: 2, drainSize: 1.5 });
    await refused('electrical', { va: 1200, volts: 120, dedicated: true, amps: 10 });
    await refused('electrical', [1200, 120, true]);
    await refused('plumbing', { fixtureUnits: 2, supplySize: 0.5, drainSize: 0 });
    await refused('plumbing', { fixtureUnits: 2, supplySize: -0.5, drainSize: 1.5 });
    await refused('plumbing', { fixtureUnits: 2, supplySize: '0.5', drainSize: 1.5 });
    await refused('plumbing', { fixtureUnits: 2, supplySize: 0.5 });
    await refused('plumbing', { fixtureUnits: 2, supplySize: 0.5, drainSize: 1.5, vent: 1.5 });
    await refused('plumbing', 2);
    // Allowed: both volts, a va and fixture units of 0, and null.
    for (const volts of [120, 240]) {
      await sql`update public.catalog_item set electrical = ${sql.json({ va: 0, volts, dedicated: false })}
        where id = ${plainId}::uuid`;
    }
    await sql`update public.catalog_item set plumbing = ${sql.json({ fixtureUnits: 0, supplySize: 0.375, drainSize: 1.25 })}
      where id = ${plainId}::uuid`;
    await sql`update public.catalog_item set electrical = null, plumbing = null where id = ${plainId}::uuid`;
  });

  it('AC-EZD-3028-3: another company cannot read or change the electrical or plumbing data', async () => {
    expect(await loadItemDetail(db(stranger), itemId, NO_MONEY)).toBeNull();
    expect(
      await updateCatalogItem(
        db(stranger),
        itemId,
        {
          electrical: { va: 0, volts: 120, dedicated: false },
          plumbing: { fixtureUnits: 9, supplySize: 1, drainSize: 3 },
        },
        NO_MONEY,
      ),
    ).toBeNull();
    const read = await stranger.serverDb
      .from('catalog_item')
      .select('id, electrical, plumbing')
      .eq('id', itemId);
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);
    const upd = await stranger.serverDb
      .from('catalog_item')
      .update({ electrical: null, plumbing: null })
      .eq('id', itemId)
      .select('id');
    expect(upd.data ?? []).toEqual([]);
    const [row] = await harnessSql()<Record<string, unknown>[]>`
      select electrical, plumbing from public.catalog_item where id = ${itemId}::uuid`;
    expect(row).toEqual({
      electrical: { va: 1200, volts: 240, dedicated: false },
      plumbing: { fixtureUnits: 2, supplySize: 0.5, drainSize: 1.5 },
    });
  });
});
