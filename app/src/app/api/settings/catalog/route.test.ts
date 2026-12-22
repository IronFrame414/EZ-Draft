// EZD-1609 (S15e Settings: Catalog; AC-EZD-1609-1 "A custom category in use cannot be removed"; Events emitted
// "catalog.settings_updated (new)"). next/headers is mocked and members sign in as in ../appliance-ratings/route.test.ts;
// emit is wrapped in vi.fn. Expected values: S15e Permissions (settings_catalog: 403 without it), the Settled rows of
// vault/build/assumptions/EZD-1609.md (the nine-plus-trim standard categories, "Shelving + brackets" with one item is
// refused and removed once the item moves to Cabinets, names unique ignoring case, lead time whole days 0-365).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setPermissions } from '../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
} from '../../../../../test-harness/rls/fixtures';
import {
  createSessionClient,
  type SessionCookieJar,
} from '../../../../server/auth/supabase-server';
import { emit } from '../../../../server/events';

vi.mock('../../../../server/events', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../server/events')>();
  const inner = actual.createEmitter({ sinks: [] }).emit;
  return { ...actual, emit: vi.fn((...args: Parameters<typeof inner>) => inner(...args)) };
});
const emitMock = vi.mocked(emit);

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

async function json(res: Response): Promise<unknown> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function put(body: unknown) {
  const { PUT } = await import('./route');
  const res = await PUT(
    new Request('http://localhost/api/settings/catalog', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );
  return { res, json: await json(res) };
}

async function get() {
  const { GET } = await import('./route');
  const res = await GET();
  return { res, json: await json(res) };
}

const FORBIDDEN = { error: { code: 'permission_denied', message_key: 'error.not_authorized' } };
const STANDARD = [
  'cabinets',
  'countertops',
  'tile',
  'plumbing_fixtures',
  'lighting',
  'appliances',
  'hardware',
  'paint',
  'windows_doors',
  'trim_beams',
  'electrical',
];
type Settings = {
  categories: { key: string; custom: boolean; name: string | null; allowance: string | null; items: number }[];
  allowanceCategories: { id: string; name: string; items: number }[];
  suppliers: { id: string; name: string; leadTimeDays: number | null; archived: boolean }[];
  itemCount: number;
};
const settingsOf = (j: unknown) => (j as { settings: Settings }).settings;

describe('EZD-1609 /api/settings/catalog', () => {
  let tenant = '';
  let ownerCookies: Map<string, string>;
  let crewCookies: Map<string, string>;

  beforeAll(async () => {
    tenant = await createTenant();
    const owner = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, owner.membershipId, ['settings_catalog', 'view_projects']);
    const crew = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, crew.membershipId, ['view_projects', 'edit_catalog']);
    ownerCookies = await cookiesFor(owner.email);
    crewCookies = await cookiesFor(crew.email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    emitMock.mockClear();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('GET: 401 signed out, 403 without settings_catalog; a new company has the standard categories only', async () => {
    expect((await get()).res.status).toBe(401);
    state.store = new Map(crewCookies);
    const denied = await get();
    expect(denied.res.status).toBe(403);
    expect(denied.json).toEqual(FORBIDDEN);
    state.store = new Map(ownerCookies);
    const r = await get();
    expect(r.res.status).toBe(200);
    expect(r.res.headers.get('cache-control') ?? '').toContain('no-store');
    const s = settingsOf(r.json);
    expect(s.categories.map((c) => c.key)).toEqual(STANDARD);
    expect(s.categories.every((c) => !c.custom && c.items === 0 && c.allowance === null)).toBe(true);
    expect(s.allowanceCategories).toEqual([]);
    expect(s.suppliers).toEqual([]);
    expect(s.itemCount).toBe(0);
  });

  it('PUT: 403 without settings_catalog; 400 for a bad body; 409 for a repeated name; nothing saved, no event', async () => {
    state.store = new Map(crewCookies);
    expect((await put({ categories: [] })).res.status).toBe(403);
    state.store = new Map(ownerCookies);
    const sup = { id: null, name: 'A', contact: null, phone: null, email: null, leadTimeDays: 7, archived: false };
    for (const bad of [
      '{',
      [],
      { other: 1 },
      { categories: [{ key: null, name: ' ', allowance: null }] },
      { categories: [{ key: 'tile', name: 'Tiles', allowance: null }] },
      { categories: [{ key: null, name: 'x'.repeat(61), allowance: null }] },
      { suppliers: [{ ...sup, leadTimeDays: 366 }] },
      { suppliers: [{ ...sup, leadTimeDays: 1.5 }] },
      { suppliers: [{ ...sup, archived: 'no' }] },
      { allowanceCategories: [{ id: 'nope', name: 'Tile' }] },
    ]) {
      const r = await put(bad);
      expect(r.res.status, JSON.stringify(bad)).toBe(400);
    }
    const dup = await put({ suppliers: [sup, { ...sup, name: ' a ' }] });
    expect(dup.res.status).toBe(409);
    expect(dup.json).toMatchObject({ error: { code: 'name_taken' } });
    expect(settingsOf((await get()).json).suppliers).toEqual([]);
    expect(emitMock).not.toHaveBeenCalled();
  });

  it('AC-EZD-1609-1: a custom category in use is refused 409 with the count; once unused it is removed', async () => {
    state.store = new Map(ownerCookies);
    const added = await put({ categories: [{ key: null, name: 'Shelving + brackets', allowance: null }] });
    expect(added.res.status).toBe(200);
    expect(emitMock).toHaveBeenCalledTimes(1);
    expect(emitMock.mock.calls[0][0]).toBe('catalog.settings_updated');
    expect(emitMock.mock.calls[0][1]).toEqual({ section: 'catalog', parts: ['categories'] });
    expect(emitMock.mock.calls[0][2]).toMatchObject({ tenantId: tenant });
    const custom = settingsOf(added.json).categories.find((c) => c.custom)!;
    expect(custom).toMatchObject({ name: 'Shelving + brackets', items: 0, allowance: null });

    const [item] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name)
      values (${tenant}::uuid, ${custom.key}, 'Wall bracket 12in') returning id`;
    const listed = settingsOf((await get()).json);
    expect(listed.categories.find((c) => c.key === custom.key)?.items).toBe(1);
    expect(listed.itemCount).toBe(1);

    emitMock.mockClear();
    const refused = await put({ categories: [] });
    expect(refused.res.status).toBe(409);
    expect(refused.json).toEqual({
      error: {
        code: 'category_in_use',
        message_key: 'office.catalog_settings.category_in_use',
        items: 1,
        which: custom.key,
      },
    });
    expect(emitMock).not.toHaveBeenCalled();
    expect(settingsOf((await get()).json).categories.some((c) => c.key === custom.key)).toBe(true);

    await harnessSql()`update public.catalog_item set category = 'cabinets' where id = ${item!.id}::uuid`;
    const removed = await put({ categories: [] });
    expect(removed.res.status).toBe(200);
    const after = settingsOf(removed.json);
    expect(after.categories.map((c) => c.key)).toEqual(STANDARD);
    expect(after.categories.find((c) => c.key === 'cabinets')?.items).toBe(1);
  });

  it('PUT: suppliers and allowance categories; the same lists again emit nothing', async () => {
    state.store = new Map(ownerCookies);
    const body = {
      allowanceCategories: [{ id: null, name: 'Cabinets' }],
      suppliers: [
        { id: null, name: 'Stone Yard', contact: 'Lee', phone: null, email: null, leadTimeDays: 10, archived: false },
      ],
    };
    const r = await put(body);
    expect(r.res.status).toBe(200);
    expect(emitMock.mock.calls[0][1]).toEqual({ section: 'catalog', parts: ['allowance_categories', 'suppliers'] });
    const s = settingsOf(r.json);
    expect(s.allowanceCategories).toMatchObject([{ name: 'Cabinets', items: 0 }]);
    expect(s.suppliers).toMatchObject([{ name: 'Stone Yard', leadTimeDays: 10, archived: false }]);

    emitMock.mockClear();
    const again = await put({
      allowanceCategories: s.allowanceCategories.map((a) => ({ id: a.id, name: a.name })),
      suppliers: [{ ...body.suppliers[0], id: s.suppliers[0]!.id }],
    });
    expect(again.res.status).toBe(200);
    expect(emitMock).not.toHaveBeenCalled();
  });
});

// EZD-1617 (AC-EZD-1617-1; S15e Pricing "Default markup % ... Hidden without See sell prices"; 13b R2; assumptions
// EZD-1617 Settled "Where the category markup lives", "What a category markup change does to items"). Expected values:
// a tile item and a cabinet item at cost 100.00 with no markup; Tile markup 30 → tile sell 130.00, cabinet unchanged.
describe('EZD-1617 /api/settings/catalog markup', () => {
  let tenant = '';
  let sellCookies: Map<string, string>;
  let noSellCookies: Map<string, string>;

  beforeAll(async () => {
    tenant = await createTenant();
    const seller = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, seller.membershipId, ['settings_catalog', 'view_projects', 'see_sell_prices']);
    const plain = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, plain.membershipId, ['settings_catalog', 'view_projects']);
    sellCookies = await cookiesFor(seller.email);
    noSellCookies = await cookiesFor(plain.email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    emitMock.mockClear();
  });

  type WithMarkup = { categories: { key: string; markupPct?: number | null }[] };
  const markups = (j: unknown) => (j as { settings: WithMarkup }).settings.categories;

  it('AC-EZD-1617-1: the Tile markup at 30 sells tile items at 130.00 and leaves cabinet items alone', async () => {
    const [tile] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name, unit_cost)
      values (${tenant}::uuid, 'tile', 'Subway tile', 100) returning id`;
    const [cabinet] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name, unit_cost)
      values (${tenant}::uuid, 'cabinets', 'Base 24', 100) returning id`;
    state.store = new Map(sellCookies);
    const before = await get();
    expect(markups(before.json).every((c) => c.markupPct === null)).toBe(true);

    const r = await put({ categories: [{ key: 'tile', name: null, allowance: null, markup: 30 }] });
    expect(r.res.status).toBe(200);
    expect(markups(r.json).find((c) => c.key === 'tile')?.markupPct).toBe(30);
    expect(markups(r.json).find((c) => c.key === 'cabinets')?.markupPct).toBeNull();
    expect(emitMock.mock.calls[0]?.[1]).toEqual({ section: 'catalog', parts: ['categories'] });
    const sells = await harnessSql()<{ id: string; sell: string | null }[]>`
      select id, sell_price::text as sell from public.catalog_item where id in (${tile!.id}::uuid, ${cabinet!.id}::uuid)`;
    const sellOf = (id: string) => sells.find((s) => s.id === id)?.sell ?? null;
    expect(sellOf(tile!.id)).toBe('130.00');
    expect(sellOf(cabinet!.id)).toBeNull();
  });

  it('without See sell prices: no markupPct in the answer and a markup in the body is refused 403', async () => {
    state.store = new Map(noSellCookies);
    const r = await get();
    expect(r.res.status).toBe(200);
    expect(markups(r.json).every((c) => !('markupPct' in c))).toBe(true);
    expect(JSON.stringify(r.json)).not.toMatch(/markup/i);
    const refused = await put({ categories: [{ key: 'tile', name: null, allowance: null, markup: 5 }] });
    expect(refused.res.status).toBe(403);
    expect(refused.json).toEqual(FORBIDDEN);
    const [row] = await harnessSql()<{ m: string }[]>`
      select markup_pct::text as m from public.catalog_category where tenant_id = ${tenant}::uuid and key = 'tile'`;
    expect(row?.m).toBe('30.00');
  });

  it('a markup below 0 is refused 400', async () => {
    state.store = new Map(sellCookies);
    const r = await put({ categories: [{ key: 'tile', name: null, allowance: null, markup: -5 }] });
    expect(r.res.status).toBe(400);
  });
});
