// EZD-1601 (S09 Data shown, Permissions "Sell price ... See sell prices"; board S09Catalog header line; S09
// Decision 11; assumptions EZD-1601 rows "Where money reaches the drawer", "Header line", "Recently added").
// GET /api/catalog?view=drawer signed in as in cost.test.ts. Expected values from the rows inserted here: company A
// has three active members holding View projects (the two readers and one more), one active member without it
// and one deactivated member with it, so "shared with 3"; company B's item and members never reach A; the Recently
// added window is the registry default 30 until the company stores 45.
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

async function list() {
  const { GET } = await import('./route');
  const res = await GET(new Request('http://localhost/api/catalog?view=drawer'));
  return { res, json: (await res.json()) as Record<string, unknown> };
}

type Item = Record<string, unknown> & { model: string | null; name: string };

describe('EZD-1601 GET /api/catalog?view=drawer', () => {
  let tenant = '';
  let sell = new Map<string, string>();
  let plain = new Map<string, string>();

  beforeAll(async () => {
    tenant = await createTenant();
    const a = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, a.membershipId, ['view_projects', 'see_sell_prices']);
    const b = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, b.membershipId, ['view_projects']);
    const c = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, c.membershipId, ['view_projects']);
    const d = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, d.membershipId, ['see_sell_prices']);
    const gone = await createMember({ tenantId: tenant, scope: 'all', status: 'deactivated' });
    await setPermissions(tenant, gone.membershipId, ['view_projects']);
    const other = await createTenant();
    const o = await createMember({ tenantId: other, scope: 'all' });
    await setPermissions(other, o.membershipId, ['view_projects']);
    sell = await cookiesFor(a.email);
    plain = await cookiesFor(b.email);
    await harnessSql()`insert into public.catalog_item
      (tenant_id, category, subcategory, name, brand, model, sku, finish, width, depth, height, unit_cost,
       sell_price, markup_pct, lead_time_days, is_standard_spec)
      values (${tenant}::uuid, 'plumbing_fixtures', 'sink', 'Undermount sink', 'Kraus', 'KHU100', 'KR-100',
              'stainless', 32, 19, 10, 300, 420, 40, 7, true),
             (${tenant}::uuid, 'plumbing_fixtures', 'faucet', 'Pull-down faucet', null, '7594-MB', null,
              'matte black', null, null, null, null, null, null, null, false),
             (${other}::uuid, 'plumbing_fixtures', 'sink', 'Other company sink', null, 'OC1', null,
              null, null, null, null, 1, 2, 3, null, false)`;
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('sends the drawer fields, the sell price with See sell prices, and never the cost or markup', async () => {
    state.store = new Map(sell);
    const { res, json } = await list();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const items = json.items as Item[];
    expect(items.map((i) => i.name).sort()).toEqual(['Pull-down faucet', 'Undermount sink']);
    const sink = items.find((i) => i.model === 'KHU100');
    expect(sink).toMatchObject({
      sku: 'KR-100',
      leadTimeDays: 7,
      isStandardSpec: true,
      thumbPath: null,
      projectId: null,
      sellPrice: 420,
      width: 32,
      depth: 19,
      height: 10,
    });
    expect(typeof sink?.createdAt).toBe('string');
    expect(items.find((i) => i.model === '7594-MB')).toHaveProperty('sellPrice', null);
    for (const i of items) {
      expect(i).not.toHaveProperty('unitCost');
      expect(i).not.toHaveProperty('markupPct');
      expect(i).not.toHaveProperty('markup_pct');
    }
  });

  it('without See sell prices no item carries a price key', async () => {
    state.store = new Map(plain);
    const { json } = await list();
    const items = json.items as Item[];
    expect(items).toHaveLength(2);
    for (const i of items) {
      expect(i).not.toHaveProperty('sellPrice');
      expect(i).not.toHaveProperty('sell_price');
      expect(i).not.toHaveProperty('unitCost');
    }
  });

  it('header line: the company name and its active members holding View projects', async () => {
    state.store = new Map(plain);
    const { json } = await list();
    const [row] = await harnessSql()<
      { name: string }[]
    >`select name from public.tenant where id = ${tenant}::uuid`;
    expect(json.library).toEqual({ name: row!.name, sharedWith: 3 });
  });

  it('the Recently added window is 30 days until the company stores another', async () => {
    state.store = new Map(plain);
    expect((await list()).json.recentlyAddedWindow).toBe(30);
    await harnessSql()`update public.tenant set defaults = defaults || '{"recently_added_window": 45}'::jsonb
      where id = ${tenant}::uuid`;
    vi.resetModules();
    state.store = new Map(plain);
    expect((await list()).json.recentlyAddedWindow).toBe(45);
  });
});
