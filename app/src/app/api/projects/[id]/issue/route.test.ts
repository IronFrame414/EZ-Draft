// EZD-717 (AC-EZD-717-1; S13 Controls "Issue Rev n": "Runs the code check, generates the PDF, freezes the version,
// numbers the revision ... Result shows the PDF link with Copy link. Disabled while a gate is open. Hidden without
// Issue permit sets (Rev 0) or Issue revisions (Rev 1+)"): the issue route over HTTP. next/headers is mocked and
// members sign in as in ../code-check/route.checklist.test.ts. The job runner's kick is stubbed (no job runs here;
// the export job itself is pdf-export.db.test.ts). The checklist is the real one unless a test makes it pass, so the
// route's own steps after the gate run against the local database. Expected values: the route header.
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
import { holdJobQueueShared } from '../../../../../../test-harness/jobs/queue-lock';
import { createSessionClient, type SessionCookieJar } from '../../../../../server/auth/supabase-server';
import { acceptCodeWarning } from '../../../../../server/code-check/check-run';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../../../../../server/db/database.types';

const state = vi.hoisted(() => ({
  store: new Map<string, string>(),
  pass: false,
  // EZD-724: the drawn-only dimension facts a test puts in the checklist (the model records no wall source yet).
  dimensions: null as { drawnOnly: string[]; acknowledged: string[] } | null,
}));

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

vi.mock('../../../../../server/jobs/kick', () => ({ kickJobRunner: vi.fn() }));

vi.mock('../../../../../server/sheets/issue-checklist', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../../../server/sheets/issue-checklist')>();
  return {
    loadIssueChecklist: async (...args: Parameters<typeof real.loadIssueChecklist>) => {
      const out = await real.loadIssueChecklist(...args);
      if (out === null || !state.pass) return out;
      const facts = state.dimensions === null ? out.facts : { ...out.facts, dimensions: state.dimensions };
      return { ...out, facts, checklist: { ...out.checklist, blocked: false, gates: [] } };
    },
  };
});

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

async function created(s: Session, name: string): Promise<string> {
  const r = await s.serverDb.rpc('create_project', {
    p_name: name,
    p_address: '336 Golfview Rd',
    p_type: 'kitchen',
    p_customer_id: null as never,
    p_scope_of_work: null as never,
  });
  if (r.error) throw new Error(`create_project failed: ${r.error.message}`);
  return (r.data as { project_id: string }[])[0].project_id;
}


// EZD-736: the body with acknowledged: true added, unless it is not an object or already says.
const ticked = (body: unknown): unknown =>
  typeof body === 'object' && body !== null && !Array.isArray(body) && !('acknowledged' in body)
    ? { acknowledged: true, ...body }
    : body;
async function post(id: string, body: unknown = {}) {
  const { POST } = await import('./route');
  const res = await POST(
    new Request(`http://localhost/api/projects/${id}/issue`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // EZD-736: every issue carries the responsibility tick; ticked() leaves a body that is not an object as it is.
      body: JSON.stringify(ticked(body)),
    }),
    { params: Promise.resolve({ id }) },
  );
  return { res, json: (await res.json()) as Record<string, unknown> & { error?: { code: string } } };
}

async function get(id: string, query = '') {
  const { GET } = await import('./route');
  const res = await GET(new Request(`http://localhost/api/projects/${id}/issue${query}`), {
    params: Promise.resolve({ id }),
  });
  const text = await res.text();
  return { res, json: (text === '' ? {} : JSON.parse(text)) as Record<string, unknown> & { error?: { code: string } } };
}

