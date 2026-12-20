// EZD-3027 (AC-EZD-3027-1..3; CLAUDE.md rule 4; 2.5D model build spec "Model data > Catalog item";
// 20261219150000_catalog_item_view_data.sql): the catalog item's view data through a member's session client and the
// database checks. Expected values: the AC's item (box shape; plan_symbols floor_plan cabinet_box, electrical
// dedicated_circuit, plumbing supply_drain_tag; mounting height 16; discipline and layer electrical), the spec's sheet
// roles, disciplines and layers, and the existing row policies (one company never reads or changes another's row).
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

const VIEW = {
  shape: { kind: 'box' as const },
  planSymbols: {
    floor_plan: 'cabinet_box',
    electrical: 'dedicated_circuit',
    plumbing: 'supply_drain_tag',
  },
  elevationSymbol: 'dishwasher_front',
  mountingHeight: 16,
  discipline: 'electrical' as const,
  layer: 'electrical' as const,
};

describe('EZD-3027 catalog item view data', () => {
  let tenantA = '';
  let tenantB = '';
  let editor: Session;
  let stranger: Session;
  let viewId = '';
  let plainId = '';

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    const a = await createMember({ tenantId: tenantA, scope: 'all' });
    const b = await createMember({ tenantId: tenantB, scope: 'all' });
    editor = await signIn(a.email);
    stranger = await signIn(b.email);
    const [plain] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, subcategory, name, width, depth, height, install_specs)
      values (${tenantA}::uuid, 'plumbing_fixtures', 'sink', 'Undermount sink', 30.5, 17.25, 9,
        ${harnessSql().json({ cutout: { width: 30.5, depth: 17.25 } })})
      returning id`;
    plainId = plain!.id;
  }, 60000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-3027-1: an item saved with every view field reads back with every value', async () => {
    const made = await createCatalogItem(db(editor), typed('Dishwasher 24', VIEW), NO_MONEY);
    expect(made).not.toBeNull();
    viewId = made!.item.id;
    const detail = await loadItemDetail(db(editor), viewId, NO_MONEY);
    expect(detail).toMatchObject({ ...VIEW, width: 24, depth: 24, height: 34.5 });
    const [row] = await harnessSql()<Record<string, unknown>[]>`
      select shape, plan_symbols, elevation_symbol, mounting_height::float8 as mounting_height, discipline, layer
      from public.catalog_item where id = ${viewId}::uuid`;
    expect(row).toEqual({
      shape: { kind: 'box' },
      plan_symbols: {
        floor_plan: 'cabinet_box',
        electrical: 'dedicated_circuit',
        plumbing: 'supply_drain_tag',
      },
      elevation_symbol: 'dishwasher_front',
      mounting_height: 16,
      discipline: 'electrical',
      layer: 'electrical',
    });
  });

  it('AC-EZD-3027-2: the database refuses values outside the checks', async () => {
    const sql = harnessSql();
    const refused = async (column: string, value: unknown) => {
      const isJson = ['shape', 'plan_symbols'].includes(column);
      const json = isJson ? JSON.stringify(value) : String(value);
      const cast = isJson ? 'jsonb' : column === 'mounting_height' ? 'numeric' : 'text';
      await expect(
        sql.unsafe(`update public.catalog_item set ${column} = $1::${cast} where id = $2::uuid`, [
          json,
          plainId,
        ]),
        `${column} = ${json}`,
      ).rejects.toMatchObject({ code: '23514' });
    };
    await refused('layer', 'roof');
    await refused('discipline', 'mechanical');
    await refused('mounting_height', '0');
    await refused('mounting_height', '-4');
    await refused('plan_symbols', ['cabinet_box']);
    await refused('plan_symbols', 'cabinet_box');
    await refused('plan_symbols', { roof: 'vent_cap' });
    await refused('plan_symbols', { floor_plan: 3 });
    await refused('plan_symbols', { floor_plan: '  ' });
    await refused('shape', { kind: 'cylinder' });
    await refused('shape', { kind: 'mesh' });
    await refused('shape', { width: 24 });
    await refused('elevation_symbol', ' ');
    // Every allowed role, discipline and layer is taken.
    for (const layer of [
      'walls',
      'demo',
      'doors_windows',
      'base_cabinets',
      'wall_cabinets',
      'tall_cabinets',
      'electrical',
      'lighting',
      'plumbing',
      'dimensions',
    ]) {
      await sql`update public.catalog_item set layer = ${layer} where id = ${viewId}::uuid`;
    }
    for (const discipline of ['electrical', 'lighting', 'plumbing']) {
      await sql`update public.catalog_item set discipline = ${discipline} where id = ${viewId}::uuid`;
    }
    await sql`update public.catalog_item set plan_symbols = ${sql.json({
      floor_plan: 'a',
      demo: 'b',
      electrical: 'c',
      plumbing: 'd',
      cabinets: 'e',
    })}, shape = ${sql.json({ kind: 'mesh', path: 'meshes/dw.glb' })}, layer = 'electrical', discipline = 'electrical'
      where id = ${viewId}::uuid`;
    await sql`update public.catalog_item set shape = ${sql.json({ kind: 'box' })} where id = ${viewId}::uuid`;
  });

  it('AC-EZD-3027-3: another company cannot read or change the view data', async () => {
    expect(await loadItemDetail(db(stranger), viewId, NO_MONEY)).toBeNull();
    expect(
      await updateCatalogItem(
        db(stranger),
        viewId,
        { layer: 'lighting', mountingHeight: 48 },
        NO_MONEY,
      ),
    ).toBeNull();
    const read = await stranger.serverDb
      .from('catalog_item')
      .select('id, shape, plan_symbols, layer')
      .eq('id', viewId);
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);
    const upd = await stranger.serverDb
      .from('catalog_item')
      .update({
        layer: 'lighting',
        discipline: 'lighting',
        mounting_height: 48,
        plan_symbols: {},
        shape: null,
      })
      .eq('id', viewId)
      .select('id');
    expect(upd.data ?? []).toEqual([]);
    const [row] = await harnessSql()<Record<string, unknown>[]>`
      select layer, discipline, mounting_height::float8 as mounting_height, shape is not null as has_shape
      from public.catalog_item where id = ${viewId}::uuid`;
    expect(row).toEqual({
      layer: 'electrical',
      discipline: 'electrical',
      mounting_height: 16,
      has_shape: true,
    });
    // The owner still edits it.
    const saved = await updateCatalogItem(db(editor), viewId, { mountingHeight: 18 }, NO_MONEY);
    expect(saved?.item.mountingHeight).toBe(18);
    expect(saved?.fields).toEqual(['mountingHeight']);
  });

  it('AC-EZD-3027-3: an item with every view column null reads as before', async () => {
    const detail = await loadItemDetail(db(editor), plainId, NO_MONEY);
    expect(detail).toMatchObject({
      id: plainId,
      name: 'Undermount sink',
      width: 30.5,
      depth: 17.25,
      height: 9,
      installSpecs: { cutout: { width: 30.5, depth: 17.25 } },
      shape: null,
      planSymbols: null,
      elevationSymbol: null,
      mountingHeight: null,
      discipline: null,
      layer: null,
    });
    const drawer = await loadDrawerCatalog(db(editor), { withCost: false, withSell: false });
    const item = drawer.items.find((i) => i.id === plainId);
    expect(item).toMatchObject({ name: 'Undermount sink', width: 30.5, depth: 17.25, height: 9 });
    for (const key of [
      'shape',
      'planSymbols',
      'elevationSymbol',
      'mountingHeight',
      'discipline',
      'layer',
    ]) {
      expect(item).not.toHaveProperty(key);
    }
  });
});
