// EZD-1606 (AC-EZD-1606-1 "An item saved with the box off appears only in this project"; S09 Controls "Checkbox: Save
// to company library | When on, item saves to the tenant catalog. Default on. | When off, item is saved to this project
// only", "Add to catalog"; Permissions "Add product, edit fields, Save to company library ... Edit catalog", "Cost: See
// company costs. Sell price, markup ...: See sell prices"; Decisions 4 and 5; Q-0192; vault/build/assumptions/EZD-1606.md
// Settled rows; assumptions EZD-1605 "Sell and markup", "Money rows for a member without the money switches", "Sell for
// a member with See sell prices but not See company costs"): POST /api/catalog, and the lists that must not carry a
// project-only item into another project. Same sign-in and mocks as read-link/route.test.ts.
// Expected values: the route header order; sell from the Decision 4 formula, cost × (1 + markup / 100) rounded half up
// to the cent: 100.00 at 35% = 135.00 (assumptions EZD-1605 "Sell and markup") and the read's page price 289.00 at 35%
// = 390.15 (the EZD-1605 e2e's worked value); the event payload is the item id and group only (Settled "Events").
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
import { holdJobQueueSharedForFile } from '../../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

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
const URL_OK = 'https://www.shop.example.com/kitchen/faucets/pull-down-kitchen-faucet';

type Item = { id: string; name: string; projectId: string | null; category: string; sellPrice?: number | null };

async function post(json: unknown): Promise<{ status: number; json: Record<string, unknown> }> {
  const { POST } = await import('./route');
  const res = await POST(
    new Request('http://localhost/api/catalog', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof json === 'string' ? json : JSON.stringify(json),
    }),
  );
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

async function names(query: string): Promise<string[]> {
  const { GET } = await import('./route');
  const res = await GET(new Request(`http://localhost/api/catalog${query}`));
  expect(res.status).toBe(200);
  const body = (await res.json()) as { items: { name: string }[] };
  return body.items.map((i) => i.name);
}

function itemOf(readId: string, name: string, extra: Record<string, unknown> = {}) {
  return {
    readId,
    name,
    category: 'plumbing_fixtures',
    subcategory: 'faucet',
    brand: 'Shop',
    model: '7594-MB',
    sku: null,
    finish: 'Matte black',
    width: 2.25,
    depth: 9.75,
    height: 17.5,
    leadTimeText: 'Ships in 2–4 days',
    leadTimeDays: 4,
    supplier: null,
    allowanceCategory: null,
    sourceUrl: URL_OK,
    installSpecs: {},
    aiConfidence: { name: { level: 'high', reason: null }, price: { level: 'high', reason: 'List $289.00' } },
    ...extra,
  };
}

