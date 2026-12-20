// EZD-3029 (AC-EZD-3029-1, AC-EZD-3029-2; 2.5D model build spec "Model data > Catalog item": "Takeoff items it adds",
// "Items it creates on other sheets"; audit decision row "Spec Q8"): the created items and takeoff items on the item
// routes, signed in as in utility-data.test.ts. POST /api/catalog and PATCH /api/catalog/[id] set them; GET
// /api/catalog/[id] reads them back. An entry outside the shapes, or a list too long, is the existing 400 invalid_input on
// both writes and writes nothing. Expected values: the AC's item (creates circuit, water_supply, drain; one takeoff item
// unit EA quantity 1), the AC's refused values (an unknown kind, a ninth created item, quantity 0, an unknown unit), and
// the ticket's limits (kinds circuit, water_supply, drain, gas, ice_maker_box; units EA, LF, SF; names 1 to 120
// characters; up to 20 takeoff items).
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

const CREATES = [{ kind: 'circuit' }, { kind: 'water_supply' }, { kind: 'drain' }];
const TAKEOFF = [{ name: 'Dishwasher install kit', unit: 'EA', quantity: 1 }];
const kinds = (n: number) => Array.from({ length: n }, () => ({ kind: 'circuit' }));
const line = (extra: Record<string, unknown> = {}) => ({
  name: 'Kit',
  unit: 'EA',
  quantity: 1,
  ...extra,
});

// The AC-EZD-3029-2 four, then the rest of the shapes.
const REFUSED: Record<string, unknown>[] = [
  { creates: [{ kind: 'circuit' }, { kind: 'vent' }] },
  { creates: kinds(9) },
  { takeoffItems: [line({ quantity: 0 })] },
  { takeoffItems: [line({ unit: 'FT' })] },
  { creates: [{ kind: 'circuit', amps: 20 }] },
  { creates: [{}] },
  { creates: { kind: 'circuit' } },
  { creates: ['circuit'] },
  { takeoffItems: [line({ quantity: -1 })] },
  { takeoffItems: [line({ quantity: '1' })] },
  { takeoffItems: [line({ name: '' })] },
  { takeoffItems: [line({ name: 'x'.repeat(121) })] },
  { takeoffItems: [{ name: 'Kit', unit: 'EA' }] },
  { takeoffItems: [line({ cost: 5 })] },
  { takeoffItems: Array.from({ length: 21 }, () => line()) },
];

describe('EZD-3029 catalog item created items and takeoff items on the item routes', () => {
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

  it('AC-EZD-3029-1: a company item saved with created items and a takeoff item reads back with both lists in order', async () => {
    as('editor');
    const made = await post({
      projectId: null,
      library: true,
      item: typed('Creates dishwasher', { creates: CREATES, takeoffItems: TAKEOFF }),
    });
    expect(made.status).toBe(201);
    const id = (made.json.item as { id: string }).id;
    const read = await get(id);
    expect(read.status).toBe(200);
    expect(read.json.item).toMatchObject({
      creates: [{ kind: 'circuit' }, { kind: 'water_supply' }, { kind: 'drain' }],
      takeoffItems: [{ name: 'Dishwasher install kit', unit: 'EA', quantity: 1 }],
    });

    const saved = await patch(id, {
      creates: [{ kind: 'circuit' }, { kind: 'gas' }, { kind: 'ice_maker_box' }],
      takeoffItems: [
        { name: 'Supply line', unit: 'LF', quantity: 6 },
        { name: 'x'.repeat(120), unit: 'SF', quantity: 0.5 },
      ],
    });
    expect(saved.status).toBe(200);
    expect((await get(id)).json.item).toMatchObject({
      creates: [{ kind: 'circuit' }, { kind: 'gas' }, { kind: 'ice_maker_box' }],
      takeoffItems: [
        { name: 'Supply line', unit: 'LF', quantity: 6 },
        { name: 'x'.repeat(120), unit: 'SF', quantity: 0.5 },
      ],
    });

    expect((await patch(id, { creates: kinds(8), takeoffItems: [] })).status).toBe(200);
    expect((await get(id)).json.item).toMatchObject({ creates: kinds(8), takeoffItems: [] });

    expect((await patch(id, { creates: null, takeoffItems: null })).status).toBe(200);
    expect((await get(id)).json.item).toMatchObject({ creates: null, takeoffItems: null });
  });

  it('AC-EZD-3029-2: the save refuses an entry outside the shapes and a list too long, and writes nothing', async () => {
    as('editor');
    for (const [i, body] of REFUSED.entries()) {
      const name = `Refused item ${i}`;
      const r = await post({ projectId: null, library: true, item: typed(name, body) });
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(codeOf(r.json)).toBe('invalid_input');
      expect(await count(name)).toBe(0);
    }

    const made = await post({ projectId: null, library: true, item: typed('Plain creates item') });
    expect(made.status).toBe(201);
    const id = (made.json.item as { id: string }).id;
    for (const body of REFUSED) {
      const r = await patch(id, body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(codeOf(r.json)).toBe('invalid_input');
    }
    expect((await get(id)).json.item).toMatchObject({ creates: null, takeoffItems: null });
  });
});
