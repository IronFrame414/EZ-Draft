// EZD-2242 (spec readiness audit 2027-01-02 R3; AC-EZD-2242-4; vault/build/assumptions/EZD-2242.md): GET
// /api/catalog?view=takeoff, the live takeoff's read of the takeoff items of the catalog items its model links, signed
// in as in specs.test.ts. View projects reads it (403 without); only the ids asked for, of the member's own company,
// with takeoff items, are sent, and no money key.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setPermissions } from '../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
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

async function read(query: string) {
  const { GET } = await import('./route');
  const res = await GET(new Request(`http://localhost/api/catalog?${query}`));
  return { res, json: (await res.json()) as Record<string, unknown> };
}

const TRIM = [{ name: 'Trim kit', unit: 'EA', quantity: 1 }];

describe('EZD-2242 GET /api/catalog?view=takeoff', () => {
  let tenant = '';
  let project = '';
  let viewer = new Map<string, string>();
  let none = new Map<string, string>();
  let can = '';
  let plain = '';
  let unused = '';
  let foreign = '';

  beforeAll(async () => {
    tenant = await createTenant();
    [project] = await createProjects(tenant, 1);
    const a = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, a.membershipId, ['view_projects']);
    const b = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, b.membershipId, ['see_sell_prices']);
    const other = await createTenant();
    viewer = await cookiesFor(a.email);
    none = await cookiesFor(b.email);
    const sql = harnessSql();
    const item = async (t: string, name: string, takeoff: unknown) =>
      (
        await sql<{ id: string }[]>`insert into public.catalog_item
          (tenant_id, category, name, unit_cost, sell_price, takeoff_items)
          values (${t}::uuid, 'lighting', ${name}, 40, 60, ${takeoff === null ? null : sql.json(takeoff as never)})
          returning id`
      )[0]!.id;
    can = await item(tenant, '6" recessed can', TRIM);
    plain = await item(tenant, 'Plain can', null);
    unused = await item(tenant, 'Unused can', TRIM);
    foreign = await item(other, 'Other company can', TRIM);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-2242-4: only the asked ids of the own company, with takeoff items, and no money', async () => {
    state.store = new Map(viewer);
    const ids = [can.toUpperCase(), plain, foreign, 'not-a-uuid'].join(',');
    const { res, json } = await read(`view=takeoff&project=${project}&ids=${ids}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    // The unused item is never asked for, the plain one has none, the other company's is not the member's.
    expect(json).toEqual({ items: { [can]: TRIM } });
    expect(unused).not.toBe('');
  });

  it('no ids: no items; no project id: 400 invalid_input', async () => {
    state.store = new Map(viewer);
    expect((await read(`view=takeoff&project=${project}&ids=`)).json).toEqual({ items: {} });
    const bad = await read(`view=takeoff&project=x&ids=${can}`);
    expect(bad.res.status).toBe(400);
    expect(bad.json).toEqual({
      error: { code: 'invalid_input', message_key: 'error.invalid_input' },
    });
  });

  it('without View projects: 403', async () => {
    state.store = new Map(none);
    const { res } = await read(`view=takeoff&project=${project}&ids=${can}`);
    expect(res.status).toBe(403);
  });
});
