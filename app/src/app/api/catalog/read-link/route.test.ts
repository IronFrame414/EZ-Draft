// EZD-1603 (S09 Permissions "Add product ... Edit catalog", "Cost visible only with See company costs"; Controls
// "Product page URL"; vault/build/assumptions/EZD-1603.md Settled "Where the read result goes", "Live updates for the
// read job", "Who sees the pending card"; 03 rule 4): POST, GET and DELETE /api/catalog/read-link. Same sign-in and
// mocks as app/src/app/api/projects/[id]/panel-read/route.test.ts; the job runner kick is mocked (no run starts).
// Expected values: the route header order and the job payload (purpose catalog.read_page on the open project).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../../../test-harness/jobs/queue-lock';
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

vi.mock('../../../../server/jobs/kick', () => ({ kickJobRunner: vi.fn() }));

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

async function jsonOf(res: Response): Promise<unknown> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const codeOf = (json: unknown) => (json as { error?: { code?: string } }).error?.code;
const URL_OK = 'https://www.shop.example.com/kitchen/faucets/pull-down-kitchen-faucet';

async function call(
  method: 'POST' | 'GET' | 'DELETE',
  opts: { json?: unknown; id?: string } = {},
): Promise<{ res: Response; json: unknown }> {
  const route = await import('./route');
  const url = `http://localhost/api/catalog/read-link${opts.id === undefined ? '' : `?id=${opts.id}`}`;
  const req =
    method === 'POST'
      ? new Request(url, {
          method,
          headers: { 'content-type': 'application/json' },
          body: typeof opts.json === 'string' ? opts.json : JSON.stringify(opts.json),
        })
      : new Request(url, { method });
  const res = await route[method](req);
  return { res, json: res.status === 204 ? null : await jsonOf(res) };
}

