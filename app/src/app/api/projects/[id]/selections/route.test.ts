// EZD-1208 (vault/build/assumptions/EZD-1208.md Settled "selection table": members read the client's choices through
// a server route with View projects and project scope; "A new send must not wipe earlier client choices": for each
// offer, the newest row across the project's client sends). Same sign-in and mocks as
// app/src/app/api/projects/[id]/edge-offer/route.test.ts. Expected values: 401 not_signed_in; 403 without View
// projects; a malformed id, a project out of scope or another company's project 404; no-store on every answer; no
// price field.
import { randomUUID } from 'node:crypto';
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
import { holdJobQueueShared } from '../../../../../../test-harness/jobs/queue-lock';
import {
  createSessionClient,
  type SessionCookieJar,
} from '../../../../../server/auth/supabase-server';
import { newClientToken } from '../../../../../server/sends/token';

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

async function get(id: string): Promise<{ res: Response; json: unknown }> {
  const route = await import('./route');
  const res = await route.GET(new Request(`http://localhost/api/projects/${id}/selections`), {
    params: Promise.resolve({ id }),
  });
  return { res, json: await res.json() };
}

const codeOf = (json: unknown) => (json as { error?: { code?: string } }).error?.code;

describe('EZD-1208 project selections route', () => {
  let tenant = '';
  let project = '';
  let unlisted = '';
  let otherProject = '';
  const offer = randomUUID();
  let sendId = '';
  let member: Map<string, string>;
  let listedElsewhere: Map<string, string>;
  let noView: Map<string, string>;
  let otherCompany: Map<string, string>;

  // EZD-1611c: a send queues a takeoff_snapshot job (the model_version trigger), so the file holds the shared
  // job-queue lock until its rows are cleaned up (EZD-009 Step 8).
  let releaseQueue: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    releaseQueue = await holdJobQueueShared();
    tenant = await createTenant();
    const otherTenant = await createTenant();
    [project, unlisted] = await createProjects(tenant, 2);
    [otherProject] = await createProjects(otherTenant, 1);
    const sql = harnessSql();
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
      values (${project}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, 1, now()) returning id`;
    const [row] = await sql<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at)
      values (${tenant}::uuid, ${project}::uuid, ${v.id}::uuid, 'client', '["c@example.test"]'::jsonb,
        ${newClientToken().hash}, now() + interval '30 days') returning id`;
    sendId = row.id;
    await sql`insert into public.selection (tenant_id, project_id, sent_package_id, offer_id, choice)
      values (${tenant}::uuid, ${project}::uuid, ${sendId}::uuid, ${offer}::uuid, 'half_bullnose')`;
    const a = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, a.membershipId, ['view_projects']);
    const b = await createMember({ tenantId: tenant, scope: 'listed', listed: [unlisted] });
    await setPermissions(tenant, b.membershipId, ['view_projects']);
    const c = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, c.membershipId, []);
    const d = await createMember({ tenantId: otherTenant, scope: 'all' });
    await setPermissions(otherTenant, d.membershipId, ['view_projects']);
    member = await cookiesFor(a.email);
    listedElsewhere = await cookiesFor(b.email);
    noView = await cookiesFor(c.email);
    otherCompany = await cookiesFor(d.email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    try {
      await cleanup();
      await closeHarness();
    } finally {
      await releaseQueue?.();
    }
  });

  it("a member with View projects reads the project's choices, with no price field", async () => {
    state.store = new Map(member);
    const { res, json } = await get(project);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const selections = (json as { selections: Record<string, unknown>[] }).selections;
    expect(selections).toEqual([
      { offerId: offer, choice: 'half_bullnose', chosenAt: expect.any(String), sentPackageId: sendId },
    ]);
    expect(JSON.stringify(json)).not.toMatch(/price|cost|sell|markup/i);
  });

  // EZD-1211 (assumptions EZD-1211 Settled "Pointer owed by EZD-1211: the S08 Selections list").
  it('EZD-1211 also answers whether the project has a client send, and the sends\' offers with the choice or open', async () => {
    const sql = harnessSql();
    const second = randomUUID();
    await sql`update public.sent_package set shared = ${sql.json({
      offers: [
        {
          offerId: offer,
          kind: 'edge_profile',
          label: 'Countertop edge',
          choices: [
            { key: 'eased', label: 'Eased', priceDeltaTotal: 0 },
            { key: 'half_bullnose', label: 'Half bullnose', priceDeltaTotal: 240 },
          ],
        },
        { offerId: second, kind: 'finish', label: 'Hardware', choices: [{ key: 'pull', label: '5" pull' }, { key: 'knob', label: 'Knob' }] },
      ],
    } as never)} where id = ${sendId}::uuid`;
    state.store = new Map(member);
    const { res, json } = await get(project);
    expect(res.status).toBe(200);
    const body = json as { sent: boolean; offers: Record<string, unknown>[] };
    expect(body.sent).toBe(true);
    expect(body.offers).toEqual([
      { offerId: offer, kind: 'edge_profile', label: 'Countertop edge', choice: 'Half bullnose', chosenAt: expect.any(String) },
      { offerId: second, kind: 'finish', label: 'Hardware', choice: null, chosenAt: null },
    ]);
    expect(JSON.stringify(json)).not.toMatch(/price|cost|sell|markup/i);

    // A project with no client send: the Render tab keeps the model's rows.
    state.store = new Map(otherCompany);
    const own = await get(otherProject);
    expect(own.json).toEqual({ selections: [], sent: false, offers: [] });
  });

  it('refuses no session, no View projects, a bad id, a project out of scope and another company', async () => {
    state.store = new Map();
    expect((await get(project)).res.status).toBe(401);

    state.store = new Map(noView);
    expect((await get(project)).res.status).toBe(403);

    state.store = new Map(member);
    const bad = await get('not-a-uuid');
    expect(bad.res.status).toBe(404);
    expect(codeOf(bad.json)).toBe('project_not_found');

    state.store = new Map(listedElsewhere);
    expect((await get(project)).res.status).toBe(404);

    state.store = new Map(otherCompany);
    expect((await get(project)).res.status).toBe(404);
    state.store = new Map(otherCompany);
    const own = await get(otherProject);
    expect(own.res.status).toBe(200);
    expect((own.json as { selections: unknown[] }).selections).toEqual([]);
  });
});
