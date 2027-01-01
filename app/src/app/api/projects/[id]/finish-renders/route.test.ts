// EZD-1119 (AC-EZD-1119-1 "A client-ready render appears on R1.0", AC-EZD-1119-2 "an unapproved one does not";
// vault/build/assumptions/EZD-1119.md Settled "Which renders print", "Numbers for tests"): the Sheets screen's R1.0 read
// over HTTP. next/headers is mocked and members sign in as in ../sheet-sets/route.test.ts. Expected values: fixture
// renders written directly (one needs review, two client-ready with the same code: the newer prints); a slab
// selection of the project (EZD-3136: the schedule reads selections, printed values only, never the link); the route
// header (View projects; 404 out of scope; 400 for a bad items list).
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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
import type { FinishRendersAnswer } from './route';
import { holdJobQueueSharedForFile } from '../../../../../../test-harness/jobs/queue-lock';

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

async function get(id: string, query = '') {
  const { GET } = await import('./route');
  const res = await GET(new Request(`http://localhost/api/projects/${id}/finish-renders${query}`), {
    params: Promise.resolve({ id }),
  });
  return { res, json: (await json(res)) as FinishRendersAnswer & { error?: { code: string } } };
}

describe('EZD-1119 /api/projects/[id]/finish-renders', () => {
  let tenant = '';
  let project = '';
  let slab = '';
  const ids: Record<string, string> = {};
  let viewerCookies: Map<string, string>;
  let noViewCookies: Map<string, string>;
  let otherCompanyCookies: Map<string, string>;

  beforeAll(async () => {
    tenant = await createTenant();
    const tenantB = await createTenant();
    const maker = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, maker.membershipId, ['view_projects', 'create_projects']);
    project = await created(await signIn(maker.email), 'Finish renders route');
    const [sel] = await harnessSql()<{ id: string }[]>`
      insert into public.material_selection (tenant_id, project_id, kind, name, data)
      values (${tenant}::uuid, ${project}::uuid, 'stone_slab', 'Calacatta',
        ${harnessSql().json({ imagePath: null, width: 126, height: 63, vein: 'horizontal', link: 'https://stone.acme-supply.example/c' })})
      returning id`;
    slab = sel!.id;
    const [v] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${project}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    let no = 0;
    for (const [key, status] of [
      ['review', 'needs_review'],
      ['old', 'client_ready'],
      ['new', 'client_ready'],
    ] as const) {
      const id = randomUUID();
      const dir = `${tenant}/${project}/${id}`;
      no += 1;
      await harnessSql()`
        insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, status, code, name,
          output_path, preview_path, thumb_path, cost_usd)
        values (${id}::uuid, ${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'fast', ${no}, ${status}, 'K01',
          'Kitchen', ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`}, 0.02)`;
      ids[key] = id;
    }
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
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-1119-1, -2, AC-EZD-3136-2: 200 with the newest client-ready render of K01 only and the asked selection, no money, no link', async () => {
    state.store = viewerCookies;
    const a = await get(project, `?items=${slab}`);
    expect(a.res.status).toBe(200);
    expect(a.json.renders.map((r) => [r.id, r.code, r.name, r.option])).toEqual([[ids.new, 'K01', 'Kitchen', null]]);
    expect(a.json.renders[0]!.previewPath).toBe(`${tenant}/${project}/${ids.new}/1600.jpg`);
    expect(a.json.items).toEqual([
      { id: slab, kind: 'stone_slab', name: 'Calacatta', data: { width: 126, height: 63 } },
    ]);
    expect(JSON.stringify(a.json)).not.toMatch(/cost|price|acme-supply|link/i);
  });

  it('401 with no session, 403 without View projects, 404 for another company or a malformed id, 400 for bad items', async () => {
    expect((await get(project)).res.status).toBe(401);
    state.store = noViewCookies;
    expect((await get(project)).res.status).toBe(403);
    state.store = otherCompanyCookies;
    const other = await get(project);
    expect(other.res.status).toBe(404);
    expect(other.json.error?.code).toBe('project_not_found');
    state.store = viewerCookies;
    expect((await get('not-a-uuid')).res.status).toBe(404);
    expect((await get(project, '?items=not-an-id')).res.status).toBe(400);
  });
});
