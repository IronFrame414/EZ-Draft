// EZD-1421 (S22 Field tasks Controls "Issue field pack"; Permissions "Issue field pack: Edit field tasks", no edit
// lock; Rules "Needs at least one published task or a sent version"; AC-EZD-1421-1, -2; CLAUDE.md rule 4). next/headers
// is mocked and members sign in as in ../../field-tasks/route.test.ts; the job runner is not started (kick mocked; no
// email is sent). Expected values: the route order (401, 403, 404 for a malformed id or a project out of scope), 409
// nothing_to_issue with no published task and no sent version, 200 with the issue and the number of assigned crew
// notified (one Listed member lists the project; the issuer, an All projects member and a member listing another
// project are not counted).
// EZD-1411 (Q-0209; assumptions EZD-1411 Settled "Responsibility box": ticked once per issue on Issue field pack, logged
// as EZD-736 logs it): the body is { acknowledged: true }; without it 400 acknowledgement_required and nothing is
// issued; with it the answer names the issue's PDF job and field_pack.responsibility_acknowledged is in the event log.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedFieldPack } from '../../../../../../../e2e/fixtures/field-pack';
import { holdJobQueueShared } from '../../../../../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../../../../../test-harness/rls/fixtures';
import {
  createSessionClient,
  type SessionCookieJar,
} from '../../../../../../server/auth/supabase-server';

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

vi.mock('../../../../../../server/jobs/kick', () => ({
  kickJobRunner: () => {},
  runJobsNow: () => {},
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

async function issue(id: string, body: unknown = { acknowledged: true }) {
  const route = await import('./route');
  const res = await route.POST(
    new Request(`http://localhost/api/projects/${id}/field-pack/issue`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body === null ? null : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
  return { res, body: (await res.json()) as Record<string, unknown> };
}

describe('EZD-1421 POST /api/projects/[id]/field-pack/issue', () => {
  let project = '';
  let empty = '';
  let other = '';
  let projectB = '';
  let office = new Map<string, string>();
  let viewer = new Map<string, string>();
  let officeB = new Map<string, string>();
  let crewId = '';
  let release: () => Promise<void> = async () => {};

  beforeAll(async () => {
    release = await holdJobQueueShared();
    const tenantA = await createTenant();
    const tenantB = await createTenant();
    [project, empty, other] = await createProjects(tenantA, 3);
    [projectB] = await createProjects(tenantB, 1);
    const o = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, o.membershipId, ['view_projects', 'edit_field_tasks']);
    office = await cookiesFor(o.email);
    const v = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, v.membershipId, ['view_projects', 'check_off_tasks']);
    viewer = await cookiesFor(v.email);
    const crew = await createMember({ tenantId: tenantA, scope: 'listed', listed: [project!] });
    crewId = crew.appUserId;
    await createMember({ tenantId: tenantA, scope: 'listed', listed: [other!] });
    const b = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, b.membershipId, ['view_projects', 'edit_field_tasks']);
    officeB = await cookiesFor(b.email);
    await seedFieldPack(harnessSql(), {
      tenantId: tenantA,
      projectId: project!,
      rooms: ['Kitchen'],
      tasks: [{ text: 'Remove upper cabinets', phase: 'Demo', phasePosition: 0, position: 0 }],
    });
    const { error } = await adminDb().from('field_task').insert({
      tenant_id: tenantA,
      project_id: empty!,
      room: 'Kitchen',
      phase: 'Demo',
      phase_position: 0,
      position: 0,
      text_en: 'A draft only',
      status: 'draft',
    });
    expect(error).toBeNull();
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
    await release();
  });

  it('401 signed out, 403 without Edit field tasks, 404 for a bad id or another company', async () => {
    expect((await issue(project)).res.status).toBe(401);
    state.store = new Map(viewer);
    expect((await issue(project)).res.status).toBe(403);
    state.store = new Map(office);
    expect((await issue('not-a-uuid')).res.status).toBe(404);
    const cross = await issue(projectB);
    expect(cross.res.status).toBe(404);
    expect(cross.body).toEqual({
      error: { code: 'project_not_found', message_key: 'error.project_not_found' },
    });
    state.store = new Map(officeB);
    expect((await issue(project)).res.status).toBe(404);
  });

  it('409 nothing_to_issue with no published task and no sent version', async () => {
    state.store = new Map(office);
    const r = await issue(empty);
    expect(r.res.status).toBe(409);
    expect(r.body).toEqual({
      error: { code: 'nothing_to_issue', message_key: 'office.field_tasks.issue_needs' },
    });
  });

  it('EZD-1411 400 acknowledgement_required without the tick, and nothing is issued', async () => {
    state.store = new Map(office);
    const count = async () =>
      (
        await harnessSql()<{ n: number }[]>`
          select count(*)::int as n from public.field_pack_issue where project_id = ${project}::uuid`
      )[0]!.n;
    const before = await count();
    // null: no body at all.
    for (const body of [null, {}, { acknowledged: false }, { acknowledged: 'yes' }]) {
      const r = await issue(project, body);
      expect(r.res.status).toBe(400);
      expect(r.body).toEqual({
        error: { code: 'acknowledgement_required', message_key: 'error.invalid_input' },
      });
    }
    expect(await count()).toBe(before);
  });

  it('200 issues the pack and notifies the assigned crew only (AC-EZD-1421-1, -2)', async () => {
    state.store = new Map(office);
    const r = await issue(project);
    expect(r.res.status).toBe(200);
    expect(r.res.headers.get('Cache-Control')).toBe('no-store');
    expect(r.body.notified).toBe(1);
    expect(typeof r.body.issueId).toBe('string');
    const rows = await harnessSql()<{ user_id: string }[]>`
      select user_id from public.notification
      where project_id = ${project}::uuid and kind = 'field_pack_issued'`;
    expect(rows.map((x) => x.user_id)).toEqual([crewId]);
    // EZD-1411: the issue's PDF job, and the tick in the event log.
    const [row] = await harnessSql()<{ pdf_job_id: string | null }[]>`
      select pdf_job_id from public.field_pack_issue where id = ${r.body.issueId as string}::uuid`;
    expect(row!.pdf_job_id).not.toBeNull();
    expect(r.body.pdfJobId).toBe(row!.pdf_job_id);
    expect(r.body).not.toHaveProperty('tenantId');
    const logged = await harnessSql()<{ details: Record<string, unknown> }[]>`
      select details from public.event_log
      where action = 'field_pack.responsibility_acknowledged' and object_id = ${project}::uuid`;
    expect(logged.map((x) => x.details)).toEqual([
      expect.objectContaining({
        action: 'issue',
        output: 'field_pack',
        fieldPackIssueId: r.body.issueId,
        jobId: row!.pdf_job_id,
      }),
    ]);
  });
});
