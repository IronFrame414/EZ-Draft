// EZD-1114 (AC-EZD-1114-1 "An approved but not client-ready render is not returned by the client-visible render query
// used by EZD-1203."; S08b Controls Approve, Mark client-ready, Reject, Hide from client; S08b Permissions; S08b Events
// emitted; vault/build/assumptions/EZD-1114.md Settled "Status moves", "Client-visible query"; CLAUDE.md rule 4). On the
// local stack with members' sessions:
// - the client-visible query answers client-ready renders only, with no cost field;
// - public.set_render_approval makes the Settled moves only, sets approved_by/at and client_ready_by/at, resolves the
//   render_approval review item on Approve and Reject, writes the four events, refuses Mark client-ready while the model
//   changed badge is set, and refuses a member without the action's switch and another company's render.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { waitForStorageReady } from '../../../test-harness/storage/storage-state';
import type { Database } from '../db/database.types';
import { setRenderApproval } from './approval';
import { listClientRenders } from './client-renders';
import { readRenderView } from './view';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

describe('EZD-1114 two-step approval', () => {
  let tA = '';
  let tB = '';
  let pA = '';
  let sBoth: Session;
  let sApprover: Session;
  let sReady: Session;
  let sViewer: Session;
  let sB: Session;
  let appUserBoth = '';
  let bothName = '';
  let versionId = '';
  let no = 0;

  async function insertRender(status: string, o: { modelChanged?: boolean } = {}): Promise<string> {
    const id = randomUUID();
    const dir = `${tA}/${pA}/${id}`;
    no += 1;
    await harnessSql()`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, status, output_path,
        preview_path, thumb_path, cost_usd, model_changed)
      values (${id}::uuid, ${tA}::uuid, ${pA}::uuid, ${versionId}::uuid, 'photoreal', ${no}, ${status},
        ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`}, 0.14, ${o.modelChanged ?? false})`;
    return id;
  }

  const row = async (id: string) => {
    const [r] = await harnessSql()<
      {
        status: string;
        approved_by: string | null;
        approved_at: Date | null;
        client_ready_by: string | null;
        client_ready_at: Date | null;
      }[]
    >`select status, approved_by, approved_at, client_ready_by, client_ready_at from public.render where id = ${id}::uuid`;
    return r!;
  };

  const openReview = async (id: string): Promise<number> => {
    const [r] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.review_item
      where project_id = ${pA}::uuid and source = 'render_approval' and source_ref = ${id} and resolved_at is null`;
    return r!.n;
  };

  const events = async (id: string): Promise<string[]> => {
    const rows = await harnessSql()<{ action: string }[]>`
      select action from public.event_log
      where tenant_id = ${tA}::uuid and details ->> 'renderId' = ${id} and action like 'render.%'
        and action <> 'render.completed'
      order by at, id`;
    return rows.map((r) => r.action);
  };

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    await createProjects(tB, 1);
    const both = await createMember({ tenantId: tA, scope: 'all' });
    const approver = await createMember({ tenantId: tA, scope: 'all' });
    const ready = await createMember({ tenantId: tA, scope: 'all' });
    const viewer = await createMember({ tenantId: tA, scope: 'all' });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tA, both.membershipId, ['view_projects', 'approve_renders', 'mark_client_ready']);
    await setPermissions(tA, approver.membershipId, ['view_projects', 'approve_renders']);
    await setPermissions(tA, ready.membershipId, ['view_projects', 'mark_client_ready']);
    await setPermissions(tA, viewer.membershipId, ['view_projects']);
    await setPermissions(tB, b.membershipId, ['view_projects', 'approve_renders', 'mark_client_ready']);
    sBoth = await signIn(both.email);
    sApprover = await signIn(approver.email);
    sReady = await signIn(ready.email);
    sViewer = await signIn(viewer.email);
    sB = await signIn(b.email);
    appUserBoth = both.appUserId;
    bothName = 'Avery Approver';
    await harnessSql()`update public.app_user set name = ${bothName} where id = ${appUserBoth}::uuid`;
    const [v] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${pA}::uuid, ${tA}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    versionId = v!.id;
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-1114-1 an approved but not client-ready render is not returned by the client-visible query @smoke', async () => {
    const approved = await insertRender('needs_review');
    expect(await setRenderApproval(db(sBoth), approved, 'approve')).toMatchObject({ ok: true, status: 'approved' });
    const ready = await insertRender('needs_review');
    expect(await setRenderApproval(db(sBoth), ready, 'approve')).toMatchObject({ ok: true, status: 'approved' });
    expect(await setRenderApproval(db(sBoth), ready, 'client_ready')).toMatchObject({ ok: true, status: 'client_ready' });
    const review = await insertRender('needs_review');
    const rejected = await insertRender('rejected');
    const hidden = await insertRender('hidden');
    const outdated = await insertRender('outdated');

    const shown = await listClientRenders(db(sBoth), pA);
    const ids = shown.map((r) => r.id);
    expect(ids).toContain(ready);
    for (const id of [approved, review, rejected, hidden, outdated]) expect(ids).not.toContain(id);
    // Client-ready only, never a cost field (13b R2).
    for (const r of shown) {
      expect(r).not.toHaveProperty('costUsd');
      expect(r).not.toHaveProperty('cost_usd');
    }
  });

  it('Approve then Mark client-ready sets who and when, resolves the review item and writes the events', async () => {
    const id = await insertRender('needs_review');
    expect(await openReview(id)).toBe(1);
    const step1 = await setRenderApproval(db(sBoth), id, 'approve');
    expect(step1).toMatchObject({ ok: true, status: 'approved', clientReadyAt: null, clientReadyBy: null });
    expect(step1.ok && step1.approvedBy).toBe(bothName);
    expect(step1.ok && step1.approvedAt).not.toBeNull();
    let r = await row(id);
    expect(r.approved_by).toBe(appUserBoth);
    expect(r.approved_at).not.toBeNull();
    expect(r.client_ready_by).toBeNull();
    expect(await openReview(id)).toBe(0);

    const step2 = await setRenderApproval(db(sBoth), id, 'client_ready');
    expect(step2).toMatchObject({ ok: true, status: 'client_ready', approvedBy: bothName, clientReadyBy: bothName });
    r = await row(id);
    expect(r.client_ready_by).toBe(appUserBoth);
    expect(r.client_ready_at).not.toBeNull();

    // S08b Data shown "Approval status (approved by, client-ready by)": the Render view reads both steps' people.
    await waitForStorageReady({ withinMs: 5000 });
    const view = await readRenderView(db(sBoth), pA, id, { canSeeCosts: false });
    expect(view?.approval).toMatchObject({ approvedBy: bothName, clientReadyBy: bothName });
    expect(view?.approval?.approvedAt).not.toBeNull();
    expect(view?.approval?.clientReadyAt).not.toBeNull();

    // Client-ready <-> Hidden.
    expect(await setRenderApproval(db(sBoth), id, 'hide')).toMatchObject({ ok: true, status: 'hidden' });
    expect(await setRenderApproval(db(sBoth), id, 'client_ready')).toMatchObject({ ok: true, status: 'client_ready' });
    expect(await events(id)).toEqual([
      'render.approved',
      'render.client_ready',
      'render.hidden_from_client',
      'render.client_ready',
    ]);
  });

  it('Reject resolves the review item and is final for that version', async () => {
    const id = await insertRender('needs_review');
    expect(await setRenderApproval(db(sApprover), id, 'reject')).toMatchObject({ ok: true, status: 'rejected' });
    expect(await openReview(id)).toBe(0);
    expect(await events(id)).toEqual(['render.rejected']);
    for (const action of ['approve', 'reject', 'client_ready', 'hide'] as const) {
      expect(await setRenderApproval(db(sBoth), id, action)).toEqual({ ok: false, code: 'render_status_move' });
    }
    expect((await row(id)).status).toBe('rejected');
  });

  it('refuses moves outside the two steps', async () => {
    const review = await insertRender('needs_review');
    // Mark client-ready needs Approve first; Hide needs a client-ready render.
    expect(await setRenderApproval(db(sBoth), review, 'client_ready')).toEqual({ ok: false, code: 'render_status_move' });
    expect(await setRenderApproval(db(sBoth), review, 'hide')).toEqual({ ok: false, code: 'render_status_move' });
    const approved = await insertRender('approved');
    expect(await setRenderApproval(db(sBoth), approved, 'approve')).toEqual({ ok: false, code: 'render_status_move' });
    expect(await setRenderApproval(db(sBoth), approved, 'reject')).toEqual({ ok: false, code: 'render_status_move' });
    expect(await setRenderApproval(db(sBoth), approved, 'hide')).toEqual({ ok: false, code: 'render_status_move' });
    expect((await row(review)).status).toBe('needs_review');
    expect((await row(approved)).status).toBe('approved');
  });

  it('Mark client-ready is refused while the model changed choice is pending', async () => {
    const id = await insertRender('approved', { modelChanged: true });
    expect(await setRenderApproval(db(sBoth), id, 'client_ready')).toEqual({
      ok: false,
      code: 'render_model_changed',
    });
    expect((await row(id)).status).toBe('approved');
  });

  it('each press needs its own switch', async () => {
    const id = await insertRender('needs_review');
    // Mark client-ready alone cannot Approve or Reject; Approve renders alone cannot Mark client-ready or Hide.
    expect(await setRenderApproval(db(sReady), id, 'approve')).toEqual({ ok: false, code: 'permission_denied' });
    expect(await setRenderApproval(db(sReady), id, 'reject')).toEqual({ ok: false, code: 'permission_denied' });
    expect(await setRenderApproval(db(sViewer), id, 'approve')).toEqual({ ok: false, code: 'permission_denied' });
    expect(await setRenderApproval(db(sApprover), id, 'approve')).toMatchObject({ ok: true, status: 'approved' });
    expect(await setRenderApproval(db(sApprover), id, 'client_ready')).toEqual({ ok: false, code: 'permission_denied' });
    expect(await setRenderApproval(db(sViewer), id, 'client_ready')).toEqual({ ok: false, code: 'permission_denied' });
    expect(await setRenderApproval(db(sReady), id, 'client_ready')).toMatchObject({ ok: true, status: 'client_ready' });
    expect(await setRenderApproval(db(sApprover), id, 'hide')).toEqual({ ok: false, code: 'permission_denied' });
    expect(await setRenderApproval(db(sReady), id, 'hide')).toMatchObject({ ok: true, status: 'hidden' });
  });

  it('another company cannot read client-ready renders or move a render (CLAUDE.md rule 4)', async () => {
    const id = await insertRender('needs_review');
    for (const action of ['approve', 'reject'] as const) {
      expect(await setRenderApproval(db(sB), id, action)).toEqual({ ok: false, code: 'render_not_found' });
    }
    expect((await row(id)).status).toBe('needs_review');
    const ready = await insertRender('client_ready');
    expect(await listClientRenders(db(sB), pA)).toEqual([]);
    expect(await setRenderApproval(db(sB), ready, 'hide')).toEqual({ ok: false, code: 'render_not_found' });
    expect((await row(ready)).status).toBe('client_ready');
  });

  it('a member cannot write the render row directly (RLS has no write policy)', async () => {
    const id = await insertRender('needs_review');
    await db(sBoth).from('render').update({ status: 'client_ready' }).eq('id', id);
    expect((await row(id)).status).toBe('needs_review');
  });
});
