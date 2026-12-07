// EZD-736 (Q-0209 "Before every PDF export and every permit issue the user ticks: '...' Name and time are saved in the
// project history."; AC-EZD-736-2 "The project history shows the name and time."; assumptions EZD-736 Settled "An
// event_log row per tick (actor, time, IP, issue or export, which output) ... For an issue it is also kept on
// permit_revision and shown in that Revision log row"). Local database, real sign-in.
// - An issue with the tick keeps the member's name and the issue time on its permit_revision row, read back by
//   loadPermitRevisions, and writes one plan_set.responsibility_acknowledged event_log row in the issue's transaction
//   with the member, the name, the time and the IP.
// - The name is the one at issue: a later rename does not change it, and the row stays frozen.
// - Without the tick nothing is recorded (the issue route refuses such an issue; the function call is the tests' own).
// - Another company's member reads neither the revision nor its acknowledgement (permit_revision RLS).
// - A PDF export's tick, emitted by the exports route, is written by the event log sink under the member's session as
//   one export.responsibility_acknowledged row with the member, the name, the IP and which output.
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import type { Database } from '../db/database.types';
import { createEmitter } from '../events/emit';
import { createEventLogSink } from '../events/event-log';
import { issuePermitSet, loadPermitRevisions } from './issue-revision';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const ISSUER = ['view_projects', 'create_projects', 'edit_model', 'issue_permit_sets', 'issue_revisions'] as const;
const NAME = 'Dana Ortiz';
const IP = '203.0.113.7';

type LogRow = {
  action: string;
  actor_app_user_id: string | null;
  actor_name: string | null;
  object_type: string;
  object_id: string;
  details: Record<string, unknown>;
  ip: string | null;
  at: Date;
};

const logRows = (project: string, action: string) =>
  harnessSql()<LogRow[]>`
    select action, actor_app_user_id, actor_name, object_type, object_id, details, host(ip) as ip, at
    from public.event_log where object_id = ${project}::uuid and action = ${action} order by at`;

