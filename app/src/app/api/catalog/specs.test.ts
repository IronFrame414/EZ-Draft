// EZD-1602 (vault/build/assumptions/EZD-1602.md Settled "Pointers owed to EZD-1602"): GET /api/catalog?view=specs, the
// plan's read of the catalog install specs (cutout W × D, volts, amps), signed in as in drawer.test.ts. View projects
// reads it (403 without); no money key is ever sent; another company's item never reaches the member.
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

async function specs() {
  const { GET } = await import('./route');
  const res = await GET(new Request('http://localhost/api/catalog?view=specs'));
  return { res, json: (await res.json()) as Record<string, unknown> };
}

describe('EZD-1602 GET /api/catalog?view=specs', () => {
  let tenant = '';
  let viewer = new Map<string, string>();
  let none = new Map<string, string>();
  let sink = '';

  beforeAll(async () => {
    tenant = await createTenant();
    const a = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, a.membershipId, ['view_projects']);
    const b = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, b.membershipId, ['see_sell_prices']);
    const other = await createTenant();
    viewer = await cookiesFor(a.email);
    none = await cookiesFor(b.email);
    const [row] = await harnessSql()<{ id: string }[]>`insert into public.catalog_item
      (tenant_id, category, subcategory, name, unit_cost, sell_price, install_specs)
      values (${tenant}::uuid, 'plumbing_fixtures', 'sink', 'Undermount sink', 300, 420,
              ${harnessSql().json({ cutout: { width: 31, depth: 17 }, water: true })})
      returning id`;
    sink = row!.id;
    await harnessSql()`insert into public.catalog_item (tenant_id, category, subcategory, name, install_specs)
      values (${other}::uuid, 'appliances', 'dishwasher', 'Other company dishwasher',
              ${harnessSql().json({ volts: 120, amps: 10 })})`;
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it("a member with View projects reads the company's specs and nothing about money", async () => {
    state.store = new Map(viewer);
    const { res, json } = await specs();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(json).toEqual({ specs: { [sink]: { cutout: { width: 31, depth: 17 } } } });
  });

  it('without View projects: 403', async () => {
    state.store = new Map(none);
    const { res } = await specs();
    expect(res.status).toBe(403);
  });
});
