// EZD-3033 (2.5D model build spec "Model data > Catalog item"; audit decision row "Spec Q8. Appliance catalog";
// AC-EZD-3033-1..4; CLAUDE.md rule 4). Expected values: the ticket's appliance list and the items each creates, the
// plan symbols it names (cabinet_box on floor_plan, dedicated_circuit on electrical when it creates a circuit,
// supply_drain_tag on plumbing when it creates a supply or drain), the spaces DW24, RNG30, REF36 (EZD-3031), and VA and
// volts read from fixtures/common-loads-09s.md, copied from vault/spec/sections/09s-common-loads-seed.md "Seed rows".
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
} from '../../../test-harness/rls/fixtures';
import { TENANT_1_ID } from '../../../test-utils/seed-ids';

// The ticket's 15 appliances and the items each creates when placed.
const CREATES: Record<string, string[]> = {
  dishwasher: ['circuit', 'water_supply', 'drain'],
  disposal: ['circuit'],
  refrigerator: ['circuit', 'ice_maker_box'],
  range_electric: ['circuit'],
  cooktop_electric: ['circuit'],
  range_gas: ['circuit', 'gas'],
  cooktop_gas: ['circuit', 'gas'],
  wall_oven: ['circuit'],
  microwave: ['circuit'],
  range_hood: ['circuit'],
  washer: ['circuit', 'water_supply', 'drain'],
  dryer_electric: ['circuit'],
  dryer_gas: ['circuit', 'gas'],
  water_heater_electric: ['circuit', 'water_supply'],
  water_heater_gas: ['gas', 'water_supply'],
};
const APPLIANCES = Object.keys(CREATES);

// Each appliance's row in the 09s seed table, by its Type column; the gas appliances have none.
const SEED_TYPE: Record<string, string | null> = {
  dishwasher: 'Dishwasher',
  disposal: 'Disposal, 1/2 hp (motor)',
  refrigerator: 'Refrigerator (reference only)',
  range_electric: 'Range',
  cooktop_electric: 'Cooktop, 30"',
  range_gas: null,
  cooktop_gas: null,
  wall_oven: 'Wall oven, 30" single',
  microwave: 'Microwave, over the range',
  range_hood: 'Range hood',
  washer: 'Clothes washer (reference only)',
  dryer_electric: 'Dryer, electric',
  dryer_gas: null,
  water_heater_electric: 'Water heater, 50 gal',
  water_heater_gas: null,
};

function seedRows(): Map<string, { volts: number; va: number }> {
  const text = readFileSync(new URL('./fixtures/common-loads-09s.md', import.meta.url), 'utf8');
  const rows = new Map<string, { volts: number; va: number }>();
  for (const line of text.split('\n')) {
    const cells = line.split('|').map((c) => c.trim());
    if (!/^\d+$/.test(cells[1] ?? '')) continue;
    rows.set(cells[2]!, { volts: Number(cells[3]), va: Number(cells[5]!.replace(/,/g, '')) });
  }
  return rows;
}

type Row = {
  id: string;
  subcategory: string;
  name: string;
  line: string | null;
  install_specs: Record<string, unknown>;
  electrical: { va: number; volts: number; dedicated: boolean } | null;
  creates: { kind: string }[] | null;
  plan_symbols: Record<string, string> | null;
};

const rowsOf = (tenant: string) => harnessSql()<Row[]>`
  select id, subcategory, name, line, install_specs, electrical, creates, plan_symbols
  from public.catalog_item
  where tenant_id = ${tenant}::uuid and category = 'appliances' and project_id is null`;

const seed = (tenant: string) =>
  harnessSql()`select private.seed_catalog_appliances(${tenant}::uuid)`;

