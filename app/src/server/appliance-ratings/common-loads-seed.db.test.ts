// EZD-640 (AC-EZD-640-1 "A new tenant has the default set"; Q-0181; Q-0766; Q-0770). Expected values: the 16 seed
// rows of vault/spec/sections/09s-common-loads-seed.md (type, volts, amps, VA), stored in the numeric(7, 2) amps column
// of appliance_rating_default (EZD-614). The type ids are those the load calc looks up (assumptions EZD-614, EZD-665,
// EZD-640). A type the company already has keeps its own row (assumptions EZD-640).
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
} from '../../../test-harness/rls/fixtures';

// 09s Seed rows, in its order: type id, name, volts, amps (as stored), VA.
const SEED_09S = [
  ['range', 'Range', 240, '48.75', 11700],
  ['cooktop', 'Cooktop, 30"', 240, '30.80', 7392],
  ['wall_oven', 'Wall oven, 30" single', 240, '15.40', 3696],
  ['microwave', 'Microwave, over the range', 120, '14.00', 1680],
  ['hood', 'Range hood', 120, '2.50', 300],
  ['refrigerator', 'Refrigerator (reference only)', 120, '6.50', 780],
  ['dishwasher', 'Dishwasher', 120, '10.00', 1200],
  ['disposal', 'Disposal, 1/2 hp', 120, '6.30', 756],
  ['washer', 'Clothes washer (reference only)', 120, '10.00', 1200],
  ['dryer', 'Dryer, electric', 240, '22.50', 5400],
  ['water_heater', 'Water heater, 50 gal', 240, '18.75', 4500],
  ['heat_strips', 'Heat strips, 10 kW', 240, '41.70', 10008],
  ['ac', 'A/C or heat pump, 3 ton', 240, '17.50', 4200],
  ['ev_charger_32', 'EV charger, 32 A', 240, '32.00', 7680],
  ['ev_charger_48', 'EV charger, 48 A', 240, '48.00', 11520],
  ['pool_pump', 'Pool pump, 1.5 hp', 240, '10.00', 2400],
] as const;

const byType = (a: { appliance_type: string }, b: { appliance_type: string }) =>
  a.appliance_type < b.appliance_type ? -1 : a.appliance_type > b.appliance_type ? 1 : 0;

describe('EZD-640 common loads seed', () => {
  let tenantA = '';
  let tenantB = '';

  const stored = async (tenant: string) =>
    (
      await harnessSql()`
        select appliance_type, name, volts, amps::text as amps, (volts * amps)::float8 as va
        from public.appliance_rating_default where tenant_id = ${tenant}::uuid`
    )
      .map((r) => ({ ...r }) as { appliance_type: string })
      .sort(byType);

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
  }, 60000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-640-1: a new company gets exactly the 16 rows of 09s, once, and no other company is touched', async () => {
    await harnessSql()`select private.seed_common_loads(${tenantA}::uuid)`;
    await harnessSql()`select private.seed_common_loads(${tenantA}::uuid)`;
    expect(await stored(tenantA)).toEqual(
      SEED_09S.map(([appliance_type, name, volts, amps, va]) => ({
        appliance_type,
        name,
        volts,
        amps,
        va,
      })).sort(byType),
    );
    expect(await stored(tenantB)).toEqual([]);
  });

  it('a type the company already has keeps its own row; the missing ones are added', async () => {
    await harnessSql()`insert into public.appliance_rating_default (tenant_id, appliance_type, name, volts, amps)
      values (${tenantB}::uuid, 'dishwasher', 'Our dishwasher', 120, 9.5)`;
    await harnessSql()`select private.seed_common_loads(${tenantB}::uuid)`;
    const rows = (await stored(tenantB)) as {
      appliance_type: string;
      name: string;
      amps: string;
    }[];
    expect(rows).toHaveLength(16);
    expect(rows.find((r) => r.appliance_type === 'dishwasher')).toMatchObject({
      name: 'Our dishwasher',
      amps: '9.50',
    });
  });

  it('the authenticated role cannot run the seed (execute revoked)', async () => {
    let code: string | undefined;
    try {
      await harnessSql().begin(async (tx) => {
        await tx.unsafe('set local role authenticated');
        await tx`select private.seed_common_loads(${tenantB}::uuid)`;
      });
    } catch (e) {
      code = (e as { code?: string }).code;
    }
    expect(code).toBe('42501');
    const rows = await harnessSql()`select has_function_privilege('authenticated',
      'private.seed_common_loads(uuid)', 'execute') as can`;
    expect(rows[0]!.can).toBe(false);
  });

  it('the seeded list saves back whole with an edited value and an added custom load (Q-0766)', async () => {
    const m = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, m.membershipId, ['view_projects', 'settings_catalog']);
    const s = await signIn(m.email);
    const rows = SEED_09S.map(([appliance_type, name, volts, amps]) => ({
      appliance_type,
      name,
      volts,
      amps: appliance_type === 'dishwasher' ? 12 : Number(amps),
    }));
    const { error } = await s.serverDb.rpc('save_appliance_rating_defaults', {
      p_rows: [
        ...rows,
        { appliance_type: 'custom_1', name: 'Hot tub', volts: 240, amps: 30 },
      ] as never,
    });
    expect(error).toBeNull();
    const after = (await stored(tenantA)) as { appliance_type: string; amps: string }[];
    expect(after).toHaveLength(17);
    expect(after.find((r) => r.appliance_type === 'dishwasher')?.amps).toBe('12.00');
    expect(after.find((r) => r.appliance_type === 'custom_1')).toMatchObject({
      name: 'Hot tub',
      volts: 240,
      amps: '30.00',
    });
  });
});