describe('EZD-736 responsibility tick saved in the project history (database)', () => {
  let tenant = '';
  let issuer: Session;
  let issuerUser = '';
  let other: Session;

  const created = async (name: string) => {
    const r = await issuer.serverDb.rpc('create_project', {
      p_name: name,
      p_address: '336 Golfview Rd',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    if (r.error) throw new Error(r.error.message);
    return (r.data as { project_id: string }[])[0]!.project_id;
  };

  // EZD-1611c: an issue queues a takeoff_snapshot job (the permit_revision trigger), so the file holds the shared
  // job-queue lock until its rows are cleaned up (EZD-009 Step 8).
  let releaseQueue: (() => Promise<void>) | undefined;

  beforeAll(async () => {
    releaseQueue = await holdJobQueueShared();
    tenant = await createTenant();
    const a = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, a.membershipId, [...ISSUER]);
    issuerUser = a.appUserId;
    await harnessSql()`update public.app_user set name = ${NAME} where id = ${issuerUser}::uuid`;
    issuer = await signIn(a.email);

    const tenantB = await createTenant();
    const b = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, b.membershipId, [...ISSUER]);
    other = await signIn(b.email);
  }, 180000);

  afterAll(async () => {
    try {
      await cleanup();
      await closeHarness();
    } finally {
      await releaseQueue?.();
    }
  });

  it('AC-EZD-736-2 an issue with the tick keeps the name and time on the revision and in the event log', async () => {
    const project = await created('Acknowledged issue');
    const issued = await issuePermitSet(db(issuer), {
      projectId: project,
      description: null,
      electrical: null,
      ip: IP,
      acknowledged: true,
    });
    expect(issued.ok).toBe(true);
    if (!issued.ok) return;
    expect(issued.revNo).toBe(0);

    const [rev] = await loadPermitRevisions(db(issuer), project);
    expect(rev).toMatchObject({ revNo: 0, acknowledgedBy: NAME });
    expect(new Date(rev!.acknowledgedAt!).getTime()).toBe(new Date(issued.issuedAt).getTime());
    const [row] = await harnessSql()<{ acknowledged_by: string | null }[]>`
      select acknowledged_by from public.permit_revision where id = ${issued.permitRevisionId}::uuid`;
    expect(row!.acknowledged_by).toBe(issuerUser);

    const logged = await logRows(project, 'plan_set.responsibility_acknowledged');
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      actor_app_user_id: issuerUser,
      actor_name: NAME,
      object_type: 'project',
      object_id: project,
      ip: IP,
      details: { action: 'issue', output: 'permit_set', permit_revision_id: issued.permitRevisionId, rev_no: 0 },
    });
    expect(logged[0]!.at.getTime()).toBeGreaterThanOrEqual(new Date(issued.issuedAt).getTime() - 1000);
  });

  it('the name is the one at issue, and the acknowledgement cannot be changed afterwards', async () => {
    const project = await created('Rename after issue');
    const issued = await issuePermitSet(db(issuer), {
      projectId: project,
      description: null,
      electrical: null,
      ip: null,
      acknowledged: true,
    });
    if (!issued.ok) throw new Error(issued.code);
    await harnessSql()`update public.app_user set name = 'Someone Else' where id = ${issuerUser}::uuid`;
    try {
      const [rev] = await loadPermitRevisions(db(issuer), project);
      expect(rev!.acknowledgedBy).toBe(NAME);
      const changed = await adminDb()
        .from('permit_revision')
        .update({ acknowledged_name: 'Someone Else' })
        .eq('id', issued.permitRevisionId);
      expect(changed.error?.message).toContain('permit_revision_frozen');
      const moved = await adminDb()
        .from('permit_revision')
        .update({ acknowledged_at: new Date(0).toISOString() })
        .eq('id', issued.permitRevisionId);
      expect(moved.error?.message).toContain('permit_revision_frozen');
    } finally {
      await harnessSql()`update public.app_user set name = ${NAME} where id = ${issuerUser}::uuid`;
    }
  });

  it('without the tick nothing is recorded', async () => {
    const project = await created('Unticked call');
    const issued = await issuePermitSet(db(issuer), { projectId: project, description: null, electrical: null, ip: null });
    expect(issued.ok).toBe(true);
    const [rev] = await loadPermitRevisions(db(issuer), project);
    expect(rev).toMatchObject({ acknowledgedBy: null, acknowledgedAt: null });
    expect(await logRows(project, 'plan_set.responsibility_acknowledged')).toHaveLength(0);
  });

  it("another company's member reads neither the revision nor its acknowledgement", async () => {
    const project = await created('Other company');
    const issued = await issuePermitSet(db(issuer), {
      projectId: project,
      description: null,
      electrical: null,
      ip: null,
      acknowledged: true,
    });
    expect(issued.ok).toBe(true);
    expect(await loadPermitRevisions(db(other), project)).toEqual([]);
    const direct = await other.serverDb
      .from('permit_revision')
      .select('acknowledged_name, acknowledged_at')
      .eq('project_id', project);
    expect(direct.error).toBeNull();
    expect(direct.data).toEqual([]);
    // Nor can they issue on it with a tick of their own.
    const theirs = await issuePermitSet(db(other), {
      projectId: project,
      description: null,
      electrical: null,
      ip: null,
      acknowledged: true,
    });
    expect(theirs).toEqual({ ok: false, code: 'project_not_found' });
    expect(await logRows(project, 'plan_set.responsibility_acknowledged')).toHaveLength(1);
  });

  it("a PDF export's tick is written as one event log row with the member, name, IP and output", async () => {
    const project = await created('Exported set');
    const job = '44444444-4444-4444-8444-444444444736';
    const { emit } = createEmitter({
      sinks: [createEventLogSink({ client: () => db(issuer), requestIp: async () => IP })],
    });
    await emit(
      'export.responsibility_acknowledged',
      { action: 'export', output: 'scope_pdf', jobId: job },
      { tenantId: tenant, projectId: project, actorId: issuerUser },
    );
    const logged = await logRows(project, 'export.responsibility_acknowledged');
    expect(logged).toHaveLength(1);
    expect(logged[0]).toMatchObject({
      actor_app_user_id: issuerUser,
      actor_name: NAME,
      object_type: 'project',
      object_id: project,
      ip: IP,
      details: { action: 'export', output: 'scope_pdf', jobId: job },
    });
  });
});