describe('EZD-1606 POST /api/catalog', () => {
  let tenant = '';
  let other = '';
  let p1 = '';
  let p2 = '';
  const ids: Record<'editor' | 'money' | 'sell' | 'viewer' | 'listed' | 'stranger', string> = {
    editor: '',
    money: '',
    sell: '',
    viewer: '',
    listed: '',
    stranger: '',
  };
  const jars = new Map<string, Map<string, string>>();

  async function readOf(createdBy: string, project = p1, t = tenant): Promise<string> {
    const [job] = await harnessSql()<{ id: string }[]>`
      insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, created_by)
      values (${t}::uuid, ${project}::uuid, 'ai_read', '{}'::jsonb, 'done', 3, ${createdBy}::uuid) returning id`;
    const [read] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_read (tenant_id, project_id, created_by, job_id, mode, source_url, fields, confidence,
        page_cost, thumb_path)
      values (${t}::uuid, ${project}::uuid, ${createdBy}::uuid, ${job.id}::uuid, 'link', ${URL_OK},
        ${harnessSql().json({ name: 'Pull-down kitchen faucet, 1 handle' })},
        ${harnessSql().json({ name: { level: 'high', reason: null } })}, 289, ${`${t}/${project}/catalog-read/${job.id}/thumb.webp`})
      returning id`;
    return read.id;
  }

  const as = (who: keyof typeof ids) => {
    state.store = new Map(jars.get(who));
  };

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

  it('answers 401, 403 without Edit catalog, 400 for a bad body, 404 out of scope and for a read not the caller’s', async () => {
    const read = await readOf(ids.editor);
    const body = { projectId: p1, library: true, item: itemOf(read, 'Order check') };
    expect((await post(body)).status).toBe(401);
    as('viewer');
    const denied = await post(body);
    expect(denied.status).toBe(403);
    expect(codeOf(denied.json)).toBe('permission_denied');
    as('editor');
    expect(codeOf((await post('{')).json)).toBe('invalid_input');
    expect((await post({ ...body, library: 'yes' })).status).toBe(400);
    expect((await post({ ...body, item: { ...body.item, category: 'furniture' } })).status).toBe(400);
    expect((await post({ ...body, item: { ...body.item, name: '  ' } })).status).toBe(400);
    as('listed');
    const outOfScope = await post(body);
    expect(outOfScope.status).toBe(404);
    expect(codeOf(outOfScope.json)).toBe('project_not_found');
    as('money');
    const notMine = await post(body);
    expect(notMine.status).toBe(404);
    expect(codeOf(notMine.json)).toBe('read_not_found');
    // Another company: the project and the read are not theirs (RLS), so nothing is written.
    as('stranger');
    expect((await post(body)).status).toBe(404);
    const [{ n }] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.catalog_item where tenant_id = ${tenant}::uuid and name = 'Order check'`;
    expect(n).toBe(0);
  });

  it('box on: the item joins the company library, the read row goes, and catalog_item.created carries no money', async () => {
    const read = await readOf(ids.editor);
    as('editor');
    const saved = await post({ projectId: p1, library: true, item: itemOf(read, 'Library faucet') });
    expect(saved.status).toBe(201);
    const item = saved.json.item as Item;
    expect(item.projectId).toBeNull();
    expect(item.category).toBe('plumbing_fixtures');
    expect(Object.keys(item)).not.toContain('unitCost');
    expect(Object.keys(item)).not.toContain('sellPrice');
    const [row] = await harnessSql()<{ project_id: string | null; thumb_path: string | null; width: string }[]>`
      select project_id, thumb_path, width::text from public.catalog_item where id = ${item.id}::uuid`;
    expect(row.project_id).toBeNull();
    expect(row.thumb_path).toMatch(/\/thumb\.webp$/);
    expect(Number(row.width)).toBe(2.25);
    const [{ reads }] = await harnessSql()<{ reads: number }[]>`
      select count(*)::int as reads from public.catalog_read where id = ${read}::uuid`;
    expect(reads).toBe(0);
    const events = await harnessSql()<{ details: Record<string, unknown>; actor: string; object_id: string }[]>`
      select details, actor_app_user_id as actor, object_id from public.event_log
      where tenant_id = ${tenant}::uuid and action = 'catalog_item.created' and details ->> 'itemId' = ${item.id}`;
    expect(events).toHaveLength(1);
    expect(events[0]!.details).toEqual({ itemId: item.id, category: 'plumbing_fixtures' });
    expect(events[0]!.actor).toBe(ids.editor);
    expect(events[0]!.object_id).toBe(p1);
    // A library item shows in every project and in the plain list.
    expect(await names('')).toContain('Library faucet');
    expect(await names(`?project=${p2}`)).toContain('Library faucet');
  });

  it('AC-EZD-1606-1: saved with the box off, the item appears only in this project', async () => {
    const read = await readOf(ids.editor);
    as('editor');
    const saved = await post({ projectId: p1, library: false, item: itemOf(read, 'One-off faucet') });
    expect(saved.status).toBe(201);
    const item = saved.json.item as Item;
    expect(item.projectId).toBe(p1);
    expect(await names(`?project=${p1}`)).toContain('One-off faucet');
    expect(await names(`?project=${p2}`)).not.toContain('One-off faucet');
    expect(await names('')).not.toContain('One-off faucet');
    // The drawer read carries the item with its project, and a member who cannot see the project never gets it.
    const { GET } = await import('./route');
    const drawer = (await (await GET(new Request('http://localhost/api/catalog?view=drawer'))).json()) as {
      items: Item[];
      may: { editCatalog: boolean; seeSellPrices: boolean };
    };
    expect(drawer.items.find((i) => i.name === 'One-off faucet')?.projectId).toBe(p1);
    expect(drawer.may).toEqual({ editCatalog: true, seeSellPrices: false });
    as('listed');
    const scoped = (await (await GET(new Request('http://localhost/api/catalog?view=drawer'))).json()) as {
      items: Item[];
    };
    expect(scoped.items.map((i) => i.name)).not.toContain('One-off faucet');
  });

  it('writes cost, markup and sell only for the money switches the member holds (S09 Decision 4)', async () => {
    as('money');
    const withAll = await post({
      projectId: p1,
      library: true,
      item: itemOf(await readOf(ids.money), 'Money faucet', { unitCost: 100, markupPct: 35, sellPrice: 1 }),
    });
    expect(withAll.status).toBe(201);
    expect((withAll.json.item as Item).sellPrice).toBe(135);
    as('sell');
    const sellOnly = await post({
      projectId: p1,
      library: true,
      item: itemOf(await readOf(ids.sell), 'Sell faucet', { unitCost: 5, markupPct: 35 }),
    });
    expect(sellOnly.status).toBe(201);
    as('editor');
    const none = await post({
      projectId: p1,
      library: true,
      item: itemOf(await readOf(ids.editor), 'Plain faucet', { unitCost: 5, markupPct: 35 }),
    });
    expect(none.status).toBe(201);
    const rows = await harnessSql()<
      { name: string; unit_cost: string | null; markup_pct: string | null; sell_price: string | null; price: unknown }[]
    >`
      select name, unit_cost::text, markup_pct::text, sell_price::text, ai_confidence -> 'price' as price
      from public.catalog_item where tenant_id = ${tenant}::uuid and name in ('Money faucet', 'Sell faucet', 'Plain faucet')
      order by name`;
    const by = new Map(rows.map((r) => [r.name, r]));
    expect(by.get('Money faucet')).toMatchObject({ unit_cost: '100.00', markup_pct: '35.00', sell_price: '135.00' });
    expect(by.get('Money faucet')!.price).toEqual({ level: 'high', reason: 'List $289.00' });
    // No See company costs: the typed cost is not written and the price's reason goes; sell comes from the page price.
    expect(by.get('Sell faucet')).toMatchObject({ unit_cost: null, markup_pct: '35.00', sell_price: '390.15' });
    expect(by.get('Sell faucet')!.price).toBeNull();
    expect(by.get('Plain faucet')).toMatchObject({ unit_cost: null, markup_pct: null, sell_price: null, price: null });
  });

  // EZD-2179 (09i Floor tile "the catalog item's coverage per box"): a Tile item saves its coverage per box in
  // install_specs; a value that is not SF above 0 and up to 1,000 is refused.
  it('EZD-2179: a tile item saves its coverage per box; 0 and over 1,000 SF are refused', async () => {
    const read = await readOf(ids.editor);
    as('editor');
    const tile = (name: string, boxCoverage: number) => ({
      projectId: p1,
      library: true,
      item: { ...itemOf(read, name), category: 'tile', subcategory: null, installSpecs: { boxCoverage } },
    });
    expect((await post(tile('Zero tile', 0))).status).toBe(400);
    expect((await post(tile('Huge tile', 1001))).status).toBe(400);
    const saved = await post(tile('Porcelain 12 x 24', 15.5));
    expect(saved.status).toBe(201);
    const [row] = await harnessSql()<{ install_specs: unknown }[]>`
      select install_specs from public.catalog_item where id = ${(saved.json.item as Item).id}::uuid`;
    expect(row!.install_specs).toEqual({ boxCoverage: 15.5 });
  });
});
