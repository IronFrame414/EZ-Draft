// EZD-725 (09b Electrical code warnings "Each warning: fix it, or accept with a note. Accepted notes print in the
// issue log."; Q-0772 "the issue log shows under each issued revision in the Revision log"; AC-EZD-725-1 "A warning
// accepted with a note appears with that note in the issued set's issue log."; vault/build/assumptions/EZD-725.md
// Settled "Where the issue log is kept"). Local database, real sign-in. Expected values: the settled row and the
// migration header (20261202190000_issue_log.sql).
// - A code warning accepted with a note on the latest run is in the issued revision's log with that note, its rule,
//   object, who and when; the route's checklist warnings follow it.
// - An issue with no warnings has an empty log; a later acceptance does not change an issued log (frozen).
// - The dismissed dimension warning carries the permit set's last editor and save time.
// - A forged or unknown entry is refused; another company reads no log.
import { randomUUID } from 'node:crypto';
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
import { acceptCodeWarning } from '../code-check/check-run';
import type { Database } from '../db/database.types';
import { issuePermitSet, loadPermitRevisions } from './issue-revision';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const ISSUER = ['view_projects', 'create_projects', 'edit_model', 'issue_permit_sets', 'issue_revisions'] as const;
const NAME = 'Dana Ortiz';
const EDITOR = 'Luis Vega';
const NOTE = 'Owner chose this fan; inspector agreed on site.';

const fail = (ruleId: string, objectId: string) => ({
  ruleId,
  code: 'NEC',
  edition: 'fbc9_nec2023',
  section: '210.52(C)',
  url: null,
  type: 'automatic',
  status: 'fail',
  severity: 'warning',
  objectId,
  objectType: 'device',
  unverified: true,
});

