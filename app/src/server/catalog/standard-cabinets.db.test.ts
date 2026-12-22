// EZD-3031 (2.5D model build spec "Decisions" row "Cabinets"; "Model data > Cabinet"; AC-EZD-3031-1, -2, -4; CLAUDE.md
// rule 4). Expected values: the ticket's codes (the sample kitchen's B18, B24, DB24, SB36, W1830, W2430, W3615, T2484,
// RNG30, DW24, REF36), base boxes 24" deep and 34 1/2" high with counter, wall W<width><height> 12" deep with no
// counter, tall T<width><height> 24" deep, the appliance spaces with counter only for DW24, sized as the sample kitchen
// (RNG30 30 x 26 x 34 1/2, DW24 24 x 24 x 34 1/2, REF36 36 x 30 x 70), and the seeded list recorded in
// vault/build/assumptions/EZD-3031.md (R23's 42 items, 70 W<width><height>, 30 T<width><height>, 3 appliance spaces).
import { cabinetFromCatalog } from '@ezdraft/geometry/cabinets';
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

const SAMPLE_KITCHEN = [
  'B18',
  'B24',
  'DB24',
  'SB36',
  'W1830',
  'W2430',
  'W3615',
  'T2484',
  'RNG30',
  'DW24',
  'REF36',
];
const WIDTHS = [9, 12, 15, 18, 21, 24, 27, 30, 33, 36];
const R23 = [...['B', 'DB', 'SB', 'W'].flatMap((p) => WIDTHS.map((w) => `${p}${w}`)), 'F3', 'F6'];
const WALL = WIDTHS.flatMap((w) => [12, 15, 18, 24, 30, 36, 42].map((h) => `W${w}${h}`));
const TALL = WIDTHS.flatMap((w) => [84, 90, 96].map((h) => `T${w}${h}`));
const ALL = [...R23, ...WALL, ...TALL, 'RNG30', 'DW24', 'REF36'];

type Row = {
  id: string;
  model: string;
  subcategory: string;
  width: number;
  depth: number;
  height: number;
  install_specs: unknown;
  shape: unknown;
  layer: string | null;
  plan_symbols: unknown;
};

const rowsOf = (tenant: string) => harnessSql()<Row[]>`
  select id, model, subcategory, width::float8 as width, depth::float8 as depth, height::float8 as height,
    install_specs, shape, layer, plan_symbols
  from public.catalog_item
  where tenant_id = ${tenant}::uuid and line = 'Generic' and project_id is null and category = 'cabinets'`;

const seed = (tenant: string) =>
  harnessSql()`select private.seed_catalog_generic_line(${tenant}::uuid)`;

const fromRow = (r: Row) =>
  cabinetFromCatalog({
    id: r.id,
    model: r.model,
    subcategory: r.subcategory,
    width: r.width,
    depth: r.depth,
    height: r.height,
    installSpecs: r.install_specs,
  });

