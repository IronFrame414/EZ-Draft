// EZD-1613 (S19 Permissions "View: View projects"; vault/build/assumptions/EZD-1613.md Settled "Source picker": "A
// snapshot reads its takeoff row through a scope-checked route"): GET /api/projects/[id]/takeoff. Same sign-in and
// mocks as app/src/app/api/projects/[id]/price-snapshots/route.test.ts. Expected values: the stored lines as written
// here; the newest row by computed_at; another company's version and a project out of scope answer 404.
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
import {
  createSessionClient,
  type SessionCookieJar,
} from '../../../../../server/auth/supabase-server';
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

type Answer = { status: number; json: Record<string, unknown> };
const codeOf = (a: Answer) => (a.json as { error?: { code?: string } }).error?.code;

async function read(projectId: string, version?: string): Promise<Answer> {
  const { GET } = await import('./route');
  const q = version === undefined ? '' : `?version=${version}`;
  const res = await GET(new Request(`http://localhost/api/projects/${projectId}/takeoff${q}`), {
    params: Promise.resolve({ id: projectId }),
  });
  return { status: res.status, json: (await res.json()) as Record<string, unknown> };
}

const OLD_LINES = [{ trade: 'tile', item: 'floor_tile', qty: 100, sourceIds: ['a'] }];
const NEW_LINES = [{ trade: 'tile', item: 'floor_tile', qty: 118.6, sourceIds: ['a'] }];

describe('EZD-1613 GET /api/projects/[id]/takeoff', () => {
  let p1 = '';
  let p2 = '';
  let pOther = '';
  let oldVersion = '';
  let newVersion = '';
  let otherVersion = '';
  const jars = new Map<string, Map<string, string>>();
  const as = (who: string) => {
    state.store = new Map(jars.get(who));
  };

  const addTakeoff = async (tenant: string, project: string, lines: unknown, at: string) => {
    const [v] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${project}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 8)
      returning id`;
    await harnessSql()`
      insert into public.takeoff (tenant_id, project_id, model_version_id, lines, schema_version, computed_at)
      values (${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, ${harnessSql().json(lines as never)}, 8, ${at}::timestamptz)`;
    return v!.id;
  };

  beforeAll(async () => {
    const tenant = await createTenant();
    const other = await createTenant();
    [p1, p2] = await createProjects(tenant, 2);
    [pOther] = await createProjects(other, 1);
    oldVersion = await addTakeoff(tenant, p1!, OLD_LINES, '2026-09-26T10:00:00Z');
    newVersion = await addTakeoff(tenant, p1!, NEW_LINES, '2026-09-29T10:00:00Z');
    otherVersion = await addTakeoff(other, pOther!, OLD_LINES, '2026-09-30T10:00:00Z');
    const make = async (
      who: string,
      t: string,
      perms: Parameters<typeof setPermissions>[2],
      listed?: string[],
    ) => {
      const m = await createMember({
        tenantId: t,
        scope: listed ? 'listed' : 'all',
        listed: listed ?? [],
      });
      await setPermissions(t, m.membershipId, perms);
      jars.set(who, await cookiesFor(m.email));
    };
    await make('viewer', tenant, ['view_projects']);
    await make('none', tenant, []);
    await make('listed', tenant, ['view_projects'], [p2!]);
    await make('stranger', other, ['view_projects']);
  }, 120000);

  afterEach(() => {
    state.store = new Map();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('401 signed out, 403 without View projects, 404 for a malformed id', async () => {
    expect((await read(p1)).status).toBe(401);
    as('none');
    expect((await read(p1)).status).toBe(403);
    as('viewer');
    expect(codeOf(await read('nope'))).toBe('project_not_found');
    expect(codeOf(await read(p1, 'nope'))).toBe('version_not_found');
  });

  it('without a version: the newest stored takeoff; a project with none: null', async () => {
    as('viewer');
    const newest = await read(p1);
    expect(newest.status).toBe(200);
    expect(newest.json.takeoff).toMatchObject({ versionId: newVersion, lines: NEW_LINES });
    const none = await read(p2);
    expect(none).toEqual({ status: 200, json: { takeoff: null } });
  });

  it('with a version: that version’s lines', async () => {
    as('viewer');
    const old = await read(p1, oldVersion);
    expect(old.status).toBe(200);
    expect(old.json.takeoff).toMatchObject({ versionId: oldVersion, lines: OLD_LINES });
  });

  it("another company's project or version, and a project out of scope, answer 404", async () => {
    as('viewer');
    expect(codeOf(await read(pOther))).toBe('project_not_found');
    expect(codeOf(await read(p1, otherVersion))).toBe('version_not_found');
    as('stranger');
    expect(codeOf(await read(p1))).toBe('project_not_found');
    expect(codeOf(await read(p1, newVersion))).not.toBeUndefined();
    as('listed');
    expect((await read(p1)).status).toBe(404);
    expect((await read(p1, newVersion)).status).toBe(404);
  });
});
