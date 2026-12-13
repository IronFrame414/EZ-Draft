// EZD-1608 (AC-EZD-1608-1 "The snapshot changes only after the user accepts the change"; S09 Controls "Refresh prices",
// "Price snapshot indicator"; Permissions "Refresh prices: Edit catalog", "Cost: See company costs. Sell price ...: See
// sell prices"; Events emitted "catalog_price.refreshed (new)"; vault/build/assumptions/EZD-1608.md Settled rows): the
// routes POST /api/catalog/[id]/refresh, GET /api/projects/[id]/price-snapshots, POST .../price-snapshots/refresh and
// PATCH .../price-snapshots/checks/[checkId]. Same sign-in and mocks as app/src/app/api/catalog/[id]/route.test.ts; the
// job runner's kick is mocked (no job runs): the pending checks are written here as the job writes them.
// Expected values: the item is cost $200.00 at markup 35 % (sell $270.00, Decision 4); a read of $289.00 makes sell
// 289 × 1.35 = $390.15; the event payload is the ids, the changed field names and the discontinued flag, no prices
// (Settled "catalog_price.refreshed payload").
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setPermissions } from '../../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../../../../test-harness/rls/fixtures';
import { createSessionClient, type SessionCookieJar } from '../../../../../server/auth/supabase-server';
import { holdJobQueueSharedForFile } from '../../../../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const state = vi.hoisted(() => ({ store: new Map<string, string>() }));

vi.mock('../../../../../server/jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));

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

type Answer = { status: number; json: Record<string, unknown> };
const codeOf = (a: Answer) => (a.json as { error?: { code?: string } }).error?.code;
const jsonOf = async (res: Response): Promise<Answer> => ({
  status: res.status,
  json: (await res.json()) as Record<string, unknown>,
});

async function refreshItem(itemId: string, body: unknown): Promise<Answer> {
  const { POST } = await import('../../../catalog/[id]/refresh/route');
  return jsonOf(
    await POST(
      new Request(`http://localhost/api/catalog/${itemId}/refresh`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: itemId }) },
    ),
  );
}

async function list(projectId: string): Promise<Answer> {
  const { GET } = await import('./route');
  return jsonOf(
    await GET(new Request(`http://localhost/api/projects/${projectId}/price-snapshots`), {
      params: Promise.resolve({ id: projectId }),
    }),
  );
}

async function refreshAll(projectId: string): Promise<Answer> {
  const { POST } = await import('./refresh/route');
  return jsonOf(
    await POST(new Request(`http://localhost/api/projects/${projectId}/price-snapshots/refresh`, { method: 'POST' }), {
      params: Promise.resolve({ id: projectId }),
    }),
  );
}

async function decide(projectId: string, checkId: string, body: unknown): Promise<Answer> {
  const { PATCH } = await import('./checks/[checkId]/route');
  return jsonOf(
    await PATCH(
      new Request(`http://localhost/api/projects/${projectId}/price-snapshots/checks/${checkId}`, {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: projectId, checkId }) },
    ),
  );
}