describe('EZD-725 accepted warnings in the issue log (database)', () => {
  let tenant = '';
  let issuer: Session;
  let issuerUser = '';
  let editorUser = '';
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

  // A stored run of the project with these results (record_code_check_run needs Run code check, which the issuer
  // here does not hold; the run's own checks are check-run.db.test.ts).
  const run = async (project: string, warnings: unknown[]) => {
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.code_check_run (tenant_id, project_id, edition, warnings, created_by)
      values (${tenant}::uuid, ${project}::uuid, 'fbc9_nec2023', ${harnessSql().json(warnings as never)},
        ${issuerUser}::uuid)
      returning id`;
    return row!.id;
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
    const e = await createMember({ tenantId: tenant, scope: 'all' });
    editorUser = e.appUserId;
    await harnessSql()`update public.app_user set name = ${EDITOR} where id = ${editorUser}::uuid`;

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

  it('AC-EZD-725-1 a warning accepted with a note appears with that note in the issued revision log', async () => {
    const project = await created('Accepted warning');
    const fan = randomUUID();
    const runId = await run(project, [fail('NEC-210-52C', fan)]);
    const accepted = await acceptCodeWarning(db(issuer), { runId, ruleId: 'NEC-210-52C', objectId: fan, note: NOTE });
    expect(accepted.ok).toBe(true);
    if (!accepted.ok) return;

    const issued = await issuePermitSet(db(issuer), {
      projectId: project,
      description: null,
      electrical: null,
      ip: null,
      acknowledged: true,
      issueLog: [{ kind: 'checklist', row: 'renders' }],
    });
    expect(issued.ok).toBe(true);

    const [rev] = await loadPermitRevisions(db(issuer), project);
    expect(rev!.issueLog).toEqual([
      {
        kind: 'code_warning',
        ruleId: 'NEC-210-52C',
        objectId: fan,
        code: 'NEC',
        section: '210.52(C)',
        note: NOTE,
        byName: NAME,
        at: accepted.entry.at,
      },
      { kind: 'checklist', row: 'renders' },
    ]);
  });

  it('an issue with no warnings has an empty log, and an issued log cannot change', async () => {
    const project = await created('No warnings');
    const issued = await issuePermitSet(db(issuer), {
      projectId: project,
      description: null,
      electrical: null,
      ip: null,
      acknowledged: true,
    });
    if (!issued.ok) throw new Error(issued.code);
    const [rev] = await loadPermitRevisions(db(issuer), project);
    expect(rev!.issueLog).toEqual([]);

    const changed = await adminDb()
      .from('permit_revision')
      .update({ issue_log: [{ kind: 'checklist', row: 'renders' }] })
      .eq('id', issued.permitRevisionId);
    expect(changed.error?.message).toContain('permit_revision_frozen');

    // A warning accepted after the issue goes to the next revision's log, not this one.
    const fan = randomUUID();
    const runId = await run(project, [fail('NEC-210-52C', fan)]);
    expect((await acceptCodeWarning(db(issuer), { runId, ruleId: 'NEC-210-52C', objectId: fan, note: NOTE })).ok).toBe(
      true,
    );
    const next = await issuePermitSet(db(issuer), {
      projectId: project,
      description: null,
      electrical: null,
      ip: null,
      acknowledged: true,
    });
    if (!next.ok) throw new Error(next.code);
    const revs = await loadPermitRevisions(db(issuer), project);
    expect(revs.map((r) => r.issueLog?.map((e) => (e.kind === 'code_warning' ? e.note : e.kind)))).toEqual([
      [],
      [NOTE],
    ]);
  });

  it('the dismissed dimension warning keeps who last saved the permit set and when', async () => {
    const project = await created('Dismissed dimensions');
    const set = randomUUID();
    const at = '2026-11-30T15:04:05+00:00';
    await harnessSql()`
      insert into public.model_object
        (project_id, object_id, tenant_id, type, data, schema_version, updated_seq, updated_by, deleted, updated_at)
      values (${project}::uuid, ${set}::uuid, ${tenant}::uuid, 'sheet_set',
        ${harnessSql().json({
          kind: 'permit',
          sheetIds: [],
          size: '24x36',
          keyPlacement: 'every_sheet',
          submittalProfileId: null,
          lastIssuedVersionId: null,
          acknowledgedDimensions: [randomUUID(), randomUUID()],
        } as never)}, 1, 1, ${editorUser}::uuid, false, ${at}::timestamptz)`;
    const issued = await issuePermitSet(db(issuer), {
      projectId: project,
      description: null,
      electrical: null,
      ip: null,
      acknowledged: true,
      issueLog: [{ kind: 'dimensions_dismissed', count: 2 }],
    });
    expect(issued.ok).toBe(true);
    const [rev] = await loadPermitRevisions(db(issuer), project);
    expect(rev!.issueLog).toHaveLength(1);
    const entry = rev!.issueLog![0]!;
    expect(entry).toMatchObject({ kind: 'dimensions_dismissed', count: 2, byName: EDITOR });
    expect(entry.kind === 'dimensions_dismissed' && new Date(entry.at!).toISOString()).toBe(
      new Date(at).toISOString(),
    );
  });

  it('a forged or unknown log entry is refused and nothing is issued', async () => {
    const project = await created('Forged log');
    for (const bad of [
      [{ kind: 'code_warning', ruleId: 'NEC-210-52C', note: 'Forged' }],
      [{ kind: 'checklist', row: 'title_block' }],
      [{ kind: 'checklist', row: 'renders', note: 'extra' }],
      [{ kind: 'dimensions_dismissed', count: 0 }],
      [{ kind: 'dimensions_dismissed', count: 'x' }],
      Array.from({ length: 21 }, () => ({ kind: 'checklist', row: 'renders' })),
    ]) {
      const r = await issuePermitSet(db(issuer), {
        projectId: project,
        description: null,
        electrical: null,
        ip: null,
        acknowledged: true,
        issueLog: bad as never,
      });
      expect(r).toEqual({ ok: false, code: 'invalid_input' });
    }
    expect(await loadPermitRevisions(db(issuer), project)).toEqual([]);
  });

  it("another company's member reads no issue log", async () => {
    const project = await created('Other company log');
    const fan = randomUUID();
    const runId = await run(project, [fail('NEC-210-52C', fan)]);
    expect((await acceptCodeWarning(db(issuer), { runId, ruleId: 'NEC-210-52C', objectId: fan, note: NOTE })).ok).toBe(
      true,
    );
    const issued = await issuePermitSet(db(issuer), {
      projectId: project,
      description: null,
      electrical: null,
      ip: null,
      acknowledged: true,
    });
    expect(issued.ok).toBe(true);
    expect(await loadPermitRevisions(db(other), project)).toEqual([]);
    const direct = await other.serverDb.from('permit_revision').select('issue_log').eq('project_id', project);
    expect(direct.error).toBeNull();
    expect(direct.data).toEqual([]);
  });
});
