// EZD-1115 (AC-EZD-1115-1 "Editing an object outside the camera view leaves the render unchanged"; AC-EZD-1115-2 "a save
// with 50 renders in the project adds no work to the save call"; 07 model.saved; S08b Controls "Model changed choice";
// vault/build/assumptions/EZD-1115.md Settled rows; CLAUDE.md rule 4). On the local stack:
// - a save goes through public.save_objects as a route does; the sweep (public.sweep_render_checks) queues one
//   render_check job for the project, and the job (the registered handler) flags only renders whose
//   visible_object_ids hold a saved object, opens a render_model_changed review item and writes render.model_changed;
// - Keep as-is clears the flag and is not undone by the next sweep; Mark outdated sets outdated; Hide from client until
//   re-rendered sets hidden and Mark client-ready stays refused; each choice closes the review item;
// - the choice needs Mark client-ready and is refused for another company's render;
// - visible_object_ids keep only the project's own objects;
// - a save with 50 approved renders in the project touches no render and queues no job.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { expectSafeToRunTwice } from '../../../test-harness/jobs/run-twice';
import { setPermissions } from '../../../test-harness/permissions/grant';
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
import type { Database } from '../db/database.types';
import { getHandlers } from '../jobs/handlers';
import { setRenderApproval } from './approval';
import { setRenderModelChange, sweepRenderChecksWith } from './model-change';

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const service = () => adminDb() as unknown as SupabaseClient<Database>;