describe('EZD-3031 standard cabinet configurations', () => {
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

  it('AC-EZD-3031-1: a new company holds each sample kitchen code exactly once, and seeding twice adds nothing', async () => {
    const once = await rowsOf(tenantA);
    for (const code of SAMPLE_KITCHEN) {
      expect(once.filter((r) => r.model === code).length, code).toBe(1);
    }
    expect(once.map((r) => r.model).sort()).toEqual([...ALL].sort());
    await seed(tenantA);
    const twice = await rowsOf(tenantA);
    expect(twice.length).toBe(once.length);
    expect(twice.length).toBe(145);
  });

  it('the local seed gives Worth Properties (tenant 1) the whole line', async () => {
    const rows = await rowsOf(TENANT_1_ID);
    expect(rows.map((r) => r.model).sort()).toEqual([...ALL].sort());
  });

  it('a company that has the R23 line only gets the new codes and the R23 boxes their group and counter', async () => {
    const tenant = await createTenant();
    await seed(tenant);
    // As a company seeded before this ticket: the R23 rows without the new fields, and no new codes.
    await harnessSql()`delete from public.catalog_item
      where tenant_id = ${tenant}::uuid and model <> all (${R23}::text[])`;
    await harnessSql()`update public.catalog_item
      set install_specs = '{"note": "kept"}'::jsonb, shape = null, layer = null, plan_symbols = null
      where tenant_id = ${tenant}::uuid`;
    await seed(tenant);
    const rows = await rowsOf(tenant);
    expect(rows.map((r) => r.model).sort()).toEqual([...ALL].sort());
    const b24 = rows.find((r) => r.model === 'B24')!;
    expect(b24.install_specs).toEqual({ note: 'kept', group: 'base', counter: true });
    expect(b24.shape).toEqual({ kind: 'box' });
    expect(b24.layer).toBe('base_cabinets');
    expect(rows.find((r) => r.model === 'W24')!.install_specs).toMatchObject({
      group: 'wall',
      counter: false,
    });
    expect(rows.find((r) => r.model === 'F3')!.install_specs).toEqual({ note: 'kept' });
  });

  it('every seeded size, group, counter, shape and layer (AC-EZD-3031-2 from the seeded rows)', async () => {
    const rows = await rowsOf(tenantA);
    const by = new Map(rows.map((r) => [r.model, r]));
    const box = (m: string) => {
      const a = fromRow(by.get(m)!);
      return a && [a.group, a.counter, a.width, a.depth, a.height];
    };
    expect(box('B18')).toEqual(['base', true, 18, 24, 34.5]);
    expect(box('B24')).toEqual(['base', true, 24, 24, 34.5]);
    expect(box('DB24')).toEqual(['base', true, 24, 24, 34.5]);
    expect(box('SB36')).toEqual(['base', true, 36, 24, 34.5]);
    expect(box('W1830')).toEqual(['wall', false, 18, 12, 30]);
    expect(box('W2430')).toEqual(['wall', false, 24, 12, 30]);
    expect(box('W3615')).toEqual(['wall', false, 36, 12, 15]);
    expect(box('T2484')).toEqual(['tall', false, 24, 24, 84]);
    expect(box('RNG30')).toEqual(['appliance', false, 30, 26, 34.5]);
    expect(box('DW24')).toEqual(['appliance', true, 24, 24, 34.5]);
    expect(box('REF36')).toEqual(['appliance', false, 36, 30, 70]);
    for (const r of rows.filter((x) => !x.model.startsWith('F'))) {
      expect(r.shape, r.model).toEqual({ kind: 'box' });
      expect(fromRow(r), r.model).not.toBeNull();
    }
    const layer = (m: string) => by.get(m)!.layer;
    expect([layer('B24'), layer('W1830'), layer('T2484')]).toEqual([
      'base_cabinets',
      'wall_cabinets',
      'tall_cabinets',
    ]);
    expect([layer('RNG30'), layer('DW24'), layer('REF36')]).toEqual([
      'base_cabinets',
      'base_cabinets',
      'tall_cabinets',
    ]);
    expect(by.get('B24')!.plan_symbols).toEqual({
      floor_plan: 'cabinet_box',
      cabinets: 'cabinet_box',
    });
    expect(by.get('W1830')!.plan_symbols).toEqual({
      floor_plan: 'wall_cabinet_box',
      cabinets: 'wall_cabinet_box',
    });
    expect(by.get('DW24')!.plan_symbols).toEqual({
      floor_plan: 'appliance_box',
      cabinets: 'appliance_box',
    });
  });

  it("AC-EZD-3031-4: a user of another company cannot read or change one company's seeded cabinets", async () => {
    const outsider = await createMember({ tenantId: tenantB, scope: 'all' });
    const s = await signIn(outsider.email);
    const aIds = (await rowsOf(tenantA)).map((r) => r.id);
    const sample = (await rowsOf(tenantA))
      .filter((r) => SAMPLE_KITCHEN.includes(r.model))
      .map((r) => r.id);

    const read = await s.serverDb.from('catalog_item').select('id, tenant_id').in('id', aIds);
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);
    const own = await s.serverDb.from('catalog_item').select('tenant_id').eq('model', 'T2484');
    expect(own.error).toBeNull();
    expect(own.data).toEqual([{ tenant_id: tenantB }]);

    const upd = await s.serverDb
      .from('catalog_item')
      .update({ width: 27 })
      .in('id', sample)
      .select('id');
    expect(upd.error).toBeNull();
    expect(upd.data).toEqual([]);
    const del = await s.serverDb.from('catalog_item').delete().in('id', sample).select('id');
    expect(del.error).toBeNull();
    expect(del.data).toEqual([]);

    const after = await rowsOf(tenantA);
    expect(after.length).toBe(145);
    expect(after.find((r) => r.model === 'B24')!.width).toBe(24);
  });
});
