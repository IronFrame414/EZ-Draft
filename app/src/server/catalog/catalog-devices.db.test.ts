// EZD-3032 (2.5D model build spec "Model data > Device and fixture", "Model data > Catalog item", "Device mounting
// defaults (editable)", sheet table E1 "Electrical and lighting plan" and P1 "Plumbing plan"; AC-EZD-3032-1..4;
// CLAUDE.md rule 4). Expected values: the ticket's 17 types, EZD-3030's symbol ids, the spec's mounting table
// (receptacle 16, switch, 3-way, dimmer 48, dedicated receptacle 48, wall sconce 66, ice maker box 12) and the
// disciplines the ticket gives (lights and the fan lighting; receptacles and switches electrical; the ice maker box,
// sink, toilet, tub and shower plumbing).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { SYMBOL_IDS } from '@ezdraft/geometry/drawing';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
} from '../../../test-harness/rls/fixtures';
import { TENANT_1_ID } from '../../../test-utils/seed-ids';

// Type (symbol id) -> [category, discipline].
const TYPES: Record<string, [string, string]> = {
  receptacle: ['electrical', 'electrical'],
  receptacle_gfci: ['electrical', 'electrical'],
  receptacle_dedicated: ['electrical', 'electrical'],
  receptacle_floor: ['electrical', 'electrical'],
  switch: ['electrical', 'electrical'],
  switch_3way: ['electrical', 'electrical'],
  switch_dimmer: ['electrical', 'electrical'],
  wall_sconce: ['lighting', 'lighting'],
  recessed_light: ['lighting', 'lighting'],
  pendant: ['lighting', 'lighting'],
  ceiling_fixture: ['lighting', 'lighting'],
  ceiling_fan: ['lighting', 'lighting'],
  ice_maker_box: ['plumbing_fixtures', 'plumbing'],
  sink: ['plumbing_fixtures', 'plumbing'],
  toilet: ['plumbing_fixtures', 'plumbing'],
  tub: ['plumbing_fixtures', 'plumbing'],
  shower: ['plumbing_fixtures', 'plumbing'],
};
const NAMES = Object.keys(TYPES);

// The sheet role each discipline draws on: lights and fans on the electrical and lighting sheet (E1), plumbing on P1.
const ROLE: Record<string, string> = { electrical: 'electrical', lighting: 'electrical', plumbing: 'plumbing' };

type Row = {
  id: string;
  category: string;
  subcategory: string;
  name: string;
  line: string | null;
  plan_symbols: Record<string, string> | null;
  elevation_symbol: string | null;
  mounting_height: string | null;
  discipline: string | null;
  layer: string | null;
};

const rowsOf = (tenant: string) => harnessSql()<Row[]>`
  select id, category, subcategory, name, line, plan_symbols, elevation_symbol, mounting_height::text,
    discipline, layer
  from public.catalog_item
  where tenant_id = ${tenant}::uuid and line = 'Generic' and project_id is null
    and category in ('electrical', 'lighting', 'plumbing_fixtures')`;

const seed = (tenant: string) => harnessSql()`select private.seed_catalog_devices(${tenant}::uuid)`;
const by = (rows: Row[], s: string) => rows.find((r) => r.subcategory === s)!;

