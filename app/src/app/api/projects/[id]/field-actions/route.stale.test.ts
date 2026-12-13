// EZD-1412 (AC-EZD-1412-1 "An action queued on Rev 1 after Rev 2 issues is flagged on reconnect"; S17 Events
// offline_change.conflicted (new); S17 States "Revision conflict on reconnect ... 'Resend against Rev N' or 'Discard'
// per item"; vault/build/assumptions/EZD-1412.md Settled "Test numbers"; CLAUDE.md rule 4). Set up as ./route.test.ts.
// Sent versions Rev 1 and Rev 2; a task check queued on Rev 1 and sent after Rev 2 is answered 200 { status:
// 'conflicted', made Rev 1, current Rev 2, currentVersionId } and writes offline_change.conflicted to the event log
// once (a resend writes nothing more) and no offline_change.synced. POST { id, kind, discard: true } discards it (200);
// another company's member gets 404 and the action stays flagged.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedFieldPack } from '../../../../../../e2e/fixtures/field-pack';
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

async function call(id: string, body: unknown, membership: string | null, path = '') {
  const route = path === '/photo' ? await import('./photo/route') : await import('./route');
  const req = new Request(`http://localhost/api/projects/${id}/field-actions${path}`, {
    method: 'POST',
    headers: membership === null ? {} : { 'x-ezdraft-membership': membership },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const res = await route.POST(req, { params: Promise.resolve({ id }) });
  return { res, body: (await res.json()) as Record<string, unknown> };
}

const DEVICE = '22222222-2222-4222-8222-222222222222';
const action = (over: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  deviceId: DEVICE,
  kind: 'task_check',
  ops: { taskId: 'T1', done: true },
  baseVersionId: null,
  queuedAt: Date.UTC(2026, 10, 21, 14, 30, 0),
  photo: null,
  ...over,
});

describe('EZD-1412 stale field actions through the route', () => {
  let tenantA = '';
  let project = '';
  let rev1 = '';
  let rev2 = '';
  let task = '';
  let crew: { cookies: Map<string, string>; membershipId: string };
  let crewB: { cookies: Map<string, string>; membershipId: string };

  const member = async (tenant: string, permissions: string[], listed: string[]) => {
    const m = await createMember({ tenantId: tenant, scope: 'listed', listed });
    await setPermissions(tenant, m.membershipId, permissions as never);
    return { cookies: await cookiesFor(m.email), membershipId: m.membershipId };
  };
  const rev = (versionId: string, no: number) =>
    harnessSql()`
      insert into public.permit_revision (tenant_id, project_id, rev_no, model_version_id)
      values (${tenantA}::uuid, ${project}::uuid, ${no}, ${versionId}::uuid)`;

  beforeAll(async () => {
    tenantA = await createTenant();
    const tenantB = await createTenant();
    [project] = (await createProjects(tenantA, 1)) as [string];
    const [projectB] = (await createProjects(tenantB, 1)) as [string];
    const one = await seedFieldPack(harnessSql(), { tenantId: tenantA, projectId: project, taskCount: 1 });
    rev1 = one.versionId;
    task = one.taskIds[0]!;
    await rev(rev1, 1);
    rev2 = (await seedFieldPack(harnessSql(), { tenantId: tenantA, projectId: project, versionNo: 2 })).versionId;
    await rev(rev2, 2);
    crew = await member(tenantA, ['view_projects', 'check_off_tasks'], [project]);
    crewB = await member(tenantB, ['view_projects', 'check_off_tasks'], [projectB]);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  const events = async (name: string) =>
    harnessSql()<{ details: Record<string, unknown> }[]>`
      select details from public.event_log where tenant_id = ${tenantA}::uuid and action = ${name}`;

  it('AC-EZD-1412-1 a check queued on Rev 1 is answered conflicted after Rev 2 and logged once', async () => {
    state.store = new Map(crew.cookies);
    const a = action({ ops: { taskId: task, done: true }, baseVersionId: rev1 });
    const first = await call(project, a, crew.membershipId);
    expect(first.res.status).toBe(200);
    expect(first.body).toMatchObject({
      status: 'conflicted',
      made: { kind: 'rev', no: 1 },
      current: { kind: 'rev', no: 2 },
      currentVersionId: rev2,
    });
    const again = await call(project, a, crew.membershipId);
    expect(again.body).toMatchObject({ status: 'conflicted', current: { kind: 'rev', no: 2 } });
    expect((await events('offline_change.conflicted')).map((r) => r.details)).toEqual([
      expect.objectContaining({ id: a.id, kind: 'task_check', currentVersionId: rev2 }),
    ]);
    expect(await events('offline_change.synced')).toEqual([]);

    // Another company cannot discard it.
    state.store = new Map(crewB.cookies);
    const stolen = await call(project, { id: a.id, kind: 'task_check', discard: true }, crewB.membershipId);
    expect(stolen.res.status).toBe(404);

    state.store = new Map(crew.cookies);
    const discarded = await call(project, { id: a.id, kind: 'task_check', discard: true }, crew.membershipId);
    expect(discarded.res.status).toBe(200);
    expect(discarded.body).toEqual({ status: 'discarded' });
    const [row] = await harnessSql()<{ status: string }[]>`
      select status from public.offline_change where id = ${a.id}::uuid`;
    expect(row!.status).toBe('discarded');
  });

  it('a discard body with anything more is refused', async () => {
    state.store = new Map(crew.cookies);
    const r = await call(project, { id: crypto.randomUUID(), kind: 'task_check', discard: true, more: 1 }, crew.membershipId);
    expect(r.res.status).toBe(400);
  });
});
