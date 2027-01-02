// EZD-3057 (AC-EZD-3057-4 "the catalog picker lists the seeded codes"; EZD-3031 standard configurations): GET
// /api/catalog?view=cabinets, the Plan Cabinet tool's picker read, signed in as in specs.test.ts. Expected values:
// EZD-3031's seeded codes and sizes (base boxes 24" deep, 34 1/2" high, group base; W<width><height> 12" deep, group
// wall; T2484 group tall), never another company's item or a deleted one, and no money key.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setPermissions } from '../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
} from '../../../../test-harness/rls/fixtures';
import { createSessionClient, type SessionCookieJar } from '../../../server/auth/supabase-server';
const state = vi.hoisted(() => ({ store: new Map<string, string>() }));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => [...state.store].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, options: unknown) => {
      const maxAge = (options as { maxAge?: number } | undefined)?.maxAge;
      if (value === '' || maxAge === 0) state.store.delete(name);
      else state.store.set(name, value);
    },
  }),
  headers: async () => new Headers(),
}));

function jarOver(store: Map<string, string>): SessionCookieJar {
  return {
    getAll: () => [...store].map(([name, value]) => ({ name, value })),
    set: (name, value, options) => {
      if (value === '' || options?.maxAge === 0) store.delete(name);
      else store.set(name, value);
    },
    isHttps: () => false,
  };
}

async function cookiesFor(email: string): Promise<Map<string, string>> {
  const { data: link, error: linkError } = await adminDb().auth.admin.generateLink({
    type: 'magiclink',
    email,
  });
  if (linkError || !link.properties) throw new Error(`generateLink failed: ${linkError?.message}`);
  const store = new Map<string, string>();
  const { error } = await createSessionClient(jarOver(store)).auth.verifyOtp({
    token_hash: link.properties.hashed_token,
    type: 'magiclink',
  });
  if (error) throw new Error(`verifyOtp failed: ${error.message}`);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  return store;
}

type Cabinet = {
  id: string;
  name: string;
  subcategory: string | null;
  model: string;
  width: number;
  depth: number;
  height: number;
  installSpecs: { group: string; counter: boolean };
};

async function cabinets() {
  const { GET } = await import('./route');
  const res = await GET(new Request('http://localhost/api/catalog?view=cabinets'));
  return { res, json: (await res.json()) as { cabinets?: Cabinet[] } };
}

const SAMPLE_KITCHEN = ['B18', 'B24', 'DB24', 'SB36', 'W1830', 'W2430', 'W3615', 'T2484', 'RNG30', 'DW24', 'REF36'];

describe('EZD-3057 GET /api/catalog?view=cabinets', () => {
  let viewer = new Map<string, string>();
  let none = new Map<string, string>();

  beforeAll(async () => {
    const tenant = await createTenant();
    const other = await createTenant();
    for (const t of [tenant, other])
      await harnessSql()`select private.seed_catalog_generic_line(${t}::uuid)`;
    // EZD-2241: the appliances the spaces link to (20261222090000_standard_appliances.sql), for both companies, so the
    // single-entry lists below also show another company's appliances are never sent.
    for (const t of [tenant, other])
      await harnessSql()`select private.seed_catalog_appliances(${t}::uuid)`;
    const a = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, a.membershipId, ['view_projects']);
    const b = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, b.membershipId, ['see_sell_prices']);
    viewer = await cookiesFor(a.email);
    none = await cookiesFor(b.email);
    const specs = harnessSql().json({ group: 'base', counter: true });
    await harnessSql()`insert into public.catalog_item
      (tenant_id, category, subcategory, line, name, model, width, depth, height, install_specs)
      values (${other}::uuid, 'cabinets', 'base', 'Generic', 'Other company base', 'OTHER24', 24, 24, 34.5, ${specs})`;
    await harnessSql()`insert into public.catalog_item
      (tenant_id, category, subcategory, line, name, model, width, depth, height, install_specs, deleted_at)
      values (${tenant}::uuid, 'cabinets', 'base', 'Generic', 'Gone base', 'GONE24', 24, 24, 34.5, ${specs}, now())`;
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('lists the seeded codes with the box each places, and nothing about money', async () => {
    state.store = new Map(viewer);
    const { res, json } = await cabinets();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const list = json.cabinets ?? [];
    const codes = list.map((c) => c.model);
    for (const code of [...SAMPLE_KITCHEN, 'W3030']) expect(codes).toContain(code);
    expect(codes).not.toContain('OTHER24');
    expect(codes).not.toContain('GONE24');
    // Fillers are not boxes (no group), so they are not offered.
    expect(codes).not.toContain('F3');
    const b24 = list.find((c) => c.model === 'B24')!;
    expect(b24).toMatchObject({ width: 24, depth: 24, height: 34.5, installSpecs: { group: 'base', counter: true } });
    const w3030 = list.find((c) => c.model === 'W3030')!;
    expect(w3030).toMatchObject({ width: 30, depth: 12, height: 30, installSpecs: { group: 'wall', counter: false } });
    expect(list.find((c) => c.model === 'T2484')!.installSpecs.group).toBe('tall');
    // In the catalog's order: base boxes by width before drawer bases.
    expect(codes.indexOf('B18')).toBeLessThan(codes.indexOf('B24'));
    expect(codes.indexOf('B24')).toBeLessThan(codes.indexOf('DB24'));
    expect(Object.keys(b24).sort()).toEqual(
      ['depth', 'height', 'id', 'installSpecs', 'model', 'name', 'subcategory', 'width'],
    );
    expect(JSON.stringify(json)).not.toMatch(/unitCost|unit_cost|sellPrice|sell_price/);
  });

  // EZD-2241 (AC-EZD-2241-1): each appliance space carries the appliances whose install_specs.space names it, with the
  // seed's creates list and electrical data; RNG30 lists the electric range first.
  it('lists each appliance space with its appliances, the electric range first', async () => {
    state.store = new Map(viewer);
    const { json } = await cabinets();
    type Space = Cabinet & { appliances?: { name: string; creates: { kind: string }[]; electrical: unknown }[] };
    const list = (json.cabinets ?? []) as Space[];
    const of = (code: string) => list.find((c) => c.model === code)!.appliances;
    expect(of('DW24')).toEqual([
      expect.objectContaining({
        name: 'Dishwasher',
        subcategory: 'dishwasher',
        creates: [{ kind: 'circuit' }, { kind: 'water_supply' }, { kind: 'drain' }],
        electrical: { va: 1200, volts: 120, dedicated: true },
      }),
    ]);
    expect(of('REF36')).toEqual([
      expect.objectContaining({
        name: 'Refrigerator',
        creates: [{ kind: 'circuit' }, { kind: 'ice_maker_box' }],
        electrical: { va: 780, volts: 120, dedicated: true },
      }),
    ]);
    expect(of('RNG30')?.map((a) => a.name)).toEqual(['Range, electric', 'Range, gas']);
    expect(of('RNG30')?.[1]).toMatchObject({ creates: [{ kind: 'circuit' }, { kind: 'gas' }], electrical: null });
    expect(of('B24')).toBeUndefined();
    expect(JSON.stringify(json)).not.toMatch(/unitCost|unit_cost|sellPrice|sell_price/);
  });

  it('without View projects: 403', async () => {
    state.store = new Map(none);
    const { res } = await cabinets();
    expect(res.status).toBe(403);
  });
});
