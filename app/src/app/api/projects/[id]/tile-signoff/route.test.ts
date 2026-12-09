// EZD-734 (AC-EZD-734-1; vault/build/assumptions/EZD-734.md Settled "Where who signed and when shows": the tile layout
// panel shows the sign-off too): GET /api/projects/[id]/tile-signoff over HTTP. next/headers is mocked and members sign
// in as in ../sheet-sets/route.test.ts. Expected: the route header (View projects; 404 out of scope or another
// company), null before any sign-off, and the client's printed name, time and time zone after an approval of a send
// sharing A7.0 (the Settled "What counts as the client's sign-off" row). The status rules are proved in
// server/sheets/tile-signoff.db.test.ts.
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../../../../test-harness/rls/fixtures';
import {
  createSessionClient,
  type SessionCookieJar,
} from '../../../../../server/auth/supabase-server';
import { newClientToken } from '../../../../../server/sends/token';
import type { TileSignoffAnswer } from './route';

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

async function created(s: Session, name: string): Promise<string> {
  const r = await s.serverDb.rpc('create_project', {
    p_name: name,
    p_address: '1 Test St',
    p_type: 'kitchen',
    p_customer_id: null as never,
    p_scope_of_work: null as never,
  });
  if (r.error) throw new Error(`create_project failed: ${r.error.message}`);
  return (r.data as { project_id: string }[])[0].project_id;
}

async function get(id: string) {
  const { GET } = await import('./route');
  const res = await GET(new Request(`http://localhost/api/projects/${id}/tile-signoff`), {
    params: Promise.resolve({ id }),
  });
  return { res, json: (await json(res)) as TileSignoffAnswer & { error?: { code: string } } };
}

describe('EZD-734 /api/projects/[id]/tile-signoff', () => {
  let tenant = '';
  let project = '';
  let otherProject = '';
  let viewerCookies: Map<string, string>;
  let noViewCookies: Map<string, string>;
  let otherCompanyCookies: Map<string, string>;

  // EZD-1212: a selection_set row queues a Selections PDF export job (the selection_set trigger), so the file holds
  // the shared job-queue lock until cleanup has removed its rows (EZD-009 Step 8).
  let releaseQueue: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    releaseQueue = await holdJobQueueShared();
    tenant = await createTenant();
    const tenantB = await createTenant();
    const maker = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, maker.membershipId, ['view_projects', 'create_projects']);
    const makerB = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, makerB.membershipId, ['view_projects', 'create_projects']);
    project = await created(await signIn(maker.email), 'Tile sign-off route');
    otherProject = await created(await signIn(makerB.email), 'Tile sign-off route B');
    const viewer = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, viewer.membershipId, ['view_projects']);
    const noView = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, noView.membershipId, []);
    const ownerB = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, ownerB.membershipId, ['view_projects']);
    viewerCookies = await cookiesFor(viewer.email);
    noViewCookies = await cookiesFor(noView.email);
    otherCompanyCookies = await cookiesFor(ownerB.email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
  });

  afterAll(async () => {
    try {
      await cleanup();
      await closeHarness();
    } finally {
      await releaseQueue?.();
    }
  });

  it('401 with no session, 403 without View projects, 404 for another company or a malformed id', async () => {
    expect((await get(project)).res.status).toBe(401);
    state.store = noViewCookies;
    expect((await get(project)).res.status).toBe(403);
    state.store = otherCompanyCookies;
    const other = await get(project);
    expect(other.res.status).toBe(404);
    expect(other.json.error?.code).toBe('project_not_found');
    expect((await get(otherProject)).res.status).toBe(200);
    state.store = viewerCookies;
    expect((await get('not-a-uuid')).res.status).toBe(404);
    expect((await get(otherProject)).res.status).toBe(404);
  });

  it('AC-EZD-734-1 null before any sign-off, then who signed and when', async () => {
    state.store = viewerCookies;
    const before = await get(project);
    expect(before.res.status).toBe(200);
    expect(before.json).toEqual({ tileSignoff: null });

    const sql = harnessSql();
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
      values (${project}::uuid, ${tenant}::uuid, '{"objects": []}'::jsonb, 1, true, 1, now()) returning id`;
    const [send] = await sql<{ id: string }[]>`
      insert into public.sent_package
        (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, shared, sheet_set_kind)
      values (${tenant}::uuid, ${project}::uuid, ${v.id}::uuid, 'client', '["jo@example.com"]'::jsonb,
        ${newClientToken().hash}, now() + interval '30 days', '{"sheets": ["A0.0", "A7.0"]}'::jsonb, 'permit')
      returning id`;
    const set = randomUUID();
    await sql`
      insert into public.selection_set (id, tenant_id, project_id, sent_package_id, model_version_id, items,
        printed_name, verified_email, signature_path, ip, approved_tz, approved_at)
      values (${set}::uuid, ${tenant}::uuid, ${project}::uuid, ${send.id}::uuid, ${v.id}::uuid, '[]'::jsonb,
        'Jo Hendricks', 'jo@example.com', ${`${tenant}/${project}/approvals/${set}.png`}, '203.0.113.7',
        'America/Chicago', '2026-12-09T15:00:00Z')`;

    const after = await get(project);
    expect(after.res.status).toBe(200);
    expect(after.json.tileSignoff).toMatchObject({
      printedName: 'Jo Hendricks',
      timeZone: 'America/Chicago',
      changed: false,
    });
    expect(Date.parse(after.json.tileSignoff!.approvedAt)).toBe(Date.parse('2026-12-09T15:00:00Z'));
    const text = JSON.stringify(after.json);
    for (const secret of ['jo@example.com', '203.0.113.7', 'approvals/']) expect(text).not.toContain(secret);
  });
});
