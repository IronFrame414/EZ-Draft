// EZD-909a on the local stack (phase-09 EZD-909a "choosing another pair queues the same job for that pair and caches
// the result"; S11 Permissions "View: View projects"; vault/build/assumptions/EZD-909a.md Settled "The reference_diff
// table", "When it runs"; CLAUDE.md rule 4): asking for a pair of versions through public.request_reference_diff.
// - A new pair is queued with one diff job; asking again while it is queued, or once it is ready, queues nothing.
// - A failed pair is queued again with a new job, and so is a queued pair whose only job ended without reaching the
//   handler (failed lease_expired on its last attempt).
// - The pair must be two different ready versions of one reference of the project; the caller needs View projects
//   and the project in scope; another company's member reaches nothing.
// - One company cannot read or change another company's reference_diff rows.
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { requestReferenceDiff } from './reference-diff';

type Db = Parameters<typeof requestReferenceDiff>[0];
const db = (s: Session) => s.serverDb as unknown as Db;
const noKick = { kick: () => {} };

// Version rows of one reference as the reference_convert job leaves them (ready; the second not current). The diff
// job is never run here, so no file is stored.
async function versions(tenantId: string, projectId: string, count: number): Promise<string[]> {
  const ids: string[] = [];
  for (let i = 0; i < count; i++) {
    const sourceFileId = randomUUID();
    const sf = await adminDb().from('source_file').insert({
      id: sourceFileId,
      tenant_id: tenantId,
      project_id: projectId,
      kind: 'dxf',
      storage_path: `${tenantId}/${projectId}/${sourceFileId}`,
      original_name: `plan-${i + 1}.dxf`,
      content_type: 'image/vnd.dxf',
      size_bytes: 10,
      uploaded_at: new Date().toISOString(),
    });
    if (sf.error) throw sf.error;
    const { data, error } = await adminDb()
      .from('reference_drawing')
      .insert({
        tenant_id: tenantId,
        project_id: projectId,
        source_file_id: sourceFileId,
        status: 'ready',
        manifest_path: `${tenantId}/${projectId}/${randomUUID()}/out/reference/manifest.json`,
        ...(i > 0 ? { reference_id: ids[0], version_no: i + 1, is_current: false } : {}),
      })
      .select('id')
      .single();
    if (error) throw error;
    ids.push((data as { id: string }).id);
  }
  return ids;
}

