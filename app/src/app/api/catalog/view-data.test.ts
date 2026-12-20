// EZD-3027 (AC-EZD-3027-1, AC-EZD-3027-4; 2.5D model build spec "Model data > Catalog item"): the view data on the item
// routes, signed in as in custom-category.test.ts. A company's own hand-typed item (POST /api/catalog) and its item
// detail save (PATCH /api/catalog/[id]) set the view data; GET /api/catalog/[id] reads it back. An unknown sheet role in
// planSymbols is the existing 400 invalid_input on both writes and writes nothing; the drawer's items keep their keys.
// Expected values: the AC's item (box shape, plan symbols floor_plan cabinet_box, electrical dedicated_circuit, plumbing
// supply_drain_tag, mounting height 16, discipline and layer electrical) and the spec's sheet roles.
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

const VIEW = {
  shape: { kind: 'box' },
  planSymbols: {
    floor_plan: 'cabinet_box',
    electrical: 'dedicated_circuit',
    plumbing: 'supply_drain_tag',
  },
  elevationSymbol: 'dishwasher_front',
  mountingHeight: 16,
  discipline: 'electrical',
  layer: 'electrical',
};

const NULL_VIEW = {
  shape: null,
  planSymbols: null,
  elevationSymbol: null,
  mountingHeight: null,
  discipline: null,
  layer: null,
};

describe('EZD-3027 catalog item view data on the item routes', () => {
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

  it('AC-EZD-3027-1: a company item saved with view data reads back with every value', async () => {
    as('editor');
    const made = await post({
      projectId: null,
      library: true,
      item: typed('View dishwasher', VIEW),
    });
    expect(made.status).toBe(201);
    const id = (made.json.item as { id: string }).id;
    const read = await get(id);
    expect(read.status).toBe(200);
    expect(read.json.item).toMatchObject({ ...VIEW, width: 24, depth: 24, height: 34.5 });

    // The item detail save changes them; a mesh shape keeps its path.
    const saved = await patch(id, {
      shape: { kind: 'mesh', path: 'meshes/dishwasher.glb' },
      planSymbols: { floor_plan: 'appliance_box', demo: 'demo_box', cabinets: 'appliance_tag' },
      mountingHeight: 18.5,
      discipline: 'plumbing',
      layer: 'plumbing',
    });
    expect(saved.status).toBe(200);
    expect((await get(id)).json.item).toMatchObject({
      shape: { kind: 'mesh', path: 'meshes/dishwasher.glb' },
      planSymbols: { floor_plan: 'appliance_box', demo: 'demo_box', cabinets: 'appliance_tag' },
      elevationSymbol: 'dishwasher_front',
      mountingHeight: 18.5,
      discipline: 'plumbing',
      layer: 'plumbing',
    });

    // Cleared back to none.
    expect((await patch(id, NULL_VIEW)).status).toBe(200);
    expect((await get(id)).json.item).toMatchObject(NULL_VIEW);
  });

  it('AC-EZD-3027-4: an unknown sheet role in planSymbols is the existing invalid input error', async () => {
    as('editor');
    const refused = await post({
      projectId: null,
      library: true,
      item: typed('Roof symbol item', { planSymbols: { roof: 'vent_cap' } }),
    });
    expect(refused.status).toBe(400);
    expect(codeOf(refused.json)).toBe('invalid_input');
    expect(await count('Roof symbol item')).toBe(0);

    const made = await post({ projectId: null, library: true, item: typed('Plain item') });
    expect(made.status).toBe(201);
    const id = (made.json.item as { id: string }).id;
    const bad = await patch(id, { planSymbols: { floor_plan: 'cabinet_box', sheet_a1: 'x' } });
    expect(bad.status).toBe(400);
    expect(codeOf(bad.json)).toBe('invalid_input');
    // The other values the database refuses are refused here too.
    for (const body of [
      { layer: 'roof' },
      { discipline: 'mechanical' },
      { mountingHeight: 0 },
      { planSymbols: 'cabinet_box' },
      { shape: { kind: 'cylinder' } },
    ]) {
      const r = await patch(id, body);
      expect(r.status, JSON.stringify(body)).toBe(400);
      expect(codeOf(r.json)).toBe('invalid_input');
    }
    // Nothing was written: the item still has no view data.
    expect((await get(id)).json.item).toMatchObject(NULL_VIEW);
  });

  it('AC-EZD-3027-4: items load in the catalog drawer unchanged', async () => {
    as('editor');
    const { GET } = await import('./route');
    const drawer = (await (
      await GET(new Request('http://localhost/api/catalog?view=drawer'))
    ).json()) as {
      items: Record<string, unknown>[];
    };
    const names = drawer.items.map((i) => i.name);
    expect(names).toContain('View dishwasher');
    expect(names).toContain('Plain item');
    // The drawer item keeps exactly its keys: no view data key reaches it.
    for (const item of drawer.items) {
      for (const key of Object.keys(NULL_VIEW)) expect(item).not.toHaveProperty(key);
    }
  });
});
