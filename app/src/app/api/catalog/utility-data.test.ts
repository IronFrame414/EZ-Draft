// EZD-3028 (AC-EZD-3028-1, AC-EZD-3028-2; 2.5D model build spec "Model data > Catalog item": electrical data (VA,
// voltage, dedicated circuit), plumbing data (fixture units, supply and drain sizes)): the electrical and plumbing data
// on the item routes, signed in as in view-data.test.ts. POST /api/catalog and PATCH /api/catalog/[id] set them; GET
// /api/catalog/[id] reads them back. A value the database refuses is the existing 400 invalid_input on both writes and
// writes nothing. Expected values: the AC's item (va 1200, volts 120, dedicated; fixtureUnits 2, supplySize 0.5,
// drainSize 1.5), the AC's refused values, and the ticket's volts 120 or 240.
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

const codeOf = (json: unknown) => (json as { error?: { code?: string } }).error?.code;

async function post(json: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const { POST } = await import('./route');
  const res = await POST(
    new Request('http://localhost/api/catalog', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(json),
    }),
  );
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

async function patch(
  id: string,
  json: unknown,
): Promise<{ status: number; json: Record<string, unknown> }> {
  const { PATCH } = await import('./[id]/route');
  const res = await PATCH(
    new Request(`http://localhost/api/catalog/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(json),
    }),
    { params: Promise.resolve({ id }) },
  );
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

async function get(id: string): Promise<{ status: number; json: Record<string, unknown> }> {
  const { GET } = await import('./[id]/route');
  const res = await GET(new Request(`http://localhost/api/catalog/${id}`), {
    params: Promise.resolve({ id }),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

function typed(name: string, extra: Record<string, unknown> = {}) {
  return {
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
  };
}

const ELECTRICAL = { va: 1200, volts: 120, dedicated: true };
const PLUMBING = { fixtureUnits: 2, supplySize: 0.5, drainSize: 1.5 };

describe('EZD-3028 catalog item electrical and plumbing data on the item routes', () => {
  let tenant = '';
  const jars = new Map<string, Map<string, string>>();
  const as = (who: string) => {
    state.store = new Map(jars.get(who));
  };

  beforeAll(async () => {
    tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_catalog']);
    jars.set('editor', await cookiesFor(m.email));
  }, 60000);

  afterEach(() => {
    state.store = new Map();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  const count = async (name: string) => {
    const [row] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.catalog_item where tenant_id = ${tenant}::uuid and name = ${name}`;
    return row!.n;
  };

  it('AC-EZD-3028-1: a company item saved with electrical and plumbing data reads back with every value', async () => {
    as('editor');
    const made = await post({
      projectId: null,
      library: true,
      item: typed('Utility dishwasher', { electrical: ELECTRICAL, plumbing: PLUMBING }),
    });
    expect(made.status).toBe(201);
    const id = (made.json.item as { id: string }).id;
    const read = await get(id);
    expect(read.status).toBe(200);
    expect(read.json.item).toMatchObject({
      electrical: { va: 1200, volts: 120, dedicated: true },
      plumbing: { fixtureUnits: 2, supplySize: 0.5, drainSize: 1.5 },
    });

    const saved = await patch(id, {
      electrical: { va: 1500, volts: 240, dedicated: false },
      plumbing: { fixtureUnits: 1.5, supplySize: 0.375, drainSize: 2 },
    });
    expect(saved.status).toBe(200);
    expect((await get(id)).json.item).toMatchObject({
      electrical: { va: 1500, volts: 240, dedicated: false },
      plumbing: { fixtureUnits: 1.5, supplySize: 0.375, drainSize: 2 },
    });

    expect((await patch(id, { electrical: null, plumbing: null })).status).toBe(200);
    expect((await get(id)).json.item).toMatchObject({ electrical: null, plumbing: null });
  });

  it('AC-EZD-3028-2: a value the database refuses is the existing invalid input error', async () => {
    as('editor');
    const refused = await post({
      projectId: null,
      library: true,
      item: typed('208 volt item', { electrical: { va: 1200, volts: 208, dedicated: true } }),
    });
    expect(refused.status).toBe(400);
    expect(codeOf(refused.json)).toBe('invalid_input');
    expect(await count('208 volt item')).toBe(0);

    const made = await post({ projectId: null, library: true, item: typed('Plain utility item') });
    expect(made.status).toBe(201);
    const id = (made.json.item as { id: string }).id;
    for (const body of [
      { electrical: { va: 1200, volts: 208, dedicated: true } },
      { electrical: { va: -1, volts: 120, dedicated: true } },
      { electrical: { va: 1200, volts: 120, dedicated: 'yes' } },
      { electrical: { va: 1200, volts: 120 } },
      { electrical: { va: 1200, volts: 120, dedicated: true, amps: 10 } },
      { plumbing: { fixtureUnits: -1, supplySize: 0.5, drainSize: 1.5 } },
      { plumbing: { fixtureUnits: 2, supplySize: 0, drainSize: 1.5 } },
      { plumbing: { fixtureUnits: 2, supplySize: 0.5, drainSize: 0 } },
      { plumbing: { fixtureUnits: 2, supplySize: 0.5 } },
    ]) {
      const r = await patch(id, body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(codeOf(r.json)).toBe('invalid_input');
    }
    expect((await get(id)).json.item).toMatchObject({ electrical: null, plumbing: null });
  });
});