describe('EZD-909a request_reference_diff', () => {
  let release: () => Promise<void>;
  let tA = '';
  let pA = '';
  let pHidden = '';
  let viewer: Session;
  let noView: Session;
  let scoped: Session;
  let outsider: Session;
  let v1 = '';
  let v2 = '';
  let v3 = '';
  let other = '';
  let failedTo = '';
  let lostTo = '';

  const diffJobs = async (from: string, to: string) =>
    (
      await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.job
        where tenant_id = ${tA}::uuid and kind = 'diff'
          and payload ->> 'fromVersionId' = ${from} and payload ->> 'toVersionId' = ${to}`
    )[0].n;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA, pHidden] = await createProjects(tA, 2);
    const view = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, view.membershipId, ['view_projects']);
    viewer = await signIn(view.email);
    const none = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, none.membershipId, ['add_markup']);
    noView = await signIn(none.email);
    const listed = await createMember({ tenantId: tA, scope: 'listed', listed: [pHidden] });
    await setPermissions(tA, listed.membershipId, ['view_projects']);
    scoped = await signIn(listed.email);
    const tB = await createTenant();
    await createProjects(tB, 1);
    const out = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, out.membershipId, ['view_projects']);
    outsider = await signIn(out.email);
    [v1, v2, v3, failedTo, lostTo] = await versions(tA, pA, 5);
    [other] = await versions(tA, pA, 1);
  }, 120000);

  afterAll(async () => {
    try {
      await harnessSql()`delete from public.job where tenant_id = ${tA}::uuid and kind = 'diff'`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('queues a new pair with one diff job, and a second ask while queued or ready queues nothing', async () => {
    const first = await requestReferenceDiff(db(viewer), { projectId: pA, fromVersionId: v1, toVersionId: v2 }, noKick);
    expect(first).toMatchObject({ ok: true, status: 'queued', queued: true });
    expect(await diffJobs(v1, v2)).toBe(1);
    const again = await requestReferenceDiff(db(viewer), { projectId: pA, fromVersionId: v1, toVersionId: v2 }, noKick);
    expect(again).toEqual({ ...first, queued: false });
    expect(await diffJobs(v1, v2)).toBe(1);

    const { error } = await adminDb()
      .from('reference_diff')
      .update({ status: 'ready', built_at: new Date().toISOString(), tolerance_used: 0.5 })
      .eq('id', first.ok ? first.diffId : '');
    if (error) throw error;
    const cached = await requestReferenceDiff(db(viewer), { projectId: pA, fromVersionId: v1, toVersionId: v2 }, noKick);
    expect(cached).toMatchObject({ ok: true, status: 'ready', queued: false });
    expect(await diffJobs(v1, v2)).toBe(1);

    // The reverse order is another pair (Compared and Current swap).
    const reverse = await requestReferenceDiff(db(viewer), { projectId: pA, fromVersionId: v2, toVersionId: v1 }, noKick);
    expect(reverse).toMatchObject({ ok: true, status: 'queued', queued: true });
  });

  it('queues a failed pair again with a new job', async () => {
    const first = await requestReferenceDiff(db(viewer), { projectId: pA, fromVersionId: v1, toVersionId: failedTo }, noKick);
    if (!first.ok) throw new Error('not queued');
    const { error } = await adminDb()
      .from('reference_diff')
      .update({ status: 'failed', error: 'source_missing' })
      .eq('id', first.diffId);
    if (error) throw error;
    const again = await requestReferenceDiff(db(viewer), { projectId: pA, fromVersionId: v1, toVersionId: failedTo }, noKick);
    expect(again).toEqual({ ok: true, diffId: first.diffId, status: 'queued', queued: true });
    expect(await diffJobs(v1, failedTo)).toBe(2);
    const { data } = await adminDb().from('reference_diff').select('status, error').eq('id', first.diffId).single();
    expect(data).toEqual({ status: 'queued', error: null });
  });

  it('queues a queued pair again when its only diff job failed with lease_expired', async () => {
    const first = await requestReferenceDiff(db(viewer), { projectId: pA, fromVersionId: v1, toVersionId: lostTo }, noKick);
    if (!first.ok) throw new Error('not queued');
    // The run died on its last attempt: job_fail_expired fails the job without calling the handler.
    await harnessSql()`
      update public.job set status = 'failed', error = 'lease_expired'
      where tenant_id = ${tA}::uuid and kind = 'diff'
        and payload ->> 'fromVersionId' = ${v1} and payload ->> 'toVersionId' = ${lostTo}`;
    const { data: row } = await adminDb().from('reference_diff').select('status').eq('id', first.diffId).single();
    expect(row).toEqual({ status: 'queued' });
    const again = await requestReferenceDiff(db(viewer), { projectId: pA, fromVersionId: v1, toVersionId: lostTo }, noKick);
    expect(again).toEqual({ ok: true, diffId: first.diffId, status: 'queued', queued: true });
    expect(await diffJobs(v1, lostTo)).toBe(2);
    // The new job is live, so a third ask queues nothing.
    const third = await requestReferenceDiff(db(viewer), { projectId: pA, fromVersionId: v1, toVersionId: lostTo }, noKick);
    expect(third).toEqual({ ...again, queued: false });
    expect(await diffJobs(v1, lostTo)).toBe(2);
  });

  it('refuses a pair that is not two ready versions of one reference of the project', async () => {
    const ask = (from: string, to: string, projectId = pA) =>
      requestReferenceDiff(db(viewer), { projectId, fromVersionId: from, toVersionId: to }, noKick);
    expect(await ask(v1, v1)).toEqual({ ok: false, code: 'invalid_input' });
    expect(await ask(v1, other)).toEqual({ ok: false, code: 'reference_not_found' });
    expect(await ask(v1, randomUUID())).toEqual({ ok: false, code: 'reference_not_found' });
    expect(await ask(v1, v3, pHidden)).toEqual({ ok: false, code: 'reference_not_found' });
  });

  it('needs View projects and the project in scope; another company reaches nothing', async () => {
    const pair = { projectId: pA, fromVersionId: v1, toVersionId: v3 };
    expect(await requestReferenceDiff(db(noView), pair, noKick)).toEqual({ ok: false, code: 'permission_denied' });
    expect(await requestReferenceDiff(db(scoped), pair, noKick)).toEqual({ ok: false, code: 'reference_not_found' });
    expect(await requestReferenceDiff(db(outsider), pair, noKick)).toEqual({ ok: false, code: 'reference_not_found' });
    expect(await diffJobs(v1, v3)).toBe(0);
  });

  it('a member cannot write reference_diff rows directly', async () => {
    const { error } = await db(viewer).from('reference_diff').insert({
      tenant_id: tA,
      project_id: pA,
      reference_id: v1,
      from_version_id: v1,
      to_version_id: v3,
    });
    expect(error).not.toBeNull();
    const { data } = await db(viewer).from('reference_diff').select('id').eq('from_version_id', v1);
    expect((data ?? []).length).toBeGreaterThan(0);
  });

  describeTenantIsolation('reference_diff', {
    makeRow: async (tenantId, ctx) => {
      const [from, to] = await versions(tenantId, ctx.projectIds[0], 2);
      return {
        tenant_id: tenantId,
        project_id: ctx.projectIds[0],
        reference_id: from,
        from_version_id: from,
        to_version_id: to,
        status: 'queued',
      };
    },
  });
});