describe('EZD-1608 price snapshot routes', () => {
  let tenant = '';
  let other = '';
  let p1 = '';
  let p2 = '';
  const ids: Record<'editor' | 'money' | 'cost' | 'viewer' | 'listed' | 'stranger', string> = {
    editor: '',
    money: '',
    cost: '',
    viewer: '',
    listed: '',
    stranger: '',
  };
  const jars = new Map<string, Map<string, string>>();
  const as = (who: keyof typeof ids) => {
    state.store = new Map(jars.get(who));
  };

  async function itemOf(name: string, sourceUrl: string | null, project: string | null = null): Promise<string> {
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, project_id, category, subcategory, name, unit_cost, markup_pct,
        sell_price, source_url)
      values (${tenant}::uuid, ${project}::uuid, 'plumbing_fixtures', 'faucet', ${name}, 200, 35, 270, ${sourceUrl})
      returning id`;
    return row!.id;
  }

  async function snapshot(projectId: string, itemId: string): Promise<void> {
    await harnessSql()`
      insert into public.project_price_snapshot (tenant_id, project_id, catalog_item_id, unit_cost, sell_price)
      values (${tenant}::uuid, ${projectId}::uuid, ${itemId}::uuid, 200, 270)`;
  }

  // A finished check job's pending result, as catalog.check_price writes it.
  async function pendingCheck(projectId: string, itemId: string, read: number | null, discontinued = false): Promise<string> {
    const [job] = await harnessSql()<{ id: string }[]>`
      insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, created_by)
      values (${tenant}::uuid, ${projectId}::uuid, 'ai_read', '{}'::jsonb, 'done', 3, ${ids.money}::uuid)
      returning id`;
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_price_check (tenant_id, project_id, catalog_item_id, job_id, read_unit_cost, discontinued)
      values (${tenant}::uuid, ${projectId}::uuid, ${itemId}::uuid, ${job!.id}::uuid, ${read}, ${discontinued})
      returning id`;
    return row!.id;
  }

  async function snapshotMoney(projectId: string, itemId: string) {
    const [row] = await harnessSql()<{ unit_cost: string; sell_price: string }[]>`
      select unit_cost::text, sell_price::text from public.project_price_snapshot
      where project_id = ${projectId}::uuid and catalog_item_id = ${itemId}::uuid`;
    return row;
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
    await make('viewer', ['view_projects', 'see_company_costs', 'see_sell_prices']);
    await make('listed', ['view_projects', 'edit_catalog'], { scope: 'listed', listed: [p2] });
    await make('stranger', ['view_projects', 'edit_catalog', 'see_company_costs'], { t: other, listed: [p3!] });
  }, 120000);

  afterEach(() => {
    state.store = new Map();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('POST /api/catalog/[id]/refresh: 401, 403, 404, 400, no source link, then 202 with a check job', async () => {
    const linked = await itemOf('Linked faucet', 'https://shop.example.com/p');
    const bare = await itemOf('Bare faucet', null);
    const elsewhere = await itemOf('Other project faucet', 'https://shop.example.com/q', p2);
    expect((await refreshItem(linked, { projectId: p1 })).status).toBe(401);
    as('viewer');
    expect(codeOf(await refreshItem(linked, { projectId: p1 }))).toBe('permission_denied');
    as('editor');
    expect(codeOf(await refreshItem('not-a-uuid', { projectId: p1 }))).toBe('catalog_item_not_found');
    expect(codeOf(await refreshItem(linked, 'nope'))).toBe('invalid_input');
    expect(codeOf(await refreshItem(bare, { projectId: p1 }))).toBe('no_source_link');
    expect(codeOf(await refreshItem(elsewhere, { projectId: p1 }))).toBe('catalog_item_not_found');
    as('listed');
    expect((await refreshItem(linked, { projectId: p1 })).status).toBe(404);
    as('stranger');
    expect(codeOf(await refreshItem(linked, { projectId: p1 }))).not.toBeUndefined();
    as('editor');
    const started = await refreshItem(linked, { projectId: p1 });
    expect(started.status).toBe(202);
    const [job] = await harnessSql()<{ project_id: string; kind: string; payload: unknown }[]>`
      select project_id, kind, payload from public.job where id = ${started.json.jobId as string}::uuid`;
    expect(job).toEqual({ project_id: p1, kind: 'ai_read', payload: { purpose: 'catalog.check_price', input: { itemId: linked } } });
  });

  it('POST .../price-snapshots/refresh starts one check per item in the project with a source link', async () => {
    const [p] = await createProjects(tenant, 1);
    const snapped = await itemOf('Snapped faucet', 'https://shop.example.com/a');
    const snappedBare = await itemOf('Snapped bare', null);
    const own = await itemOf('Own faucet', 'https://shop.example.com/b', p!);
    await itemOf('Unrelated faucet', 'https://shop.example.com/c');
    await snapshot(p!, snapped);
    await snapshot(p!, snappedBare);
    expect((await refreshAll(p!)).status).toBe(401);
    as('viewer');
    expect((await refreshAll(p!)).status).toBe(403);
    as('listed');
    expect((await refreshAll(p!)).status).toBe(404);
    as('editor');
    const out = await refreshAll(p!);
    expect(out.status).toBe(202);
    const jobs = out.json.jobs as { itemId: string; jobId: string }[];
    expect(jobs.map((j) => j.itemId).sort()).toEqual([snapped, own].sort());
  });

  it('AC-EZD-1608-1: GET lists the change; the snapshot changes only on Accept, for this project only', async () => {
    const item = await itemOf('Accept faucet', 'https://shop.example.com/p');
    await snapshot(p1, item);
    await snapshot(p2, item);
    const checkId = await pendingCheck(p1, item, 289);
    expect((await list(p1)).status).toBe(401);
    as('money');
    const listed = await list(p1);
    expect(listed.status).toBe(200);
    expect(listed.json.snapshots).toContainEqual({ itemId: item, capturedAt: expect.any(String), unitCost: 200, sellPrice: 270 });
    expect(listed.json.checks).toContainEqual({
      id: checkId,
      itemId: item,
      name: 'Accept faucet',
      priceChanged: true,
      discontinued: false,
      createdAt: expect.any(String),
      oldUnitCost: 200,
      newUnitCost: 289,
      oldSellPrice: 270,
      newSellPrice: 390.15,
    });
    // Listing changed nothing.
    expect(await snapshotMoney(p1, item)).toEqual({ unit_cost: '200.00', sell_price: '270.00' });
    as('viewer');
    expect((await decide(p1, checkId, { decision: 'accept' })).status).toBe(403);
    as('money');
    expect(codeOf(await decide(p1, checkId, { decision: 'maybe' }))).toBe('invalid_input');
    expect(codeOf(await decide(p1, 'not-a-uuid', { decision: 'accept' }))).toBe('price_check_not_found');
    const accepted = await decide(p1, checkId, { decision: 'accept' });
    expect(accepted.status).toBe(200);
    expect(accepted.json.snapshot).toEqual({ itemId: item, capturedAt: expect.any(String), unitCost: 289, sellPrice: 390.15 });
    expect(await snapshotMoney(p1, item)).toEqual({ unit_cost: '289.00', sell_price: '390.15' });
    expect(await snapshotMoney(p2, item)).toEqual({ unit_cost: '200.00', sell_price: '270.00' });
    expect(codeOf(await decide(p1, checkId, { decision: 'reject' }))).toBe('price_check_not_found');
    const events = await harnessSql()<{ details: Record<string, unknown>; actor: string }[]>`
      select details, actor_app_user_id as actor from public.event_log
      where tenant_id = ${tenant}::uuid and action = 'catalog_price.refreshed' and details ->> 'itemId' = ${item}`;
    expect(events).toEqual([
      { details: { itemId: item, projectId: p1, fields: ['unitCost', 'sellPrice'], discontinued: false }, actor: ids.money },
    ]);
  });

  it('Reject changes nothing and sends no event', async () => {
    const item = await itemOf('Reject faucet', 'https://shop.example.com/p');
    await snapshot(p1, item);
    const checkId = await pendingCheck(p1, item, 289);
    as('money');
    const rejected = await decide(p1, checkId, { decision: 'reject' });
    expect(rejected.status).toBe(200);
    expect(rejected.json.snapshot).toMatchObject({ unitCost: 200, sellPrice: 270 });
    expect(await snapshotMoney(p1, item)).toEqual({ unit_cost: '200.00', sell_price: '270.00' });
    const [{ n }] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.event_log
      where action = 'catalog_price.refreshed' and details ->> 'itemId' = ${item}`;
    expect(n).toBe(0);
  });

  it('money follows the switches: no money switch lists only discontinued rows; cost only has no sell keys', async () => {
    const [p] = await createProjects(tenant, 1);
    const priced = await itemOf('Priced faucet', 'https://shop.example.com/p');
    const gone = await itemOf('Gone faucet', 'https://shop.example.com/g');
    await snapshot(p!, priced);
    await pendingCheck(p!, priced, 289);
    const goneCheck = await pendingCheck(p!, gone, null, true);
    as('editor');
    const plain = await list(p!);
    expect(plain.json.snapshots).toEqual([{ itemId: priced, capturedAt: expect.any(String) }]);
    expect(plain.json.checks).toEqual([
      { id: goneCheck, itemId: gone, name: 'Gone faucet', priceChanged: false, discontinued: true, createdAt: expect.any(String) },
    ]);
    as('cost');
    const cost = await list(p!);
    expect(cost.json.snapshots).toEqual([{ itemId: priced, capturedAt: expect.any(String), unitCost: 200 }]);
    const row = (cost.json.checks as Record<string, unknown>[]).find((c) => c.itemId === priced);
    expect(row).toMatchObject({ oldUnitCost: 200, newUnitCost: 289 });
    expect(Object.keys(row!)).not.toContain('newSellPrice');
    as('editor');
    const accepted = await decide(p!, goneCheck, { decision: 'accept' });
    expect(accepted.status).toBe(200);
    const [mark] = await harnessSql()<{ discontinued: boolean }[]>`
      select discontinued_at is not null as discontinued from public.catalog_item where id = ${gone}::uuid`;
    expect(mark).toEqual({ discontinued: true });
    as('stranger');
    expect((await list(p!)).status).toBe(404);
  });
});