describe('EZD-1115 Model changed detection', () => {
  let release: () => Promise<void> = async () => {};
  let tA = '';
  let tB = '';
  let pA = '';
  let pB = '';
  let pMany = '';
  let floorA = '';
  let floorMany = '';
  let sEditor: Session;
  let sReady: Session;
  let sApprover: Session;
  let sB: Session;
  const versionOf = new Map<string, string>();
  const noOf = new Map<string, number>();

  const wall = (floor: string, id: string, baseSeq: number, n: number) => ({
    id,
    base_seq: baseSeq,
    deleted: false,
    type: 'wall',
    schema_version: 1,
    data: { n, level: floor },
  });

  async function save(project: string, changes: unknown[]): Promise<void> {
    const r = await sEditor.serverDb.rpc('save_objects', {
      p_project: project,
      p_lock_epoch: 0,
      p_changes: changes,
    });
    expect(r.error).toBeNull();
    expect((r.data as { status: string }).status).toBe('saved');
  }

  const seqOf = async (project: string, id: string): Promise<number> => {
    const [r] = await harnessSql()<{ updated_seq: number }[]>`
      select updated_seq from public.model_object where project_id = ${project}::uuid and object_id = ${id}::uuid`;
    return r?.updated_seq ?? 0;
  };

  async function edit(project: string, floor: string, id: string, n: number): Promise<void> {
    await save(project, [wall(floor, id, await seqOf(project, id), n)]);
  }

  async function insertRender(
    tenant: string,
    project: string,
    status: string,
    visible: string[],
  ): Promise<string> {
    const id = randomUUID();
    const dir = `${tenant}/${project}/${id}`;
    const no = (noOf.get(project) ?? 0) + 1;
    noOf.set(project, no);
    await harnessSql()`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, status, output_path,
        preview_path, thumb_path, visible_object_ids)
      values (${id}::uuid, ${tenant}::uuid, ${project}::uuid, ${versionOf.get(project)!}::uuid, 'photoreal', ${no},
        ${status}, ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`}, ${visible}::uuid[])`;
    return id;
  }

  const render = async (id: string) => {
    const [r] = await harnessSql()<
      { status: string; model_changed: boolean; visible_object_ids: string[]; updated_at: Date }[]
    >`select status, model_changed, visible_object_ids, updated_at from public.render where id = ${id}::uuid`;
    return r!;
  };

  const openItems = async (id: string): Promise<number> => {
    const [r] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.review_item
      where source = 'render_model_changed' and source_ref = ${id} and resolved_at is null`;
    return r!.n;
  };

  const events = async (tenant: string, id: string): Promise<string[]> => {
    const rows = await harnessSql()<{ action: string }[]>`
      select action from public.event_log
      where tenant_id = ${tenant}::uuid and details ->> 'renderId' = ${id} and action like 'render.%'
      order by at, id`;
    return rows.map((r) => r.action);
  };

  const checkJobs = async (project: string) =>
    harnessSql()<{ id: string; status: string; payload: { projectId: string } }[]>`
      select id, status, payload from public.job where kind = 'render_check' and project_id = ${project}::uuid
      order by created_at`;

  // The sweep, then each queued job of the project run by its registered handler, as the runner would (and marked
  // done). render_check jobs this file's sweep queued for any other project are closed too, so no due job is left.
  async function sweepAndRun(project: string, tenant: string): Promise<number> {
    const queued = await sweepRenderChecksWith(service());
    const handler = getHandlers().render_check!;
    for (const j of (await checkJobs(project)).filter((x) => x.status === 'queued')) {
      await handler.run({
        job: { id: j.id, tenant_id: tenant, project_id: project, kind: 'render_check', attempts: 1 },
        payload: handler.payload.parse(j.payload),
        state: null,
      } as never);
      await harnessSql()`update public.job set status = 'done' where id = ${j.id}::uuid`;
    }
    await harnessSql()`
      update public.job set status = 'done' where kind = 'render_check' and status = 'queued'`;
    return queued;
  }

  async function version(tenant: string, project: string): Promise<void> {
    const [v] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${project}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    versionOf.set(project, v!.id);
  }

  const floorOf = async (project: string): Promise<string> => {
    const [f] = await harnessSql()<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${project}::uuid and type = 'floor'`;
    return f!.object_id;
  };

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pA, pMany] = await createProjects(tA, 2);
    [pB] = await createProjects(tB, 1);
    const editor = await createMember({ tenantId: tA, scope: 'all' });
    const ready = await createMember({ tenantId: tA, scope: 'all' });
    const approver = await createMember({ tenantId: tA, scope: 'all' });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tA, editor.membershipId, ['view_projects', 'edit_model']);
    await setPermissions(tA, ready.membershipId, ['view_projects', 'mark_client_ready']);
    await setPermissions(tA, approver.membershipId, ['view_projects', 'approve_renders']);
    await setPermissions(tB, b.membershipId, ['view_projects', 'mark_client_ready']);
    sEditor = await signIn(editor.email);
    sReady = await signIn(ready.email);
    sApprover = await signIn(approver.email);
    sB = await signIn(b.email);
    floorA = await floorOf(pA);
    floorMany = await floorOf(pMany);
    await version(tA, pA);
    await version(tA, pMany);
    await version(tB, pB);
  });

  afterAll(async () => {
    await harnessSql()`update public.job set status = 'done' where kind = 'render_check' and status = 'queued'`;
    await release();
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-1115-1 editing an object outside the camera view leaves the render unchanged @smoke', async () => {
    const inView = randomUUID();
    const outside = randomUUID();
    await save(pA, [wall(floorA, inView, 0, 1), wall(floorA, outside, 0, 1)]);
    const r = await insertRender(tA, pA, 'approved', [inView]);

    await edit(pA, floorA, outside, 2);
    expect(await sweepAndRun(pA, tA)).toBeGreaterThanOrEqual(1);
    expect(await render(r)).toMatchObject({ status: 'approved', model_changed: false });
    expect(await openItems(r)).toBe(0);
    expect(await events(tA, r)).toEqual([]);

    // The object in view: the render is flagged, with its review item and event.
    await edit(pA, floorA, inView, 2);
    await sweepAndRun(pA, tA);
    expect(await render(r)).toMatchObject({ status: 'approved', model_changed: true });
    expect(await openItems(r)).toBe(1);
    expect(await events(tA, r)).toEqual(['render.model_changed']);
  });

  it('only approved and client-ready renders are checked; a deleted object in view counts', async () => {
    const a = randomUUID();
    await save(pA, [wall(floorA, a, 0, 1)]);
    const review = await insertRender(tA, pA, 'needs_review', [a]);
    const rejected = await insertRender(tA, pA, 'rejected', [a]);
    const ready = await insertRender(tA, pA, 'client_ready', [a]);
    await save(pA, [{ id: a, base_seq: await seqOf(pA, a), deleted: true }]);
    await sweepAndRun(pA, tA);
    expect((await render(review)).model_changed).toBe(false);
    expect((await render(rejected)).model_changed).toBe(false);
    expect(await render(ready)).toMatchObject({ status: 'client_ready', model_changed: true });
  });

  it('a project with no new save after the check queues no job', async () => {
    const a = randomUUID();
    await save(pA, [wall(floorA, a, 0, 1)]);
    await insertRender(tA, pA, 'approved', [a]);
    await sweepAndRun(pA, tA);
    const before = (await checkJobs(pA)).length;
    await sweepAndRun(pA, tA);
    expect((await checkJobs(pA)).length).toBe(before);
  });

  it('Keep as-is clears the flag and closes the item; the next sweep does not flag it again, a later edit does', async () => {
    const a = randomUUID();
    await save(pA, [wall(floorA, a, 0, 1)]);
    const r = await insertRender(tA, pA, 'approved', [a]);
    await edit(pA, floorA, a, 2);
    await sweepAndRun(pA, tA);
    expect((await render(r)).model_changed).toBe(true);

    // Mark client-ready is refused while the choice is pending (S08b Controls Mark client-ready).
    expect(await setRenderApproval(db(sReady), r, 'client_ready')).toEqual({
      ok: false,
      code: 'render_model_changed',
    });
    expect(await setRenderModelChange(db(sReady), r, 'keep')).toEqual({
      ok: true,
      status: 'approved',
      modelChanged: false,
    });
    expect(await openItems(r)).toBe(0);
    await sweepAndRun(pA, tA);
    expect((await render(r)).model_changed).toBe(false);
    expect(await setRenderApproval(db(sReady), r, 'client_ready')).toMatchObject({
      ok: true,
      status: 'client_ready',
    });

    await edit(pA, floorA, a, 3);
    await sweepAndRun(pA, tA);
    expect(await render(r)).toMatchObject({ status: 'client_ready', model_changed: true });
    expect(await openItems(r)).toBe(1);
  });

  it('Mark outdated sets outdated, clears the flag, closes the item and writes render.outdated', async () => {
    const a = randomUUID();
    await save(pA, [wall(floorA, a, 0, 1)]);
    const r = await insertRender(tA, pA, 'client_ready', [a]);
    await edit(pA, floorA, a, 2);
    await sweepAndRun(pA, tA);
    expect(await setRenderModelChange(db(sReady), r, 'outdated')).toEqual({
      ok: true,
      status: 'outdated',
      modelChanged: false,
    });
    expect(await openItems(r)).toBe(0);
    expect(await events(tA, r)).toEqual(['render.model_changed', 'render.outdated']);
    // No pending choice any more.
    expect(await setRenderModelChange(db(sReady), r, 'keep')).toEqual({
      ok: false,
      code: 'render_status_move',
    });
  });

  it('Hide from client until re-rendered sets hidden, closes the item, and Mark client-ready stays refused', async () => {
    const a = randomUUID();
    await save(pA, [wall(floorA, a, 0, 1)]);
    const r = await insertRender(tA, pA, 'client_ready', [a]);
    await edit(pA, floorA, a, 2);
    await sweepAndRun(pA, tA);
    expect(await setRenderModelChange(db(sReady), r, 'hide')).toEqual({
      ok: true,
      status: 'hidden',
      modelChanged: true,
    });
    expect(await openItems(r)).toBe(0);
    expect(await events(tA, r)).toEqual(['render.model_changed', 'render.hidden_from_client']);
    expect(await setRenderApproval(db(sReady), r, 'client_ready')).toEqual({
      ok: false,
      code: 'render_model_changed',
    });
  });

  it('a render with no pending choice is refused; the choice needs Mark client-ready', async () => {
    const a = randomUUID();
    await save(pA, [wall(floorA, a, 0, 1)]);
    const clean = await insertRender(tA, pA, 'approved', [a]);
    expect(await setRenderModelChange(db(sReady), clean, 'keep')).toEqual({
      ok: false,
      code: 'render_status_move',
    });
    await edit(pA, floorA, a, 2);
    await sweepAndRun(pA, tA);
    expect(await setRenderModelChange(db(sApprover), clean, 'keep')).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    expect((await render(clean)).model_changed).toBe(true);
  });

  it('one company cannot read or change another company’s render (CLAUDE.md rule 4)', async () => {
    const a = randomUUID();
    await save(pA, [wall(floorA, a, 0, 1)]);
    const r = await insertRender(tA, pA, 'approved', [a]);
    await edit(pA, floorA, a, 2);
    await sweepAndRun(pA, tA);
    const before = await render(r);
    expect(await setRenderModelChange(db(sB), r, 'keep')).toEqual({ ok: false, code: 'render_not_found' });
    expect(await setRenderModelChange(db(sB), r, 'outdated')).toEqual({ ok: false, code: 'render_not_found' });
    const read = await sB.serverDb.from('render').select('id, model_changed').eq('id', r);
    expect(read.data ?? []).toEqual([]);
    expect(await render(r)).toEqual(before);
    // The job and the sweep are the runner's only: a member cannot call them.
    expect((await sB.serverDb.rpc('run_render_check', { p_tenant: tA, p_project: pA })).error).not.toBeNull();
    expect((await sB.serverDb.rpc('sweep_render_checks')).error).not.toBeNull();
    expect((await sEditor.serverDb.rpc('sweep_render_checks')).error).not.toBeNull();
  });

  it('visible_object_ids keep only the project’s own objects', async () => {
    const a = randomUUID();
    const b = randomUUID();
    await save(pA, [wall(floorA, a, 0, 1)]);
    const [other] = await harnessSql()<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${pB}::uuid limit 1`;
    const r = await insertRender(tA, pA, 'approved', [a, b, other!.object_id]);
    expect((await render(r)).visible_object_ids).toEqual([a]);
  });

  it('render_check is safe to run twice', async () => {
    const a = randomUUID();
    await save(pA, [wall(floorA, a, 0, 1)]);
    await insertRender(tA, pA, 'approved', [a]);
    await edit(pA, floorA, a, 2);
    await expectSafeToRunTwice('render_check', {
      payload: { projectId: pA },
      job: { tenant_id: tA, project_id: pA },
    });
  });

  it('AC-EZD-1115-2 a save with 50 renders in the project touches no render and queues no job', async () => {
    const ids = Array.from({ length: 50 }, () => randomUUID());
    await save(pMany, ids.map((id) => wall(floorMany, id, 0, 1)));
    const renders: string[] = [];
    for (const id of ids) renders.push(await insertRender(tA, pMany, 'approved', [id]));
    const before = await harnessSql()<{ id: string; updated_at: Date; model_changed: boolean }[]>`
      select id, updated_at, model_changed from public.render where project_id = ${pMany}::uuid order by id`;
    const jobsBefore = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.job where project_id = ${pMany}::uuid`;

    await save(
      pMany,
      await Promise.all(ids.map(async (id) => wall(floorMany, id, await seqOf(pMany, id), 2))),
    );

    const after = await harnessSql()<{ id: string; updated_at: Date; model_changed: boolean }[]>`
      select id, updated_at, model_changed from public.render where project_id = ${pMany}::uuid order by id`;
    const jobsAfter = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.job where project_id = ${pMany}::uuid`;
    expect(after).toEqual(before);
    expect(jobsAfter[0]!.n).toBe(jobsBefore[0]!.n);

    // The background check then flags all 50.
    await sweepAndRun(pMany, tA);
    const [flagged] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.render where project_id = ${pMany}::uuid and model_changed`;
    expect(flagged!.n).toBe(50);
    expect(renders).toHaveLength(50);
  });
});