describe('EZD-1603 catalog read-link route', () => {
  let tenant = '';
  let other = '';
  let p1 = '';
  let p2 = '';
  let p3 = '';
  let editorId = '';
  let costsId = '';
  let editor: Map<string, string>;
  let costs: Map<string, string>;
  let viewer: Map<string, string>;
  let listed: Map<string, string>;
  let release: () => Promise<void>;

  async function readOf(createdBy: string, project = p1): Promise<string> {
    const [job] = await harnessSql()<{ id: string }[]>`
      insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, created_by)
      values (${tenant}::uuid, ${project}::uuid, 'ai_read', '{}'::jsonb, 'done', 3, ${createdBy}::uuid) returning id`;
    const [read] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_read (tenant_id, project_id, created_by, job_id, mode, source_url, fields, confidence, page_cost)
      values (${tenant}::uuid, ${project}::uuid, ${createdBy}::uuid, ${job.id}::uuid, 'link', ${URL_OK},
        ${harnessSql().json({ name: 'Pull-down kitchen faucet, 1 handle', width: 2.25 })},
        ${harnessSql().json({ name: { level: 'high', reason: null } })}, 289)
      returning id`;
    return read.id;
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    other = await createTenant();
    [p1, p2] = await createProjects(tenant, 2);
    [p3] = await createProjects(other, 1);
    const e = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, e.membershipId, ['view_projects', 'edit_catalog']);
    const c = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, c.membershipId, ['view_projects', 'edit_catalog', 'see_company_costs']);
    const v = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, v.membershipId, ['view_projects']);
    const l = await createMember({ tenantId: tenant, scope: 'listed', listed: [p2] });
    await setPermissions(tenant, l.membershipId, ['view_projects', 'edit_catalog']);
    editorId = e.appUserId;
    costsId = c.appUserId;
    editor = await cookiesFor(e.email);
    costs = await cookiesFor(c.email);
    viewer = await cookiesFor(v.email);
    listed = await cookiesFor(l.email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    for (const t of [tenant, other]) {
      if (!t) continue;
      await harnessSql()`delete from public.job where tenant_id = ${t}::uuid`;
    }
    await release?.();
    await cleanup();
    await closeHarness();
  });

  it('POST: 401 without a session', async () => {
    const { res } = await call('POST', { json: { projectId: p1, url: URL_OK } });
    expect(res.status).toBe(401);
  });

  it('POST: 403 without Edit catalog', async () => {
    state.store = new Map(viewer);
    const { res, json } = await call('POST', { json: { projectId: p1, url: URL_OK } });
    expect(res.status).toBe(403);
    expect(codeOf(json)).toBe('permission_denied');
  });

  it('POST: 400 for an unreadable body and for a link the reader never tries', async () => {
    state.store = new Map(editor);
    expect((await call('POST', { json: '{' })).res.status).toBe(400);
    expect(codeOf((await call('POST', { json: { projectId: p1 } })).json)).toBe('invalid_input');
    for (const url of ['ftp://shop.example.com/p', 'https://user:pw@shop.example.com/p', 'javascript:alert(1)']) {
      const { res, json } = await call('POST', { json: { projectId: p1, url } });
      expect(res.status).toBe(400);
      expect(codeOf(json)).toBe('invalid_url');
    }
  });

  it('POST: 404 for a project outside the listed scope or of another company', async () => {
    state.store = new Map(listed);
    expect((await call('POST', { json: { projectId: p1, url: URL_OK } })).res.status).toBe(404);
    state.store = new Map(editor);
    const { res } = await call('POST', { json: { projectId: p3, url: URL_OK } });
    expect([403, 404]).toContain(res.status);
    const [{ n }] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.job where tenant_id = ${other}::uuid`;
    expect(n).toBe(0);
  });

  it('POST: 202 queues one catalog.read_page job on the open project', async () => {
    state.store = new Map(editor);
    const { res, json } = await call('POST', { json: { projectId: p1, url: URL_OK } });
    expect(res.status).toBe(202);
    const jobId = (json as { jobId: string }).jobId;
    const [job] = await harnessSql()<{ project_id: string; kind: string; payload: unknown; created_by: string }[]>`
      select project_id, kind, payload, created_by from public.job where id = ${jobId}::uuid`;
    expect(job).toEqual({
      project_id: p1,
      kind: 'ai_read',
      payload: { purpose: 'catalog.read_page', input: { url: URL_OK } },
      created_by: editorId,
    });
  });

  it('GET: without See company costs the price row confidence (its reason can state the price) is left out too', async () => {
    const withReason = { level: 'check', reason: 'Sale price $289.00, list $349.00' };
    const confidence = { name: { level: 'high', reason: null }, price: withReason };
    const mine = await readOf(editorId);
    const theirs = await readOf(costsId);
    await harnessSql()`
      update public.catalog_read set confidence = ${harnessSql().json(confidence)}
      where id in (${mine}::uuid, ${theirs}::uuid)`;
    state.store = new Map(editor);
    const noCost = (await call('GET', { id: mine })).json as { read: Record<string, unknown> };
    expect(noCost.read).not.toHaveProperty('pageCost');
    expect(noCost.read.confidence).toEqual({ name: { level: 'high', reason: null } });
    expect(JSON.stringify(noCost)).not.toContain('$289');
    state.store = new Map(costs);
    const withCost = (await call('GET', { id: theirs })).json as { read: Record<string, unknown> };
    expect(withCost.read.pageCost).toBe(289);
    expect(withCost.read.confidence).toEqual(confidence);
  });

  it('GET: the creator reads the read; the page price only with See company costs; others get 404', async () => {
    const mine = await readOf(editorId);
    state.store = new Map(editor);
    const { res, json } = await call('GET', { id: mine });
    expect(res.status).toBe(200);
    const read = (json as { read: Record<string, unknown> }).read;
    expect(read.id).toBe(mine);
    expect((read.fields as { name: string }).name).toBe('Pull-down kitchen faucet, 1 handle');
    expect(read).not.toHaveProperty('pageCost');

    const theirs = await readOf(costsId);
    state.store = new Map(costs);
    const withCost = await call('GET', { id: theirs });
    expect((withCost.json as { read: { pageCost: number } }).read.pageCost).toBe(289);
    expect((await call('GET', { id: mine })).res.status).toBe(404);
    expect((await call('GET', { id: 'not-a-uuid' })).res.status).toBe(404);

    state.store = new Map(viewer);
    expect((await call('GET', { id: mine })).res.status).toBe(403);
  });

  it('DELETE: only the creator removes the read (the card closed)', async () => {
    const mine = await readOf(editorId);
    state.store = new Map(costs);
    expect((await call('DELETE', { id: mine })).res.status).toBe(404);
    state.store = new Map(editor);
    expect((await call('DELETE', { id: mine })).res.status).toBe(204);
    expect((await call('DELETE', { id: mine })).res.status).toBe(404);
  });
});