describe('EZD-3033 standard appliances and the items each creates', () => {
  let tenantA = '';
  let tenantB = '';

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    for (const t of [tenantA, tenantB]) {
      await harnessSql()`select private.seed_catalog_generic_line(${t}::uuid)`;
      await seed(t);
    }
  }, 60000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-3033-1: each of the 15 appliances exists once, with the items it creates', async () => {
    const rows = await rowsOf(tenantA);
    expect(rows.map((r) => r.subcategory).sort()).toEqual([...APPLIANCES].sort());
    for (const a of APPLIANCES) {
      const mine = rows.filter((r) => r.subcategory === a);
      expect(mine.length, a).toBe(1);
      expect(
        mine[0]!.creates!.map((c) => c.kind),
        a,
      ).toEqual(CREATES[a]);
      expect(mine[0]!.line, a).toBe('Generic');
    }
    const kinds = (a: string) => rows.find((r) => r.subcategory === a)!.creates!.map((c) => c.kind);
    expect(kinds('dishwasher')).toEqual(['circuit', 'water_supply', 'drain']);
    expect(kinds('refrigerator')).toEqual(['circuit', 'ice_maker_box']);
    expect(kinds('range_gas')).toEqual(['circuit', 'gas']);
    expect(kinds('dryer_electric')).toEqual(['circuit']);
    expect(kinds('water_heater_gas')).toEqual(['gas', 'water_supply']);
  });

  it('the local seed gives Worth Properties (tenant 1) every appliance once', async () => {
    const rows = await rowsOf(TENANT_1_ID);
    expect(rows.map((r) => r.subcategory).sort()).toEqual([...APPLIANCES].sort());
  });

  it('signup makes new companies with the appliances (private.create_company calls the seed)', async () => {
    const [{ src }] = await harnessSql()<{ src: string }[]>`
      select pg_get_functiondef('private.create_company(public.company_signup, text, text, timestamptz)'::regprocedure) as src`;
    expect(src).toContain('perform private.seed_catalog_appliances(v_tenant);');
    expect(src).toContain('perform private.seed_library_parts(v_tenant);');
  });

  it('AC-EZD-3033-2: VA and volts equal the 09s row; an appliance 09s does not list has null electrical', async () => {
    const seedTable = seedRows();
    expect(seedTable.size).toBe(16);
    const rows = await rowsOf(tenantA);
    for (const a of APPLIANCES) {
      const row = rows.find((r) => r.subcategory === a)!;
      const type = SEED_TYPE[a];
      if (type === null) {
        expect(row.electrical, a).toBeNull();
        continue;
      }
      const want = seedTable.get(type!);
      expect(want, type!).toBeDefined();
      expect(row.electrical, a).not.toBeNull();
      expect([row.electrical!.va, row.electrical!.volts], a).toEqual([want!.va, want!.volts]);
      // Every item that creates a circuit has its own (dedicated) circuit: assumptions EZD-3033.
      expect(row.electrical!.dedicated, a).toBe(true);
    }
  });

  it('AC-EZD-3033-3: plan symbols per sheet; the microwave has none for plumbing', async () => {
    const rows = await rowsOf(tenantA);
    const symbols = (a: string) => rows.find((r) => r.subcategory === a)!.plan_symbols;
    expect(symbols('dishwasher')).toEqual({
      floor_plan: 'cabinet_box',
      electrical: 'dedicated_circuit',
      plumbing: 'supply_drain_tag',
    });
    expect(symbols('microwave')).toEqual({
      floor_plan: 'cabinet_box',
      electrical: 'dedicated_circuit',
    });
    expect(symbols('microwave')!.plumbing).toBeUndefined();
    expect(symbols('water_heater_gas')).toEqual({
      floor_plan: 'cabinet_box',
      plumbing: 'supply_drain_tag',
    });
    for (const a of APPLIANCES) {
      const s = symbols(a)!;
      expect(s.floor_plan, a).toBe('cabinet_box');
      expect(s.electrical, a).toBe(
        CREATES[a]!.includes('circuit') ? 'dedicated_circuit' : undefined,
      );
      const plumbs = CREATES[a]!.some((k) => k === 'water_supply' || k === 'drain');
      expect(s.plumbing, a).toBe(plumbs ? 'supply_drain_tag' : undefined);
    }
  });

  it('the dishwasher, ranges and refrigerator name their appliance space, and each space exists', async () => {
    const rows = await rowsOf(tenantA);
    const space = (a: string) => rows.find((r) => r.subcategory === a)!.install_specs.space;
    expect(space('dishwasher')).toBe('DW24');
    expect(space('range_electric')).toBe('RNG30');
    expect(space('range_gas')).toBe('RNG30');
    expect(space('refrigerator')).toBe('REF36');
    expect(space('microwave')).toBeUndefined();
    const spaces = await harnessSql()<{ model: string }[]>`
      select model from public.catalog_item
      where tenant_id = ${tenantA}::uuid and category = 'cabinets' and subcategory = 'appliance'`;
    expect(spaces.map((s) => s.model).sort()).toEqual(['DW24', 'REF36', 'RNG30']);
    // Placing a space finds its appliance by the space code.
    const found = await harnessSql()<{ subcategory: string }[]>`
      select subcategory from public.catalog_item
      where tenant_id = ${tenantA}::uuid and category = 'appliances' and install_specs ->> 'space' = 'DW24'`;
    expect(found.map((f) => f.subcategory)).toEqual(['dishwasher']);
  });

  it('AC-EZD-3033-4: seeding twice adds nothing, and a deleted appliance is not added again', async () => {
    const once = await rowsOf(tenantA);
    await seed(tenantA);
    const twice = await rowsOf(tenantA);
    expect(twice.length).toBe(once.length);
    expect(twice.length).toBe(15);

    const tenant = await createTenant();
    await seed(tenant);
    await harnessSql()`update public.catalog_item set deleted_at = now()
      where tenant_id = ${tenant}::uuid and category = 'appliances' and subcategory = 'washer'`;
    await seed(tenant);
    expect((await rowsOf(tenant)).length).toBe(15);
    // The cabinet line beside it is unchanged (the appliances have no code).
    await harnessSql()`select private.seed_catalog_generic_line(${tenant}::uuid)`;
    const [{ n }] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.catalog_item where tenant_id = ${tenant}::uuid and category = 'cabinets'`;
    expect(n).toBe(145);
  });

  it("AC-EZD-3033-4: a user of another company cannot read or change one company's appliances", async () => {
    const outsider = await createMember({ tenantId: tenantB, scope: 'all' });
    const s = await signIn(outsider.email);
    const aIds = (await rowsOf(tenantA)).map((r) => r.id);

    const read = await s.serverDb.from('catalog_item').select('id').in('id', aIds);
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);
    const own = await s.serverDb
      .from('catalog_item')
      .select('tenant_id')
      .eq('category', 'appliances')
      .eq('subcategory', 'dishwasher');
    expect(own.error).toBeNull();
    expect(own.data).toEqual([{ tenant_id: tenantB }]);

    const upd = await s.serverDb
      .from('catalog_item')
      .update({ name: 'Taken' })
      .in('id', aIds)
      .select('id');
    expect(upd.error).toBeNull();
    expect(upd.data).toEqual([]);
    const del = await s.serverDb.from('catalog_item').delete().in('id', aIds).select('id');
    expect(del.error).toBeNull();
    expect(del.data).toEqual([]);

    const after = await rowsOf(tenantA);
    expect(after.length).toBe(15);
    expect(after.find((r) => r.subcategory === 'dishwasher')!.name).toBe('Dishwasher');
  });
});
