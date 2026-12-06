// EZD-1607 (AC-EZD-1607-1 "Starring an item lists it under Standard spec"; S09 Decisions 4, 8 and 11; Permissions "View
// catalog drawer: View projects", "Cost: See company costs. Sell price, markup ...: See sell prices", "Add product, edit
// fields ...: Edit catalog"; Events emitted "catalog_item.updated (new)"; vault/build/assumptions/EZD-1607.md Settled
// rows): GET, PATCH and DELETE /api/catalog/[id]. Same sign-in and mocks as ../create.test.ts.
// Expected values: the route header order; sell from the Decision 4 formula, cost × (1 + markup / 100) rounded half up
// to the cent: 200.00 at 35% = 270.00, 200.00 at 10% = 220.00; the event payload is the item id, its group and the
// changed field names (Settled "ids and changed field names, no money"); Delete hides the item (Settled "Delete hides the
// item ... Deleted items are not listed").
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setPermissions } from '../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../../../test-harness/rls/fixtures';
import { createSessionClient, type SessionCookieJar } from '../../../../server/auth/supabase-server';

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
type Detail = Record<string, unknown> & { id: string; name: string; isStandardSpec: boolean };

const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function get(id: string): Promise<{ status: number; json: Record<string, unknown> }> {
  const { GET } = await import('./route');
  const res = await GET(new Request(`http://localhost/api/catalog/${id}`), params(id));
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

async function patch(id: string, body: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const { PATCH } = await import('./route');
  const res = await PATCH(
    new Request(`http://localhost/api/catalog/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    params(id),
  );
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

async function del(id: string): Promise<{ status: number; json: Record<string, unknown> | null }> {
  const { DELETE } = await import('./route');
  const res = await DELETE(new Request(`http://localhost/api/catalog/${id}`, { method: 'DELETE' }), params(id));
  const text = await res.text();
  return { status: res.status, json: text === '' ? null : (JSON.parse(text) as Record<string, unknown>) };
}

describe('EZD-1607 /api/catalog/[id]', () => {
  let tenant = '';
  let other = '';
  let p1 = '';
  let p2 = '';
  const ids: Record<'editor' | 'money' | 'cost' | 'sell' | 'viewer' | 'listed' | 'stranger', string> = {
    editor: '',
    money: '',
    cost: '',
    sell: '',
    viewer: '',
    listed: '',
    stranger: '',
  };
  const jars = new Map<string, Map<string, string>>();
  const as = (who: keyof typeof ids) => {
    state.store = new Map(jars.get(who));
  };

  async function itemOf(name: string, project: string | null = null): Promise<string> {
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, project_id, category, subcategory, name, brand, model, width, depth,
        height, finish, unit_cost, markup_pct, sell_price, lead_time_text, lead_time_days, install_specs, ai_confidence)
      values (${tenant}::uuid, ${project}::uuid, 'plumbing_fixtures', 'faucet', ${name}, 'Shop', '7594-MB', 2.25, 9.75,
        17.5, 'Matte black', 200, 35, 270, 'Ships in 2–4 days', 4, ${harnessSql().json({ cutout: { width: 1.5, depth: null } })},
        ${harnessSql().json({ name: { level: 'high', reason: null }, price: { level: 'check', reason: 'List $289.00' } })})
      returning id`;
    return row.id;
  }

  async function events(itemId: string) {
    return harnessSql()<{ details: Record<string, unknown>; actor: string }[]>`
      select details, actor_app_user_id as actor from public.event_log
      where tenant_id = ${tenant}::uuid and action = 'catalog_item.updated' and details ->> 'itemId' = ${itemId}
      order by at`;
  }

  beforeAll(async () => {
    tenant = await createTenant();
    other = await createTenant();
    [p1, p2] = await createProjects(tenant, 2);
    const [p3] = await createProjects(other, 1);
    const make = async (
      who: keyof typeof ids,
      perms: Parameters<typeof setPermissions>[2],
      opts: { scope?: 'all' | 'listed'; listed?: string[]; t?: string } = {},
    ) => {
      const t = opts.t ?? tenant;
      const m = await createMember({ tenantId: t, scope: opts.scope ?? 'all', listed: opts.listed ?? [] });
      await setPermissions(t, m.membershipId, perms);
      ids[who] = m.appUserId;
      jars.set(who, await cookiesFor(m.email));
    };
    await make('editor', ['view_projects', 'edit_catalog']);
    await make('money', ['view_projects', 'edit_catalog', 'see_company_costs', 'see_sell_prices']);
    await make('cost', ['view_projects', 'edit_catalog', 'see_company_costs']);
    await make('sell', ['view_projects', 'edit_catalog', 'see_sell_prices']);
    await make('viewer', ['view_projects']);
    await make('listed', ['view_projects', 'edit_catalog'], { scope: 'listed', listed: [p2] });
    await make('stranger', ['view_projects', 'edit_catalog'], { t: other, listed: [p3!] });
  }, 120000);

  afterEach(() => {
    state.store = new Map();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('GET answers 401, 404 for a bad id, another company’s or an out-of-scope item, then the item; money per switch', async () => {
    const lib = await itemOf('Detail faucet');
    const own = await itemOf('Project faucet', p1);
    expect((await get(lib)).status).toBe(401);
    as('viewer');
    expect(codeOf((await get('not-a-uuid')).json)).toBe('catalog_item_not_found');
    const plain = (await get(lib)).json.item as Detail;
    expect(plain.name).toBe('Detail faucet');
    expect(plain.leadTimeText).toBe('Ships in 2–4 days');
    expect(plain.installSpecs).toEqual({ cutout: { width: 1.5, depth: null } });
    expect(Object.keys(plain)).not.toContain('unitCost');
    expect(Object.keys(plain)).not.toContain('sellPrice');
    expect(Object.keys(plain)).not.toContain('markupPct');
    // The Price row's reason states the price: not without See company costs.
    expect(plain.aiConfidence).toEqual({ name: { level: 'high', reason: null } });
    as('money');
    const full = (await get(lib)).json.item as Detail;
    expect(full.unitCost).toBe(200);
    expect(full.sellPrice).toBe(270);
    expect(full.markupPct).toBe(35);
    expect((full.aiConfidence as Record<string, unknown>).price).toEqual({ level: 'check', reason: 'List $289.00' });
    as('listed');
    expect((await get(own)).status).toBe(404);
    as('stranger');
    expect((await get(lib)).status).toBe(404);
  });

  it('AC-EZD-1607-1: starring an item lists it under Standard spec; catalog_item.updated names the field, no money', async () => {
    const id = await itemOf('Starred faucet');
    as('viewer');
    const denied = await patch(id, { isStandardSpec: true });
    expect(denied.status).toBe(403);
    expect(codeOf(denied.json)).toBe('permission_denied');
    as('editor');
    const starred = await patch(id, { isStandardSpec: true });
    expect(starred.status).toBe(200);
    expect((starred.json.item as Detail).isStandardSpec).toBe(true);
    const { GET } = await import('../route');
    const drawer = (await (await GET(new Request('http://localhost/api/catalog?view=drawer'))).json()) as {
      items: { id: string; isStandardSpec: boolean }[];
    };
    expect(drawer.items.find((i) => i.id === id)?.isStandardSpec).toBe(true);
    const logged = await events(id);
    expect(logged).toHaveLength(1);
    expect(logged[0]!.details).toEqual({ itemId: id, category: 'plumbing_fixtures', fields: ['isStandardSpec'] });
    expect(logged[0]!.actor).toBe(ids.editor);
    // Nothing changed: no write, no event.
    expect((await patch(id, { isStandardSpec: true })).status).toBe(200);
    expect(await events(id)).toHaveLength(1);
    // Unstarring takes it off.
    expect(((await patch(id, { isStandardSpec: false })).json.item as Detail).isStandardSpec).toBe(false);
  });

  it('PATCH: 400 for a bad body, 404 for another company’s item; edits save; money only per switch', async () => {
    const id = await itemOf('Edited faucet');
    as('editor');
    expect(codeOf((await patch(id, '{')).json)).toBe('invalid_input');
    expect((await patch(id, { name: '  ' })).status).toBe(400);
    expect((await patch(id, { category: 'furniture' })).status).toBe(400);
    expect((await patch(id, { readId: id })).status).toBe(400);
    as('stranger');
    expect((await patch(id, { name: 'Taken' })).status).toBe(404);
    // No money switch: the name saves, the money sent is ignored.
    as('editor');
    const named = await patch(id, { name: 'Renamed faucet', unitCost: 1, markupPct: 0 });
    expect(named.status).toBe(200);
    expect(Object.keys(named.json.item as Detail)).not.toContain('unitCost');
    const money = async () =>
      (
        await harnessSql()<{ name: string; cost: string; markup: string; sell: string }[]>`
          select name, unit_cost::text as cost, markup_pct::text as markup, sell_price::text as sell
          from public.catalog_item where id = ${id}::uuid`
      )[0]!;
    expect(await money()).toEqual({ name: 'Renamed faucet', cost: '200.00', markup: '35.00', sell: '270.00' });
    expect((await events(id)).at(-1)!.details).toEqual({ itemId: id, category: 'plumbing_fixtures', fields: ['name'] });
    // See sell prices only: markup saves, sell is the stored cost at the new markup (200.00 at 10% = 220.00).
    as('sell');
    const marked = (await patch(id, { markupPct: 10, unitCost: 5 })).json.item as Detail;
    expect(Object.keys(marked)).not.toContain('unitCost');
    expect(marked.sellPrice).toBe(220);
    expect(await money()).toMatchObject({ cost: '200.00', markup: '10.00', sell: '220.00' });
    // See company costs only: cost saves, sell follows (300.00 at 10% = 330.00), markup unchanged.
    as('cost');
    const costed = (await patch(id, { unitCost: 300, markupPct: 50 })).json.item as Detail;
    expect(costed.unitCost).toBe(300);
    expect(Object.keys(costed)).not.toContain('sellPrice');
    expect(await money()).toMatchObject({ cost: '300.00', markup: '10.00', sell: '330.00' });
    const fields = (await events(id)).map((e) => e.details.fields);
    expect(fields).toEqual([['name'], ['markupPct'], ['unitCost']]);
    for (const e of await events(id)) {
      expect(Object.keys(e.details).sort()).toEqual(['category', 'fields', 'itemId']);
    }
  });

  it('a save of one field writes only that field and names only it in the event', async () => {
    const id = await itemOf('One-field faucet');
    await harnessSql()`update public.catalog_item set width = 30.1, lead_time_text = null, lead_time_days = 7
      where id = ${id}::uuid`;
    const row = async () =>
      (
        await harnessSql()<Record<string, unknown>[]>`
          select finish, width::text as width, lead_time_text, lead_time_days, install_specs, unit_cost::text as cost
          from public.catalog_item where id = ${id}::uuid`
      )[0]!;
    const before = await row();
    as('editor');
    expect((await patch(id, { finish: 'Brushed nickel' })).status).toBe(200);
    expect(await row()).toEqual({ ...before, finish: 'Brushed nickel' });
    expect((await events(id)).map((e) => e.details.fields)).toEqual([['finish']]);
  });

  it('DELETE: 403 without Edit catalog, 404 for another company; the item leaves the drawer, the plain list marks it deleted, and its row stays', async () => {
    const id = await itemOf('Deleted faucet');
    as('viewer');
    expect((await del(id)).status).toBe(403);
    as('stranger');
    expect((await del(id)).status).toBe(404);
    as('editor');
    const gone = await del(id);
    expect(gone.status).toBe(204);
    expect(gone.json).toBeNull();
    expect((await del(id)).status).toBe(404);
    expect((await get(id)).status).toBe(404);
    expect((await patch(id, { name: 'Back' })).status).toBe(404);
    const { GET } = await import('../route');
    const drawer = (await (await GET(new Request('http://localhost/api/catalog?view=drawer'))).json()) as {
      items: { id: string }[];
    };
    expect(drawer.items.map((i) => i.id)).not.toContain(id);
    const list = (await (await GET(new Request(`http://localhost/api/catalog?project=${p1}`))).json()) as {
      items: { id: string; name: string; deleted?: true }[];
    };
    // The plain list still names the item for objects that already use it, marked deleted (pickers leave it out).
    expect(list.items.find((i) => i.id === id)).toMatchObject({ name: 'Deleted faucet', deleted: true });
    expect(list.items.filter((i) => i.id !== id).every((i) => i.deleted === undefined)).toBe(true);
    const [row] = await harnessSql()<{ name: string; deleted: boolean }[]>`
      select name, deleted_at is not null as deleted from public.catalog_item where id = ${id}::uuid`;
    expect(row).toEqual({ name: 'Deleted faucet', deleted: true });
    expect((await events(id)).at(-1)!.details).toEqual({ itemId: id, category: 'plumbing_fixtures', fields: ['deleted'] });
  });
});
