// EZD-1110 (AC-EZD-1110-1 "A finished photoreal render sends an in-app and email notification."; S08 States "Render
// finished: notification (in-app and email for photoreal); row status Needs review"; S08 Events emitted
// "render.completed", "render.failed", "Notification photoreal render finished"; vault/build/assumptions/EZD-1110.md
// Settled "Who is notified, for which tier": the requester only, Photoreal only, in-app and email per each person's
// settings (Q-0393); Settled "Review pill": a Needs review render opens a render_approval review item;
// 20261208130000_render_finished.sql). The render job runs in-process with a stub provider and the stub email transport
// (CLAUDE.md rule 5); the email title is the catalog's "Photoreal render finished".
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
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
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { waitForStorageReady } from '../../../test-harness/storage/storage-state';
import type { Database } from '../db/database.types';
import { clearStubOutbox, readStubOutbox } from '../email/test-harness/stub-transport';
import { runJobs } from '../jobs/runner';
import type { RenderImage } from './generate';
import { requestRender } from './renders';

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../errors/report', () => ({
  reportError: vi.fn(async () => undefined),
  reportJobFailure: vi.fn(async () => undefined),
}));

const stub = vi.hoisted(() => ({ next: null as null | (() => Promise<RenderImage>) }));
vi.mock('./generate', () => ({
  generateRenderImage: async () => {
    if (!stub.next) throw new Error('no stub image');
    return stub.next();
  },
}));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

async function png(): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width: 800, height: 600, channels: 3, background: { r: 200, g: 180, b: 150 } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