describe('EZD-717 /api/projects/[id]/issue', () => {
  let project = '';
  let blockedProject = '';
  let uncheckedProject = '';
  let dimsProject = '';
  let issuer: Map<string, string>;
  let rev0Only: Map<string, string>;
  let viewer: Map<string, string>;
  let otherCompany: Map<string, string>;

  // EZD-1611c: an issue queues a takeoff_snapshot job (the permit_revision trigger), so the file holds the shared
  // job-queue lock until its rows are cleaned up (EZD-009 Step 8).
  let releaseQueue: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    releaseQueue = await holdJobQueueShared();
    const tenant = await createTenant();
    const tenantB = await createTenant();
    const a = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, a.membershipId, [
      'view_projects',
      'create_projects',
      'edit_model',
      'run_code_check',
      'issue_permit_sets',
      'issue_revisions',
    ]);
    const s = await signIn(a.email);
    project = await created(s, 'Issue route');
    blockedProject = await created(s, 'Issue route blocked');
    uncheckedProject = await created(s, 'Issue route unchecked');
    dimsProject = await created(s, 'Issue route dimensions');
    const b = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, b.membershipId, ['view_projects', 'issue_permit_sets']);
    const v = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, v.membershipId, ['view_projects']);
    const o = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, o.membershipId, ['view_projects', 'issue_permit_sets', 'issue_revisions']);
    issuer = await cookiesFor(a.email);
    rev0Only = await cookiesFor(b.email);
    viewer = await cookiesFor(v.email);
    otherCompany = await cookiesFor(o.email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    state.pass = false;
    state.dimensions = null;
  });

  afterAll(async () => {
    try {
      await cleanup();
      await closeHarness();
    } finally {
      await releaseQueue?.();
    }
  });

  it('401 with no session, 403 without an issue key, 404 for a malformed id or another company', async () => {
    expect((await post(project)).res.status).toBe(401);
    state.store = viewer;
    expect((await post(project)).res.status).toBe(403);
    state.store = issuer;
    expect((await post('not-a-uuid')).res.status).toBe(404);
    expect((await post(project, { password: 'x' })).res.status).toBe(400);
    state.store = otherCompany;
    expect((await post(project)).res.status).toBe(404);
    expect((await get(project)).res.status).toBe(404);
  });

  it('a blocked checklist is 409 with its gates, runs the code check, and issues nothing', async () => {
    state.store = issuer;
    const r = await post(blockedProject);
    expect(r.res.status).toBe(409);
    expect(r.json.error?.code).toBe('issue_blocked');
    // The bare project has no title block fields (S13 Issue gates "title block complete").
    expect(r.json.gates).toContain('title_block');
    const runs = await harnessSql()<{ n: string }[]>`
      select count(*)::text as n from public.code_check_run where project_id = ${blockedProject}::uuid`;
    expect(runs[0]!.n).toBe('1');
    const revs = await harnessSql()<{ n: string }[]>`
      select count(*)::text as n from public.permit_revision where project_id = ${blockedProject}::uuid`;
    expect(revs[0]!.n).toBe('0');
  });

  // EZD-736 (Q-0209 "Before ... every permit issue the user ticks"; AC-EZD-736-1): a set that passes every gate is still
  // not issued without the tick: 400 acknowledgement_required, no revision, no event row. Any value but true is refused.
  it('AC-EZD-736-1 an issue without the responsibility tick is 400 acknowledgement_required and issues nothing', async () => {
    state.store = issuer;
    state.pass = true;
    const revs = async () =>
      (
        await harnessSql()<{ n: string }[]>`
          select count(*)::text as n from public.permit_revision where project_id = ${blockedProject}::uuid`
      )[0]!.n;
    const before = await revs();
    // `acknowledged: undefined` is sent as {} (ticked() leaves a body that names the field).
    const none = await post(blockedProject, { acknowledged: undefined });
    expect(none.res.status).toBe(400);
    expect(none.json.error?.code).toBe('acknowledgement_required');
    for (const body of [{ acknowledged: false }, { acknowledged: 'true' }]) {
      const r = await post(blockedProject, body);
      expect(r.res.status).toBe(400);
      expect(r.json.error?.code).toBe('invalid_input');
    }
    expect(await revs()).toBe(before);
    const logged = await harnessSql()<{ n: string }[]>`
      select count(*)::text as n from public.event_log
      where object_id = ${blockedProject}::uuid and action = 'plan_set.responsibility_acknowledged'`;
    expect(logged[0]!.n).toBe('0');
  });

  it('AC-EZD-717-1: Issue freezes Rev 0, queues its PDF from the frozen version, and the next issue is Rev 1', async () => {
    state.store = viewer;
    const before = await get(project);
    expect(before.res.status).toBe(200);
    expect(before.json).toEqual({ revisions: [], nextRev: 0, canIssue: false, draft: [], versions: [], removed: [] });
    state.store = rev0Only;
    expect((await get(project)).json).toMatchObject({ nextRev: 0, canIssue: true });

    state.pass = true;
    state.store = issuer;
    const r0 = await post(project);
    expect(r0.res.status).toBe(201);
    expect(r0.res.headers.get('Cache-Control')).toBe('no-store');
    expect(r0.json).toMatchObject({ revNo: 0 });
    const jobId = r0.json.jobId as string;
    const [job] = await harnessSql()<{ kind: string; payload: unknown }[]>`
      select kind, payload from public.job where id = ${jobId}::uuid`;
    expect(job).toEqual({
      kind: 'export',
      payload: { set: 'permit', revision: 0, modelVersionId: r0.json.modelVersionId },
    });
    const [rev] = await harnessSql()<{ export_job_id: string; model_version_id: string }[]>`
      select export_job_id, model_version_id from public.permit_revision where id = ${r0.json.permitRevisionId as string}::uuid`;
    expect(rev).toEqual({ export_job_id: jobId, model_version_id: r0.json.modelVersionId });

    // The PDF is not made yet (no runner here): its state is the job's, and the download waits for it.
    const pdf = await get(project, '?rev=0');
    expect(pdf.res.status).toBe(200);
    expect(pdf.json.pdf).toEqual({ revNo: 0, status: 'queued', progress: 0, file: null });
    expect((await get(project, '?rev=0&download=1')).res.status).toBe(409);
    expect((await get(project, '?rev=5')).res.status).toBe(404);
    expect((await get(project, '?rev=x')).res.status).toBe(400);

    // After Rev 0 the next issue is Rev 1, which needs Issue revisions.
    state.store = rev0Only;
    expect((await get(project)).json).toMatchObject({ nextRev: 1, canIssue: false });
    const refused = await post(project);
    expect(refused.res.status).toBe(403);
    state.store = issuer;
    const after = await get(project);
    expect(after.json).toMatchObject({ nextRev: 1, canIssue: true });
    expect((after.json.revisions as { revNo: number }[]).map((x) => x.revNo)).toEqual([0]);
    const r1 = await post(project);
    expect(r1.res.status).toBe(201);
    expect(r1.json.revNo).toBe(1);
    expect(r1.json.modelVersionId).not.toBe(r0.json.modelVersionId);
  });

  it('without Run code check, a project whose check never ran is 409 code_check and issues nothing', async () => {
    state.pass = true;
    state.store = rev0Only;
    const r = await post(uncheckedProject);
    expect(r.res.status).toBe(409);
    expect(r.json.gates).toEqual(['code_check']);
    const revs = await harnessSql()<{ n: string }[]>`
      select count(*)::text as n from public.permit_revision where project_id = ${uncheckedProject}::uuid`;
    expect(revs[0]!.n).toBe('0');
  });

  it('a malformed load calc is 400 and issues nothing', async () => {
    state.pass = true;
    state.store = issuer;
    const r = await post(project, { electrical: { case: 'proposed', method: 'standard', inputs: [], results: {} } });
    expect(r.res.status).toBe(400);
    const id = randomUUID();
    expect((await post(id)).res.status).toBe(404);
  });
  // EZD-724 (AC-EZD-724-2 "it is gone after issue"; S13 Decision 3; assumptions EZD-724 Settled "Issue adds the list at
  // issue"): the drawn-only dimensions still shown are acknowledged on the permit set by the issue, and Rev 0 holds it.
  it('AC-EZD-724-2: an issue acknowledges the shown drawn-only dimensions on the permit set', async () => {
    const shown = randomUUID();
    const dismissed = randomUUID();
    state.pass = true;
    state.store = issuer;
    state.dimensions = { drawnOnly: [dismissed, shown], acknowledged: [dismissed] };
    const r0 = await post(dimsProject);
    expect(r0.res.status).toBe(201);
    expect(r0.json.dimensionsAcknowledged).toEqual([shown]);
    const sets = await harnessSql()<{ object_id: string; data: { kind: string; acknowledgedDimensions?: string[] } }[]>`
      select object_id, data from public.model_object
      where project_id = ${dimsProject}::uuid and type = 'sheet_set' and not deleted`;
    expect(sets.map((x) => [x.data.kind, x.data.acknowledgedDimensions])).toEqual([['permit', [shown]]]);
    const [frozen] = await harnessSql()<{ model_json: { objects: { id: string; data: { acknowledgedDimensions?: string[] } }[] } }[]>`
      select model_json from public.model_version where id = ${r0.json.modelVersionId as string}::uuid`;
    expect(frozen!.model_json.objects.find((o) => o.id === sets[0]!.object_id)?.data.acknowledgedDimensions).toEqual([
      shown,
    ]);

    // Nothing left to acknowledge: the next issue writes no set.
    state.dimensions = { drawnOnly: [shown], acknowledged: [shown] };
    const r1 = await post(dimsProject);
    expect(r1.res.status).toBe(201);
    expect(r1.json.dimensionsAcknowledged).toEqual([]);
    const [seq] = await harnessSql()<{ updated_seq: number }[]>`
      select updated_seq from public.model_object where object_id = ${sets[0]!.object_id}::uuid`;
    expect(Number(seq!.updated_seq)).toBe(1);
  });

  // EZD-725 (AC-EZD-725-1 "A warning accepted with a note appears with that note in the issued set's issue log"; 09b
  // "Accepted notes print in the issue log"; assumptions EZD-725 Settled "Where the issue log is kept"): an issue by a
  // member who may not run the check issues on the stored run, and the revisions answer carries the note under Rev 0.
  it('AC-EZD-725-1 the issued revision carries the accepted warning note in its issue log', async () => {
    const [owner] = await harnessSql()<{ tenant_id: string }[]>`
      select tenant_id from public.project where id = ${project}::uuid`;
    const m = await createMember({ tenantId: owner!.tenant_id, scope: 'all' });
    await setPermissions(owner!.tenant_id, m.membershipId, [
      'view_projects',
      'create_projects',
      'edit_model',
      'issue_permit_sets',
      'issue_revisions',
    ]);
    await harnessSql()`update public.app_user set name = 'Dana Ortiz' where id = ${m.appUserId}::uuid`;
    const s = await signIn(m.email);
    const logged = await created(s, 'Issue route log');
    const fan = randomUUID();
    const note = 'Owner chose this fan; inspector agreed on site.';
    const [run] = await harnessSql()<{ id: string }[]>`
      insert into public.code_check_run (tenant_id, project_id, edition, warnings, created_by)
      values (${owner!.tenant_id}::uuid, ${logged}::uuid, 'fbc9_nec2023', ${harnessSql().json([
        {
          ruleId: 'NEC-210-52C',
          code: 'NEC',
          edition: 'fbc9_nec2023',
          section: '210.52(C)',
          url: null,
          type: 'automatic',
          status: 'fail',
          severity: 'warning',
          objectId: fan,
          objectType: 'device',
          unverified: true,
        },
      ] as never)}, ${m.appUserId}::uuid)
      returning id`;
    const accepted = await acceptCodeWarning(s.serverDb as unknown as SupabaseClient<Database>, {
      runId: run!.id,
      ruleId: 'NEC-210-52C',
      objectId: fan,
      note,
    });
    expect(accepted.ok).toBe(true);

    state.pass = true;
    state.store = await cookiesFor(m.email);
    const r = await post(logged);
    expect(r.res.status).toBe(201);
    const g = await get(logged);
    const revisions = g.json.revisions as { revNo: number; issueLog: unknown[] }[];
    expect(revisions).toHaveLength(1);
    expect(revisions[0]!.issueLog).toEqual([
      expect.objectContaining({ kind: 'code_warning', ruleId: 'NEC-210-52C', objectId: fan, note, byName: 'Dana Ortiz' }),
    ]);
  });
});