describe('EZD-3032 device and fixture types with their symbols', () => {
  let tenantA = '';
  let tenantB = '';

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    for (const t of [tenantA, tenantB]) await seed(t);
  }, 60000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-3032-1: one item per type, a plan symbol for its sheet role and an elevation symbol in SYMBOL_IDS', async () => {
    const ids = new Set<string>(SYMBOL_IDS.map((s) => s.id));
    const rows = await rowsOf(tenantA);
    expect(rows.map((r) => r.subcategory).sort()).toEqual([...NAMES].sort());
    for (const t of NAMES) {
      const mine = rows.filter((r) => r.subcategory === t);
      expect(mine.length, t).toBe(1);
      const r = mine[0]!;
      expect(r.category, t).toBe(TYPES[t]![0]);
      const role = ROLE[TYPES[t]![1]]!;
      expect(r.plan_symbols?.[role], t).toBe(t);
      expect(ids.has(r.plan_symbols![role]!), t).toBe(true);
      expect(r.elevation_symbol, t).toBe(t);
      expect(ids.has(r.elevation_symbol!), t).toBe(true);
      expect(r.name.trim().length, t).toBeGreaterThan(0);
    }
  });

  it('AC-EZD-3032-1: seeding twice adds nothing, and a deleted type is not added again', async () => {
    await seed(tenantA);
    expect((await rowsOf(tenantA)).length).toBe(17);

    const tenant = await createTenant();
    await seed(tenant);
    await harnessSql()`update public.catalog_item set deleted_at = now()
      where tenant_id = ${tenant}::uuid and category = 'plumbing_fixtures' and subcategory = 'toilet'`;
    await seed(tenant);
    expect((await rowsOf(tenant)).length).toBe(17);
  });

  it('the local seed gives Worth Properties (tenant 1) every type once', async () => {
    const rows = await rowsOf(TENANT_1_ID);
    expect(rows.map((r) => r.subcategory).sort()).toEqual([...NAMES].sort());
  });

  it('signup makes new companies with the types (private.create_company calls the seed)', async () => {
    const [{ src }] = await harnessSql()<{ src: string }[]>`
      select pg_get_functiondef('private.create_company(public.company_signup, text, text, timestamptz)'::regprocedure) as src`;
    expect(src).toContain('perform private.seed_catalog_devices(v_tenant);');
    expect(src).toContain('perform private.seed_catalog_appliances(v_tenant);');
    expect(src).toContain('perform private.seed_library_parts(v_tenant);');
  });

  it('AC-EZD-3032-2: mounting heights from the spec table; none for the recessed light and the toilet', async () => {
    const rows = await rowsOf(tenantA);
    const h = (s: string) => (by(rows, s).mounting_height === null ? null : Number(by(rows, s).mounting_height));
    expect(h('receptacle')).toBe(16);
    expect(h('switch')).toBe(48);
    expect(h('switch_3way')).toBe(48);
    expect(h('switch_dimmer')).toBe(48);
    expect(h('receptacle_dedicated')).toBe(48);
    expect(h('wall_sconce')).toBe(66);
    expect(h('ice_maker_box')).toBe(12);
    expect(h('recessed_light')).toBeNull();
    expect(h('toilet')).toBeNull();
  });

  it('AC-EZD-3032-3: discipline and layer per type', async () => {
    const rows = await rowsOf(tenantA);
    for (const t of ['recessed_light', 'pendant', 'ceiling_fixture', 'wall_sconce', 'ceiling_fan']) {
      expect([by(rows, t).discipline, by(rows, t).layer], t).toEqual(['lighting', 'lighting']);
    }
    for (const t of ['receptacle', 'receptacle_gfci', 'receptacle_dedicated', 'receptacle_floor']) {
      expect([by(rows, t).discipline, by(rows, t).layer], t).toEqual(['electrical', 'electrical']);
    }
    for (const t of ['switch', 'switch_3way', 'switch_dimmer']) {
      expect([by(rows, t).discipline, by(rows, t).layer], t).toEqual(['electrical', 'electrical']);
    }
    for (const t of ['ice_maker_box', 'sink', 'toilet', 'tub', 'shower']) {
      expect([by(rows, t).discipline, by(rows, t).layer], t).toEqual(['plumbing', 'plumbing']);
    }
  });

  it('the electrical category is a standard category for catalog_category too', async () => {
    const tenant = await createTenant();
    await harnessSql()`insert into public.catalog_category (tenant_id, key) values (${tenant}::uuid, 'electrical')`;
    const [{ n }] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.catalog_category where tenant_id = ${tenant}::uuid and key = 'electrical'`;
    expect(n).toBe(1);
  });

  it("AC-EZD-3032-4: a user of another company cannot read or change one company's device items", async () => {
    const outsider = await createMember({ tenantId: tenantB, scope: 'all' });
    const s = await signIn(outsider.email);
    const aIds = (await rowsOf(tenantA)).map((r) => r.id);
    expect(aIds.length).toBe(17);

    const read = await s.serverDb.from('catalog_item').select('id').in('id', aIds);
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);
    const own = await s.serverDb
      .from('catalog_item')
      .select('tenant_id')
      .eq('category', 'electrical')
      .eq('subcategory', 'receptacle');
    expect(own.error).toBeNull();
    expect(own.data).toEqual([{ tenant_id: tenantB }]);

    const upd = await s.serverDb
      .from('catalog_item')
      .update({ mounting_height: 99 })
      .in('id', aIds)
      .select('id');
    expect(upd.error).toBeNull();
    expect(upd.data).toEqual([]);
    const del = await s.serverDb.from('catalog_item').delete().in('id', aIds).select('id');
    expect(del.error).toBeNull();
    expect(del.data).toEqual([]);

    const after = await rowsOf(tenantA);
    expect(after.length).toBe(17);
    expect(Number(by(after, 'receptacle').mounting_height)).toBe(16);
  });
});
