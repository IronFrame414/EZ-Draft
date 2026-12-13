// EZD-801 (S10 Tab: Library; S10 Permissions "View: View projects"; vault/build/assumptions/EZD-801.md Settled "Detail
// number", "How the editor is reached"; AC-EZD-801-1): the detail editor's lists over HTTP. next/headers is mocked and
// members sign in as in ../sheet-sets/route.test.ts. Expected values: the fixture's own rows; "never reused after a
// delete" (Settled "Detail number") gives nextNumber 6 when a deleted detail held 5; Q-0773 the library starts empty.
import { CURRENT_SCHEMA_VERSION, newDetailData } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setPermissions } from '../../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  signIn,
  type Session,
} from '../../../../../../test-harness/rls/fixtures';
import {
  createSessionClient,
  type SessionCookieJar,
} from '../../../../../server/auth/supabase-server';
import type { DetailsAnswer } from './route';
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

async function get(id: string) {
  const { GET } = await import('./route');
  const res = await GET(new Request(`http://localhost/api/projects/${id}/details`), {
    params: Promise.resolve({ id }),
  });
  return { res, json: (await json(res)) as DetailsAnswer & { error?: { code: string } } };
}

async function addDetail(
  project: string,
  tenant: string,
  number: number,
  title: string,
  deleted = false,
): Promise<string> {
  const id = randomUUID();
  const data = newDetailData({
    number,
    title,
    scale: 'nts',
    start: 'blank',
    layerId: randomUUID(),
    layerName: 'Layer 1',
  });
  const { error } = await adminDb().from('model_object').insert({
    object_id: id,
    project_id: project,
    tenant_id: tenant,
    type: 'detail',
    schema_version: CURRENT_SCHEMA_VERSION,
    data,
    deleted,
    updated_seq: 1,
  });
  if (error) throw new Error(`detail insert failed: ${error.message}`);
  return id;
}

describe('EZD-801 /api/projects/[id]/details', () => {
  let project = '';
  let emptyProject = '';
  let otherProject = '';
  let tenant = '';
  let tenantB = '';
  let viewerCookies: Map<string, string>;
  let noViewCookies: Map<string, string>;
  let otherCompanyCookies: Map<string, string>;
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    tenant = await createTenant();
    tenantB = await createTenant();
    const maker = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, maker.membershipId, ['view_projects', 'create_projects']);
    const makerB = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, makerB.membershipId, ['view_projects', 'create_projects']);
    const makerSession = await signIn(maker.email);
    project = await created(makerSession, 'Details route');
    emptyProject = await created(makerSession, 'Details route empty');
    otherProject = await created(await signIn(makerB.email), 'Details route B');
    ids.d1 = await addDetail(project, tenant, 1, 'Shower niche');
    ids.d3 = await addDetail(project, tenant, 3, 'Floating shelf at range wall');
    ids.d5 = await addDetail(project, tenant, 5, 'Deleted detail', true);
    ids.d2 = await addDetail(project, tenant, 2, 'Hood framing');
    await addDetail(otherProject, tenantB, 9, 'Other company detail');
    const lib = await adminDb()
      .from('detail')
      .insert([
        { tenant_id: tenant, title: 'Shelf bracket', scale: '3', data: {} },
        { tenant_id: tenantB, title: 'Other company library detail', scale: 'nts', data: {} },
      ]);
    if (lib.error) throw new Error(lib.error.message);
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

  it('200 with the live details newest first, the next number past a deleted one, and the own library', async () => {
    state.store = viewerCookies;
    const a = await get(project);
    expect(a.res.status).toBe(200);
    expect(a.json.details.map((d) => [d.id, d.number, d.title, d.scale, d.start])).toEqual([
      [ids.d3, 3, 'Floating shelf at range wall', 'nts', 'blank'],
      [ids.d2, 2, 'Hood framing', 'nts', 'blank'],
      [ids.d1, 1, 'Shower niche', 'nts', 'blank'],
    ]);
    expect(a.json.nextNumber).toBe(6);
    expect(a.json.library.map((l) => [l.title, l.scale])).toEqual([['Shelf bracket', '3']]);
  });

  it('a project with no details starts at 1', async () => {
    state.store = viewerCookies;
    const a = await get(emptyProject);
    expect(a.res.status).toBe(200);
    expect(a.json.details).toEqual([]);
    expect(a.json.nextNumber).toBe(1);
  });

  it('401 with no session, 403 without View projects, 404 for another company or a malformed id', async () => {
    expect((await get(project)).res.status).toBe(401);
    state.store = noViewCookies;
    expect((await get(project)).res.status).toBe(403);
    state.store = otherCompanyCookies;
    const other = await get(project);
    expect(other.res.status).toBe(404);
    expect(other.json.error?.code).toBe('project_not_found');
    const own = await get(otherProject);
    expect(own.res.status).toBe(200);
    expect(own.json.details.map((d) => d.title)).toEqual(['Other company detail']);
    expect(own.json.library.map((l) => l.title)).toEqual(['Other company library detail']);
    state.store = viewerCookies;
    expect((await get('not-a-uuid')).res.status).toBe(404);
    expect((await get(otherProject)).res.status).toBe(404);
  });

  // EZD-804 (Settled "Custom hatches": read from library_item kind `hatch`): the company's own hatches by name; another
  // company's and other kinds are not listed.
  it("lists the company's custom hatches by name, its own only", async () => {
    const ins = await adminDb()
      .from('library_item')
      .insert([
        { tenant_id: tenant, kind: 'hatch', name: 'Stone veneer', data: {} },
        { tenant_id: tenant, kind: 'hatch', name: 'Cork', data: {} },
        { tenant_id: tenant, kind: 'note', name: 'Not a hatch', data: {} },
        { tenant_id: tenantB, kind: 'hatch', name: 'Other company hatch', data: {} },
      ]);
    if (ins.error) throw new Error(ins.error.message);
    state.store = viewerCookies;
    const a = await get(project);
    expect(a.res.status).toBe(200);
    expect(a.json.hatches.map((h) => h.name)).toEqual(['Cork', 'Stone veneer']);
    state.store = otherCompanyCookies;
    expect((await get(otherProject)).json.hatches.map((h) => h.name)).toEqual([
      'Other company hatch',
    ]);
  });
});
