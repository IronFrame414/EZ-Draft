// EZD-1609 (S15e Categories; AC-EZD-1609-1; vault/build/assumptions/EZD-1609.md Settled "Where custom categories are
// stored": "a check in the item write function: a standard key, or a custom key of the same company", Settled "'Open
// catalog' at company scope": "Add product and item detail work as in the editor", and the Open rows "Add product at
// company scope" and "Custom categories in the catalog"): the item routes take a company's own custom category and
// refuse any other; POST /api/catalog with no project saves an item typed by hand to the company library; the drawer
// read and the pick lists carry the custom categories. Same sign-in and mocks as create.test.ts.
// Expected values: sell from S09 Decision 4, cost × (1 + markup / 100): 100.00 at 35% = 135.00 (assumptions EZD-1605
// "Sell and markup"); a hand-typed item has no project, no image and no read.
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
  const { data: link, error: linkError } = await adminDb().auth.admin.generateLink({ type: 'magiclink', email });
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

type Item = { id: string; name: string; projectId: string | null; category: string; sellPrice?: number | null; unitCost?: number | null };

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

async function patch(id: string, json: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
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

function typed(name: string, extra: Record<string, unknown> = {}) {
  return {
    readId: null,
    name,
    category: 'hardware',
    subcategory: null,
    brand: null,
    model: null,
    sku: null,
    finish: null,
    width: null,
    depth: null,
    height: null,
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

const MINE = 'custom_shelving';
const THEIRS = 'custom_theirs';

describe('EZD-1609 custom categories and hand-typed items on the item routes', () => {
  let tenant = '';
  let other = '';
  let project = '';
  const jars = new Map<string, Map<string, string>>();
  const as = (who: string) => {
    state.store = new Map(jars.get(who));
  };

  beforeAll(async () => {
    tenant = await createTenant();
    other = await createTenant();
    const make = async (who: string, perms: Parameters<typeof setPermissions>[2], t = tenant) => {
      const m = await createMember({ tenantId: t, scope: 'all' });
      await setPermissions(t, m.membershipId, perms);
      jars.set(who, await cookiesFor(m.email));
    };
    await make('editor', ['view_projects', 'edit_catalog']);
    await make('money', ['view_projects', 'edit_catalog', 'see_company_costs', 'see_sell_prices']);
    await make('viewer', ['view_projects']);
    await make('stranger', ['view_projects', 'edit_catalog'], other);
    [project] = (await createProjects(tenant, 1)) as [string];
    await harnessSql()`
      insert into public.catalog_category (tenant_id, key, name, is_custom) values
        (${tenant}::uuid, ${MINE}, 'Shelving + brackets', true),
        (${other}::uuid, ${THEIRS}, 'Their own', true)`;
  }, 120000);

  afterEach(() => {
    state.store = new Map();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('saves an item typed by hand, with no project and no read, to the company library', async () => {
    const body = { projectId: null, library: true, item: typed('Cabinet pull 5in') };
    expect((await post(body)).status).toBe(401);
    as('viewer');
    expect((await post(body)).status).toBe(403);
    as('editor');
    const saved = await post(body);
    expect(saved.status).toBe(201);
    const item = saved.json.item as Item;
    expect(item.name).toBe('Cabinet pull 5in');
    expect(item.projectId).toBeNull();
    expect(item.category).toBe('hardware');
    expect('sellPrice' in item).toBe(false);
    const [row] = await harnessSql()<{ tenant_id: string; project_id: string | null; thumb_path: string | null }[]>`
      select tenant_id, project_id, thumb_path from public.catalog_item where id = ${item.id}::uuid`;
    expect(row).toEqual({ tenant_id: tenant, project_id: null, thumb_path: null });
  });

  it('works the sell price of a hand-typed item from its typed cost and markup', async () => {
    as('money');
    const saved = await post({
      projectId: null,
      library: true,
      item: typed('Shelf bracket', { unitCost: 100, markupPct: 35 }),
    });
    expect(saved.status).toBe(201);
    expect((saved.json.item as Item).sellPrice).toBe(135);
    expect((saved.json.item as Item).unitCost).toBe(100);
  });

  it('refuses a hand-typed item outside the library, a read with no project, and a project item with no read', async () => {
    as('editor');
    const read = '00000000-0000-4000-8000-000000000001';
    for (const body of [
      { projectId: null, library: false, item: typed('A') },
      { projectId: null, library: true, item: typed('B', { readId: read }) },
      { projectId: project, library: true, item: typed('C') },
    ]) {
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(codeOf(res.json)).toBe('invalid_input');
    }
    const rows = await harnessSql()`
      select 1 from public.catalog_item where tenant_id = ${tenant}::uuid and name in ('A', 'B', 'C')`;
    expect(rows).toHaveLength(0);
  });

  it("takes the company's own custom category and refuses another company's, an unknown one and a malformed one", async () => {
    as('editor');
    const mine = await post({ projectId: null, library: true, item: typed('Wall bracket 12in', { category: MINE }) });
    expect(mine.status).toBe(201);
    const item = mine.json.item as Item;
    expect(item.category).toBe(MINE);
    for (const category of [THEIRS, 'custom_nope', 'Custom_Shelving', 'furniture']) {
      const res = await post({ projectId: null, library: true, item: typed(`Refused ${category}`, { category }) });
      expect(res.status, category).toBe(400);
      expect(codeOf(res.json), category).toBe('invalid_input');
    }
    const refused = await harnessSql()`
      select 1 from public.catalog_item where tenant_id = ${tenant}::uuid and name like 'Refused %'`;
    expect(refused).toHaveLength(0);

    // The item detail's save moves the item out of the custom category and back; another company's key is refused.
    const moved = await patch(item.id, { category: 'cabinets' });
    expect(moved.status).toBe(200);
    expect((moved.json.item as Item).category).toBe('cabinets');
    const refusedMove = await patch(item.id, { category: THEIRS });
    expect(refusedMove.status).toBe(400);
    expect(codeOf(refusedMove.json)).toBe('invalid_input');
    const back = await patch(item.id, { category: MINE });
    expect(back.status).toBe(200);
    expect((back.json.item as Item).category).toBe(MINE);

    // The other company cannot use this company's key either.
    as('stranger');
    const cross = await post({ projectId: null, library: true, item: typed('Cross', { category: MINE }) });
    expect(cross.status).toBe(400);
  });

  it('shows custom categories and their items in the drawer read and the pick lists, not in the plain list', async () => {
    as('editor');
    const { GET } = await import('./route');
    const drawer = (await (await GET(new Request('http://localhost/api/catalog?view=drawer'))).json()) as {
      items: Item[];
      customCategories: { key: string; name: string }[];
    };
    expect(drawer.customCategories).toEqual([{ key: MINE, name: 'Shelving + brackets' }]);
    expect(drawer.items.filter((i) => i.category === MINE).map((i) => i.name)).toEqual(['Wall bracket 12in']);
    const plain = (await (await GET(new Request('http://localhost/api/catalog'))).json()) as { items: Item[] };
    expect(plain.items.some((i) => i.name === 'Wall bracket 12in')).toBe(false);
    const lists = await import('./lists/route');
    const body = (await (await lists.GET()).json()) as { categories: { key: string; name: string }[] };
    expect(body.categories).toEqual([{ key: MINE, name: 'Shelving + brackets' }]);
    // The other company sees its own category only.
    as('stranger');
    const theirs = (await (await lists.GET()).json()) as { categories: { key: string; name: string }[] };
    expect(theirs.categories).toEqual([{ key: THEIRS, name: 'Their own' }]);
  });
});
