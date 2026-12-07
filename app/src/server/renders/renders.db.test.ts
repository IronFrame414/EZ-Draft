// EZD-1101 (AC-EZD-1101-1 "A queued render moves through statuses and stores its inputs"; 03c render, render_comment;
// S08 Permissions "Generate with Fast tier: Run fast renders" (and Standard, Photoreal), "No edit lock is needed to run
// ... renders"; S08 States "Render failed: row shows error and Retry; not counted against the allowance";
// vault/build/assumptions/EZD-1101.md Settled rows; CLAUDE.md rule 4; 20261206220000_render.sql). Two companies:
// render and render_comment rows never reach the other company. The request stores its inputs, a checkpoint of the
// saved rows and a pending row with its queued render job; a member without the tier's switch is refused; a failed job
// fails its render uncharged and Retry puts the same row back to pending; the version cleanup keeps a render's version.
// The job's run (running, needs review, files) is in jobs/handlers/render.db.test.ts.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import type { Database } from '../db/database.types';
import { createJobsDbClient } from '../jobs/db';
import { runVersionCleanupWith } from '../versions/cleanup';
import { queueRender, requestRender, retryRender } from './renders';

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => undefined) }));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

type RenderRow = {
  id: string;
  tenant_id: string;
  project_id: string;
  model_version_id: string;
  camera_view_id: string | null;
  site_photo_id: string | null;
  tier: string;
  style: string | null;
  instructions: string | null;
  inputs: unknown;
  visible_object_ids: string[];
  render_no: number;
  previous_render_id: string | null;
  design_option_id: string | null;
  name: string | null;
  status: string;
  model_changed: boolean;
  cost_usd: string | null;
  error_text: string | null;
  job_id: string | null;
  created_by: string | null;
};

const renderRow = async (id: string) =>
  (await harnessSql()<RenderRow[]>`select * from public.render where id = ${id}::uuid`)[0];

async function insertVersion(tenant: string, project: string): Promise<string> {
  const [v] = await harnessSql()<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version)
    values (${project}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
  return v!.id;
}

