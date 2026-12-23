// EZD-3029 (AC-EZD-3029-1..3; CLAUDE.md rule 4; 2.5D model build spec "Model data > Catalog item": "Takeoff items it
// adds", "Items it creates on other sheets (a dishwasher adds a dedicated circuit and a supply and drain)"; audit decision
// row "Spec Q8"; 20261220140000_catalog_item_creates_takeoff.sql): the catalog item's created items and takeoff items
// through a member's session client and the database checks. Expected values: the AC's item (creates circuit,
// water_supply, drain; one takeoff item unit EA quantity 1), the ticket's limits (a list of up to 8 created items and up
// to 20 takeoff items; the database holds the list type and length), and the existing row policies (one company never
// reads or changes another's row).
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

const CREATES = [
  { kind: 'circuit' as const },
  { kind: 'water_supply' as const },
  { kind: 'drain' as const },
];
const TAKEOFF = [{ name: 'Dishwasher install kit', unit: 'EA' as const, quantity: 1 }];

describe('EZD-3029 catalog item created items and takeoff items', () => {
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

  it('AC-EZD-3029-1: an item saved with created items and a takeoff item reads back with both lists in order', async () => {
    const made = await createCatalogItem(
      db(editor),
      typed('Dishwasher 24', { creates: CREATES, takeoffItems: TAKEOFF }),
      NO_MONEY,
    );
    expect(made).not.toBeNull();
    itemId = made!.item.id;
    const detail = await loadItemDetail(db(editor), itemId, NO_MONEY);
    expect(detail?.creates).toEqual([
      { kind: 'circuit' },
      { kind: 'water_supply' },
      { kind: 'drain' },
    ]);
    expect(detail?.takeoffItems).toEqual([
      { name: 'Dishwasher install kit', unit: 'EA', quantity: 1 },
    ]);
    const [row] = await harnessSql()<Record<string, unknown>[]>`
      select creates, takeoff_items from public.catalog_item where id = ${itemId}::uuid`;
    expect(row).toEqual({
      creates: [{ kind: 'circuit' }, { kind: 'water_supply' }, { kind: 'drain' }],
      takeoff_items: [{ name: 'Dishwasher install kit', unit: 'EA', quantity: 1 }],
    });
  });

  it('AC-EZD-3029-1: an item detail save changes the lists; the same lists change nothing; an item with neither reads null', async () => {
    const reordered = [
      { kind: 'drain' as const },
      { kind: 'water_supply' as const },
      { kind: 'circuit' as const },
    ];
    const saved = await updateCatalogItem(db(editor), itemId, { creates: reordered }, NO_MONEY);
    expect(saved?.fields).toEqual(['creates']);
    expect(saved?.item.creates).toEqual([
      { kind: 'drain' },
      { kind: 'water_supply' },
      { kind: 'circuit' },
    ]);
    expect(saved?.item.takeoffItems).toEqual([
      { name: 'Dishwasher install kit', unit: 'EA', quantity: 1 },
    ]);
    const back = await updateCatalogItem(db(editor), itemId, { creates: CREATES }, NO_MONEY);
    expect(back?.fields).toEqual(['creates']);
    const same = await updateCatalogItem(
      db(editor),
      itemId,
      { creates: CREATES, takeoffItems: TAKEOFF },
      NO_MONEY,
    );
    expect(same?.fields).toEqual([]);
    const plain = await loadItemDetail(db(editor), plainId, NO_MONEY);
    expect(plain).toMatchObject({ id: plainId, creates: null, takeoffItems: null });
    const drawer = await loadDrawerCatalog(db(editor), { withCost: false, withSell: false });
    const item = drawer.items.find((i) => i.id === itemId);
    expect(item).toMatchObject({ name: 'Dishwasher 24' });
    // EZD-3034: the drawer sends the creates list (a dropped appliance makes its items); takeoff items stay on the detail.
    expect(item?.creates).toEqual(CREATES);
    expect(item).not.toHaveProperty('takeoffItems');
    const plainCard = drawer.items.find((i) => i.id === plainId);
    expect(plainCard).not.toHaveProperty('creates');
  });

  it('the database refuses a list that is not a list or is too long', async () => {
    const sql = harnessSql();
    // The value is sent as text and cast, so it arrives as the value itself (not a jsonb string).
    const write = (column: 'creates' | 'takeoff_items', value: unknown) =>
      sql.unsafe(`update public.catalog_item set ${column} = $1::text::jsonb where id = $2::uuid`, [
        JSON.stringify(value),
        plainId,
      ]);
    const refused = async (column: 'creates' | 'takeoff_items', value: unknown) => {
      await expect(
        write(column, value),
        `${column} = ${JSON.stringify(value)}`,
      ).rejects.toMatchObject({
        code: '23514',
      });
    };
    const kinds = (n: number) => Array.from({ length: n }, () => ({ kind: 'circuit' }));
    const lines = (n: number) =>
      Array.from({ length: n }, (_, i) => ({ name: `Line ${i + 1}`, unit: 'EA', quantity: 1 }));
    // Allowed: up to 8 created items, up to 20 takeoff items, an empty list, and null.
    await write('creates', kinds(8));
    await write('takeoff_items', lines(20));
    const [sent] = await sql<{ c: string; n: number; t: number }[]>`
      select jsonb_typeof(creates) as c, jsonb_array_length(creates) as n, jsonb_array_length(takeoff_items) as t
      from public.catalog_item where id = ${plainId}::uuid`;
    expect(sent).toEqual({ c: 'array', n: 8, t: 20 });
    await write('creates', []);
    await write('takeoff_items', []);
    // A ninth created item, a 21st takeoff item, and values that are not lists.
    await refused('creates', kinds(9));
    await refused('takeoff_items', lines(21));
    await refused('creates', { kind: 'circuit' });
    await refused('creates', 'circuit');
    await refused('creates', 3);
    await refused('takeoff_items', { name: 'Kit', unit: 'EA', quantity: 1 });
    await refused('takeoff_items', true);
    await sql`update public.catalog_item set creates = null, takeoff_items = null where id = ${plainId}::uuid`;
  });

  it('AC-EZD-3029-3: another company cannot read or change the created items or takeoff items', async () => {
    expect(await loadItemDetail(db(stranger), itemId, NO_MONEY)).toBeNull();
    expect(
      await updateCatalogItem(
        db(stranger),
        itemId,
        {
          creates: [{ kind: 'gas' }],
          takeoffItems: [{ name: 'Gas valve', unit: 'EA', quantity: 2 }],
        },
        NO_MONEY,
      ),
    ).toBeNull();
    const read = await stranger.serverDb
      .from('catalog_item')
      .select('id, creates, takeoff_items')
      .eq('id', itemId);
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);
    const upd = await stranger.serverDb
      .from('catalog_item')
      .update({ creates: null, takeoff_items: null })
      .eq('id', itemId)
      .select('id');
    expect(upd.data ?? []).toEqual([]);
    const [row] = await harnessSql()<Record<string, unknown>[]>`
      select creates, takeoff_items from public.catalog_item where id = ${itemId}::uuid`;
    expect(row).toEqual({
      creates: [{ kind: 'circuit' }, { kind: 'water_supply' }, { kind: 'drain' }],
      takeoff_items: [{ name: 'Dishwasher install kit', unit: 'EA', quantity: 1 }],
    });
  });
});