describe('EZD-1110 render finished notification', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let tB = '';
  let pA = '';
  let pB = '';
  let requester: Member;
  let other: Member;
  let quiet: Member;
  let sRequester: Session;
  let sOther: Session;
  let sQuiet: Session;
  let sB: Session;

  const notifications = async (userId: string) =>
    harnessSql()<{ id: string; kind: string; link: string; in_app: boolean; payload: unknown }[]>`
      select id, kind, link, in_app, payload from public.notification
      where user_id = ${userId}::uuid and project_id = ${pA}::uuid order by created_at`;

  const emailJobs = async (notificationId: string) =>
    harnessSql()<{ id: string }[]>`
      select id from public.job
      where kind = 'notification_email' and payload ->> 'notificationId' = ${notificationId}`;

  const reviewItems = async (renderId: string) =>
    harnessSql()<{ source: string; resolved_at: string | null }[]>`
      select source, resolved_at from public.review_item
      where project_id = ${pA}::uuid and source_ref = ${renderId}`;

  const events = async (renderId: string) =>
    harnessSql()<
      { action: string; object_type: string; object_id: string; details: Record<string, unknown> }[]
    >`
      select action, object_type, object_id, details from public.event_log
      where tenant_id = ${tA}::uuid and details ->> 'renderId' = ${renderId} order by at, id`;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    [pB] = await createProjects(tB, 1);
    requester = await createMember({ tenantId: tA, scope: 'all' });
    other = await createMember({ tenantId: tA, scope: 'all' });
    quiet = await createMember({ tenantId: tA, scope: 'listed', listed: [pA!] });
    const keys = [
      'view_projects',
      'run_fast_renders',
      'run_standard_renders',
      'run_photoreal_renders',
    ] as const;
    for (const m of [requester, other, quiet]) await setPermissions(tA, m.membershipId, [...keys]);
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, b.membershipId, ['view_projects']);
    sRequester = await signIn(requester.email);
    sOther = await signIn(other.email);
    sQuiet = await signIn(quiet.email);
    sB = await signIn(b.email);
    // Q-0393: this person turned the kind's Email switch off; in-app stays on.
    await harnessSql()`
      insert into public.notification_setting (tenant_id, user_id, kind, in_app, email)
      values (${tA}::uuid, ${quiet.appUserId}::uuid, 'render_finished', true, false)`;
    await waitForStorageReady({ withinMs: 5000 });
  }, 120000);

  beforeEach(() => {
    stub.next = null;
    clearStubOutbox();
  });

  afterAll(async () => {
    try {
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'renders' and name like ${tA + '/%'}`;
      if (rows.length > 0)
        await adminDb()
          .storage.from('renders')
          .remove(rows.map((r) => r.name));
      await harnessSql()`delete from public.job where tenant_id = any(${[tA, tB]}::uuid[])`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  async function finish(s: Session, tier: 'fast' | 'standard' | 'photoreal'): Promise<string> {
    const r = await requestRender(db(s), { projectId: pA, tier, style: 'Daylight', inputs: {} });
    if (!r.ok) throw new Error(r.code);
    stub.next = async () => ({ bytes: await png(), contentType: 'image/png', costUsd: 0.14 });
    await runJobs({ onlyTenantId: tA });
    const [row] = await harnessSql()<{ status: string }[]>`
      select status from public.render where id = ${r.renderId}::uuid`;
    expect(row!.status).toBe('needs_review');
    return r.renderId;
  }

  it('AC-EZD-1110-1 a finished photoreal render sends the requester an in-app and an email notification', async () => {
    const before = (await notifications(requester.appUserId)).length;
    const renderId = await finish(sRequester, 'photoreal');

    const rows = (await notifications(requester.appUserId)).slice(before);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: 'render_finished',
      in_app: true,
      payload: {},
      link: `/projects/${pA}`,
    });
    // The in-app list: the requester's own session reads it through RLS.
    const listed = await db(sRequester)
      .from('notification')
      .select('id, kind')
      .eq('id', rows[0]!.id);
    expect(listed.error).toBeNull();
    expect(listed.data).toEqual([{ id: rows[0]!.id, kind: 'render_finished' }]);

    // The email: the notification_email job ran in the same runJobs pass (or the next) through the stub transport.
    await runJobs({ onlyTenantId: tA });
    const mail = readStubOutbox().filter((m) => m.to === requester.email);
    expect(mail).toHaveLength(1);
    expect(mail[0]!.subject).toBe('Photoreal render finished');

    // Only the requester: another member of the same project gets nothing.
    expect(
      (await notifications(other.appUserId)).filter((n) => n.kind === 'render_finished'),
    ).toEqual([]);
    expect(readStubOutbox().filter((m) => m.to === other.email)).toEqual([]);

    // Settled "Review pill": the render opens one render_approval review item.
    expect(await reviewItems(renderId)).toEqual([{ source: 'render_approval', resolved_at: null }]);
    // S08 Events emitted: render.completed on the project, written by the system.
    const ev = await events(renderId);
    expect(ev.map((e) => [e.action, e.object_type, e.object_id])).toEqual([
      ['render.completed', 'project', pA],
    ]);
    expect(ev[0]!.details).toMatchObject({ renderId, tier: 'photoreal' });
  });

  it('Fast and Standard renders notify nobody but still open a review item', async () => {
    const before = (await notifications(other.appUserId)).length;
    const fast = await finish(sOther, 'fast');
    const standard = await finish(sOther, 'standard');
    await runJobs({ onlyTenantId: tA });
    expect((await notifications(other.appUserId)).length).toBe(before);
    expect(readStubOutbox().filter((m) => m.to === other.email)).toEqual([]);
    expect(await reviewItems(fast)).toEqual([{ source: 'render_approval', resolved_at: null }]);
    expect(await reviewItems(standard)).toEqual([{ source: 'render_approval', resolved_at: null }]);
  });

  it('Q-0393 Email switched off: the in-app notification is stored, no email job is queued and nothing is sent', async () => {
    await finish(sQuiet, 'photoreal');
    const rows = await notifications(quiet.appUserId);
    expect(rows.map((r) => [r.kind, r.in_app])).toEqual([['render_finished', true]]);
    expect(await emailJobs(rows[0]!.id)).toEqual([]);
    await runJobs({ onlyTenantId: tA });
    expect(readStubOutbox().filter((m) => m.to === quiet.email)).toEqual([]);
  });

  it('a failed render notifies nobody, opens no review item and writes render.failed', async () => {
    const r = await requestRender(db(sRequester), {
      projectId: pA,
      tier: 'photoreal',
      style: 'Daylight',
      inputs: {},
    });
    if (!r.ok) throw new Error(r.code);
    const before = (await notifications(requester.appUserId)).length;
    stub.next = async () => {
      throw new Error('provider down');
    };
    await runJobs({ onlyTenantId: tA });
    const [row] = await harnessSql()<{ status: string }[]>`
      select status from public.render where id = ${r.renderId}::uuid`;
    expect(row!.status).toBe('failed');
    expect((await notifications(requester.appUserId)).length).toBe(before);
    expect(await reviewItems(r.renderId)).toEqual([]);
    expect((await events(r.renderId)).map((e) => e.action)).toEqual(['render.failed']);
  });

  it('CLAUDE.md rule 4: the other company reads none of the notifications or review items', async () => {
    const n = await db(sB).from('notification').select('id').eq('project_id', pA);
    expect(n.error).toBeNull();
    expect(n.data).toEqual([]);
    const items = await db(sB).from('review_item').select('id').eq('project_id', pA);
    expect(items.error).toBeNull();
    expect(items.data).toEqual([]);
    const [mine] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.review_item where project_id = ${pA}::uuid`;
    expect(mine!.n).toBeGreaterThan(0);
    void pB;
  });
});