describe('EZD-1101 render records', () => {
  describeTenantIsolation('render', {
    makeRow: async (t, ctx) => ({
      tenant_id: t,
      project_id: ctx.projectIds[0],
      model_version_id: await insertVersion(t, ctx.projectIds[0]!),
      tier: 'fast',
      render_no: 1,
      inputs: { style: 'Daylight' },
    }),
    update: { name: 'Kitchen, island view' },
  });

  describeTenantIsolation('render_comment', {
    makeRow: async (t, ctx) => {
      const version = await insertVersion(t, ctx.projectIds[0]!);
      const [r] = await harnessSql()<{ id: string }[]>`
        insert into public.render (tenant_id, project_id, model_version_id, tier, render_no)
        select ${t}::uuid, ${ctx.projectIds[0]!}::uuid, ${version}::uuid, 'fast', coalesce(max(render_no), 0) + 1
        from public.render where project_id = ${ctx.projectIds[0]!}::uuid returning id`;
      return {
        tenant_id: t,
        project_id: ctx.projectIds[0],
        render_id: r!.id,
        pin_xy: [0.25, 0.5],
        kind: 'internal',
        author_user_id: ctx.member.appUserId,
        text: 'Move the pendant left',
      };
    },
    update: { resolved: true },
  });

  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let tB = '';
  let pA = '';
  let pB = '';
  let fast: Member;
  let all: Member;
  let none: Member;
  let other: Member;
  let sFast: Session;
  let sAll: Session;
  let sNone: Session;
  let sOther: Session;
  let viewId = '';
  const objectA = randomUUID();
  const optionId = randomUUID();

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    [pB] = await createProjects(tB, 1);
    fast = await createMember({ tenantId: tA, scope: 'all' });
    all = await createMember({ tenantId: tA, scope: 'all' });
    none = await createMember({ tenantId: tA, scope: 'all' });
    other = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tA, fast.membershipId, ['view_projects', 'run_fast_renders']);
    await setPermissions(tA, all.membershipId, [
      'view_projects',
      'run_fast_renders',
      'run_standard_renders',
      'run_photoreal_renders',
    ]);
    await setPermissions(tA, none.membershipId, ['view_projects', 'edit_model']);
    await setPermissions(tB, other.membershipId, ['view_projects', 'run_fast_renders']);
    sFast = await signIn(fast.email);
    sAll = await signIn(all.email);
    sNone = await signIn(none.email);
    sOther = await signIn(other.email);
    const sql = harnessSql();
    await sql`insert into public.model_object (tenant_id, project_id, object_id, type, schema_version, data, updated_seq)
      values (${tA}::uuid, ${pA}::uuid, ${objectA}::uuid, 'floor', 1, ${sql.json({ name: 'First floor', order: 1 })}, 1),
             (${tA}::uuid, ${pA}::uuid, ${optionId}::uuid, 'design_option', 1, ${sql.json({ label: 'A' })}, 2)`;
    const [v] = await sql<{ id: string }[]>`
      insert into public.camera_view (tenant_id, project_id, name, mode, position, target, up, fov)
      values (${tA}::uuid, ${pA}::uuid, 'Kitchen, island', 'orbit', '{1,2,3}', '{4,5,6}', '{0,0,1}', 50)
      returning id`;
    viewId = v!.id;
  }, 120000);

  afterAll(async () => {
    try {
      await harnessSql()`delete from public.job where tenant_id = any(${[tA, tB]}::uuid[])`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-1101-1 a request stores its inputs, a checkpoint of the saved rows and a pending row with its queued job', async () => {
    const inputs = { direction: 'type', preset: 'Daylight', camera: { position: [1, 2, 3] } };
    const r = await requestRender(db(sFast), {
      projectId: pA,
      tier: 'fast',
      cameraViewId: viewId,
      style: 'Daylight',
      instructions: 'Warm white oak floor',
      inputs,
      visibleObjectIds: [objectA],
      designOptionId: optionId,
      name: 'Island view',
    });
    if (!r.ok) throw new Error(`refused: ${r.code}`);
    expect(r.renderNo).toBe(1);

    const row = await renderRow(r.renderId);
    expect(row).toMatchObject({
      tenant_id: tA,
      project_id: pA,
      model_version_id: r.modelVersionId,
      camera_view_id: viewId,
      site_photo_id: null,
      tier: 'fast',
      style: 'Daylight',
      instructions: 'Warm white oak floor',
      inputs,
      visible_object_ids: [objectA],
      render_no: 1,
      previous_render_id: null,
      design_option_id: optionId,
      name: 'Island view',
      status: 'pending',
      model_changed: false,
      cost_usd: null,
      error_text: null,
      job_id: r.jobId,
      created_by: fast.appUserId,
    });

    // The checkpoint holds the saved rows as they were at request.
    const [version] = await harnessSql()<{ project_id: string; ids: string[] }[]>`
      select project_id, array(select o ->> 'id' from jsonb_array_elements(model_json -> 'objects') o order by 1) as ids
      from public.model_version where id = ${r.modelVersionId}::uuid`;
    expect(version!.project_id).toBe(pA);
    const saved = await harnessSql()<{ id: string }[]>`
      select object_id::text as id from public.model_object where project_id = ${pA}::uuid and not deleted order by 1`;
    expect(version!.ids).toEqual(saved.map((o) => o.id));
    expect(version!.ids).toEqual(expect.arrayContaining([objectA, optionId]));

    // One render job, payload the render id only (no money in job rows).
    const [job] = await harnessSql()<
      { kind: string; status: string; payload: unknown; project_id: string; max_attempts: number }[]
    >`select kind, status, payload, project_id, max_attempts from public.job where id = ${r.jobId}::uuid`;
    expect(job).toEqual({
      kind: 'render',
      status: 'queued',
      payload: { renderId: r.renderId },
      project_id: pA,
      max_attempts: 1,
    });

    // A member of the company reads it; the other company does not.
    const mine = await db(sNone).from('render').select('id, status').eq('id', r.renderId);
    expect(mine.data).toEqual([{ id: r.renderId, status: 'pending' }]);
    const theirs = await db(sOther).from('render').select('id').eq('id', r.renderId);
    expect(theirs.data).toEqual([]);
  });

  it('render_no counts up per project and a follow-up render names the previous one', async () => {
    const first = await requestRender(db(sAll), { projectId: pA, tier: 'standard' });
    if (!first.ok) throw new Error(first.code);
    const next = await requestRender(db(sAll), {
      projectId: pA,
      tier: 'photoreal',
      previousRenderId: first.renderId,
    });
    if (!next.ok) throw new Error(next.code);
    expect(next.renderNo).toBe(first.renderNo + 1);
    expect((await renderRow(next.renderId))!.previous_render_id).toBe(first.renderId);
    // Each request takes its own checkpoint.
    expect(next.modelVersionId).not.toBe(first.modelVersionId);
  });

  it('each tier needs its own Run renders switch; no edit lock is needed', async () => {
    expect(await requestRender(db(sFast), { projectId: pA, tier: 'standard' })).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    expect(await requestRender(db(sFast), { projectId: pA, tier: 'photoreal' })).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    expect(await requestRender(db(sNone), { projectId: pA, tier: 'fast' })).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    // Another member holds the edit lock; the render still queues.
    await harnessSql()`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch, since)
      values (${pA}::uuid, ${tA}::uuid, ${all.appUserId}::uuid, 1, now())
      on conflict (project_id) do update set holder_app_user_id = excluded.holder_app_user_id,
        lock_epoch = excluded.lock_epoch, since = excluded.since`;
    const r = await requestRender(db(sFast), { projectId: pA, tier: 'fast' });
    expect(r.ok).toBe(true);
  });

  it('a project, camera view, render or option of another company or project is refused', async () => {
    expect(await requestRender(db(sOther), { projectId: pA, tier: 'fast' })).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    const [vB] = await harnessSql()<{ id: string }[]>`
      insert into public.camera_view (tenant_id, project_id, name, mode, position, target, up, fov)
      values (${tB}::uuid, ${pB}::uuid, 'Theirs', 'orbit', '{1,2,3}', '{4,5,6}', '{0,0,1}', 50) returning id`;
    expect(
      await requestRender(db(sFast), { projectId: pA, tier: 'fast', cameraViewId: vB!.id }),
    ).toEqual({
      ok: false,
      code: 'camera_view_not_found',
    });
    expect(
      await requestRender(db(sFast), {
        projectId: pA,
        tier: 'fast',
        previousRenderId: randomUUID(),
      }),
    ).toEqual({ ok: false, code: 'render_not_found' });
    expect(
      await requestRender(db(sFast), { projectId: pA, tier: 'fast', designOptionId: objectA }),
    ).toEqual({ ok: false, code: 'design_option_not_found' });
    expect(
      await requestRender(db(sFast), {
        projectId: pA,
        tier: 'fast',
        cameraViewId: viewId,
        sitePhotoId: randomUUID(),
      }),
    ).toEqual({ ok: false, code: 'invalid_input' });
  });

  it('members cannot write render rows directly', async () => {
    const version = await insertVersion(tA, pA);
    const ins = await db(sAll).from('render').insert({
      tenant_id: tA,
      project_id: pA,
      model_version_id: version,
      tier: 'fast',
      render_no: 999,
    });
    expect(ins.error).not.toBeNull();
    const r = await requestRender(db(sAll), { projectId: pA, tier: 'fast' });
    if (!r.ok) throw new Error(r.code);
    const upd = await db(sAll)
      .from('render')
      .update({ status: 'running' })
      .eq('id', r.renderId)
      .select('id');
    expect(upd.data ?? []).toEqual([]);
    expect((await renderRow(r.renderId))!.status).toBe('pending');
  });

  it('a failed render job fails its render uncharged; Retry puts the same row back to pending with a new job', async () => {
    const r = await requestRender(db(sFast), {
      projectId: pA,
      tier: 'fast',
      inputs: { preset: 'Golden' },
    });
    if (!r.ok) throw new Error(r.code);
    expect(await retryRender(db(sFast), r.renderId)).toEqual({
      ok: false,
      code: 'render_not_failed',
    });

    // The runner fails the job (here through the same functions the runner calls).
    const jobs = createJobsDbClient();
    const runId = randomUUID();
    await harnessSql()`update public.job set status = 'running', run_id = ${runId}::uuid,
      lease_expires_at = now() + interval '5 minutes', attempts = 1 where id = ${r.jobId}::uuid`;
    const failed = await jobs.rpc('job_fail', {
      p_job_id: r.jobId,
      p_run_id: runId,
      p_error: 'render_provider_missing',
      p_retry_after_ms: null,
    } as never);
    expect(failed.error).toBeNull();
    const after = await renderRow(r.renderId);
    expect(after).toMatchObject({
      status: 'failed',
      error_text: 'render_provider_missing',
      cost_usd: null,
    });

    // Another company cannot retry it; a member without the tier's switch cannot either.
    expect(await retryRender(db(sOther), r.renderId)).toEqual({
      ok: false,
      code: 'render_not_found',
    });
    expect(await retryRender(db(sNone), r.renderId)).toEqual({
      ok: false,
      code: 'permission_denied',
    });

    const again = await retryRender(db(sFast), r.renderId);
    if (!again.ok) throw new Error(again.code);
    expect(again.renderId).toBe(r.renderId);
    expect(again.jobId).not.toBe(r.jobId);
    const back = await renderRow(r.renderId);
    expect(back).toMatchObject({
      status: 'pending',
      error_text: null,
      job_id: again.jobId,
      model_version_id: r.modelVersionId,
      inputs: { preset: 'Golden' },
      render_no: after!.render_no,
    });
  });

  it('a render requested unqueued waits pending with no job until queueRender, after its inputs are uploaded', async () => {
    const r = await requestRender(db(sFast), { projectId: pA, tier: 'fast', queue: false });
    if (!r.ok) throw new Error(r.code);
    expect(r.jobId).toBeNull();
    expect(await renderRow(r.renderId)).toMatchObject({ status: 'pending', job_id: null });
    const [n] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.job where payload ->> 'renderId' = ${r.renderId}`;
    expect(n!.n).toBe(0);

    expect(await queueRender(db(sOther), r.renderId)).toEqual({
      ok: false,
      code: 'render_not_found',
    });
    expect(await queueRender(db(sNone), r.renderId)).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    const q = await queueRender(db(sFast), r.renderId);
    if (!q.ok) throw new Error(q.code);
    expect(await renderRow(r.renderId)).toMatchObject({ status: 'pending', job_id: q.jobId });
    const [job] = await harnessSql()<{ kind: string; payload: unknown }[]>`
      select kind, payload from public.job where id = ${q.jobId}::uuid`;
    expect(job).toEqual({ kind: 'render', payload: { renderId: r.renderId } });
    // Queued once only.
    expect(await queueRender(db(sFast), r.renderId)).toEqual({
      ok: false,
      code: 'render_already_queued',
    });
  });

  it('a failed render can never carry a cost', async () => {
    const r = await requestRender(db(sFast), { projectId: pA, tier: 'fast' });
    if (!r.ok) throw new Error(r.code);
    await expect(
      harnessSql()`update public.render set status = 'failed', cost_usd = 0.04 where id = ${r.renderId}::uuid`,
    ).rejects.toThrow(/render_failed_free/);
  });

  it('the version cleanup never deletes a version a render points at', async () => {
    const [t] = [await createTenant()];
    const [p] = await createProjects(t, 1);
    const sql = harnessSql();
    const old = new Date('2026-01-01T00:00:00Z');
    const shown = new Date('2026-01-02T00:00:00Z');
    const seed = async () =>
      (
        await sql<{ id: string }[]>`
          insert into public.model_version (project_id, tenant_id, model_json, schema_version, created_at, cleanup_shown_at)
          values (${p!}::uuid, ${t}::uuid, '{"objects":[]}'::jsonb, 1, ${old}, ${shown}) returning id`
      )[0]!.id;
    const kept = await seed();
    const control = await seed();
    await sql`insert into public.render (tenant_id, project_id, model_version_id, tier, render_no)
      values (${t}::uuid, ${p!}::uuid, ${kept}::uuid, 'fast', 1)`;
    const dry = await runVersionCleanupWith(createJobsDbClient(), t, '2026-12-01T00:00:00Z', true);
    expect(dry.deleted).toEqual([control]);
    await runVersionCleanupWith(createJobsDbClient(), t, '2026-12-01T00:00:00Z', false);
    const left = await sql<
      { id: string }[]
    >`select id from public.model_version where project_id = ${p!}::uuid`;
    expect(left.map((v) => v.id)).toEqual([kept]);
  });

  it('a render comment is by a user or a client, never both', async () => {
    const r = await requestRender(db(sFast), { projectId: pA, tier: 'fast' });
    if (!r.ok) throw new Error(r.code);
    const sql = harnessSql();
    await expect(
      sql`insert into public.render_comment (tenant_id, project_id, render_id, pin_xy, kind, author_user_id, client_name, text)
        values (${tA}::uuid, ${pA}::uuid, ${r.renderId}::uuid, '{0.5,0.5}', 'client', ${fast.appUserId}::uuid, 'Pat', 'Both')`,
    ).rejects.toThrow(/render_comment_author/);
    await expect(
      sql`insert into public.render_comment (tenant_id, project_id, render_id, pin_xy, kind, client_name, text)
        values (${tA}::uuid, ${pA}::uuid, ${r.renderId}::uuid, '{0.5,0.5}', 'internal', 'Pat', 'Client on internal')`,
    ).rejects.toThrow(/render_comment_author/);
    await sql`insert into public.render_comment (tenant_id, project_id, render_id, pin_xy, kind, author_user_id, text)
      values (${tA}::uuid, ${pA}::uuid, ${r.renderId}::uuid, '{0.5,0.5}', 'internal', ${fast.appUserId}::uuid, 'Staff pin')`;
    // Deleting the render removes its comments.
    await sql`delete from public.render where id = ${r.renderId}::uuid`;
    const [n] = await sql<{ n: number }[]>`
      select count(*)::int as n from public.render_comment where render_id = ${r.renderId}::uuid`;
    expect(n!.n).toBe(0);
  });
});
