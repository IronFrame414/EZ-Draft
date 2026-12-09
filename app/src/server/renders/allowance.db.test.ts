// EZD-1117 (AC-EZD-1117-1 "Spending past the allowance refills it, notifies the owner, and Generate stays enabled.";
// S08 States "Allowance used up: allowance auto-refills and the owner is notified; Generate stays enabled", "Render
// failed: ... not counted against the allowance"; S08 Events emitted "render_allowance.refilled (new), with owner
// notification"; 03d render_allowance; vault/build/assumptions/EZD-1117.md Settled "When spend is charged" and its worked
// example: balance $0.04, a $0.06 render -> -$0.02 -> +$50.00 -> $49.98, one notification per owner; "Who is the owner";
// "Used this period ... Refill history"; CLAUDE.md rule 4). The render job runs in-process with a stub image (rule 5).
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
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
import { waitForStorageReady } from '../../../test-harness/storage/storage-state';
import type { Database } from '../db/database.types';
import { clearStubOutbox, readStubOutbox } from '../email/test-harness/stub-transport';
import { runJobs } from '../jobs/runner';
import { loadAllowanceLeft, loadAllowanceSummary } from './allowance';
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
    create: { width: 640, height: 480, channels: 3, background: { r: 190, g: 170, b: 140 } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

describe('EZD-1117 render allowance', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let tB = '';
  let tC = '';
  let pA = '';
  let pB = '';
  let pC = '';
  let ownerOne: Member;
  let ownerTwo: Member;
  let designer: Member;
  let sDesigner: Session;
  let sOwnerOne: Session;
  let sNoCosts: Session;
  let sB: Session;
  let sC: Session;

  const allowance = async (tenantId: string) =>
    (
      await harnessSql()<{ balance_usd: string; last_refilled_at: string }[]>`
        select balance_usd::text, last_refilled_at::text from public.render_allowance
        where tenant_id = ${tenantId}::uuid`
    )[0];

  const refilled = async (tenantId: string) =>
    harnessSql()<
      { object_type: string; object_id: string; actor: string | null; details: Record<string, unknown> }[]
    >`
      select object_type, object_id, actor_app_user_id::text as actor, details from public.event_log
      where tenant_id = ${tenantId}::uuid and action = 'render_allowance.refilled' order by at, id`;

  const refillNotices = async (userId: string) =>
    harnessSql()<{ id: string; project_id: string | null; link: string; payload: unknown; in_app: boolean }[]>`
      select id, project_id::text, link, payload, in_app from public.notification
      where user_id = ${userId}::uuid and kind = 'render_allowance_refilled' order by created_at`;

  const renderRow = async (id: string) =>
    (
      await harnessSql()<{ status: string; cost_usd: string | null; charged_at: string | null }[]>`
        select status, cost_usd::text, charged_at::text from public.render where id = ${id}::uuid`
    )[0]!;

  const setPrice = (tenantId: string, tier: string, price: string) => harnessSql()`
    insert into public.render_tier_model (tenant_id, tier, provider, model_id, output_size, cost_usd_per_render)
    values (${tenantId}::uuid, ${tier}, 'stub', 'stub-image', '2k', ${price}::numeric)
    on conflict (tenant_id, tier) do update set cost_usd_per_render = excluded.cost_usd_per_render`;

  const setAllowance = (tenantId: string, balance: string) => harnessSql()`
    insert into public.render_allowance (tenant_id, amount_usd, balance_usd, refill_amount_usd, last_refilled_at)
    values (${tenantId}::uuid, 50.00, ${balance}::numeric, 50.00, now() - interval '3 days')
    on conflict (tenant_id) do update
      set balance_usd = excluded.balance_usd, last_refilled_at = excluded.last_refilled_at`;

  async function request(s: Session, projectId: string, tier: 'fast' | 'standard' | 'photoreal') {
    const r = await requestRender(db(s), { projectId, tier, style: 'Daylight', inputs: {} });
    if (!r.ok) throw new Error(r.code);
    return r.renderId;
  }

  async function run(tenantId: string, costUsd = 0.99) {
    stub.next = async () => ({ bytes: await png(), contentType: 'image/png', costUsd });
    await runJobs({ onlyTenantId: tenantId });
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    tC = await createTenant();
    [pA] = await createProjects(tA, 1);
    [pB] = await createProjects(tB, 1);
    [pC] = await createProjects(tC, 1);
    ownerOne = await createMember({ tenantId: tA, scope: 'all' });
    ownerTwo = await createMember({ tenantId: tA, scope: 'all' });
    designer = await createMember({ tenantId: tA, scope: 'all' });
    const noCosts = await createMember({ tenantId: tA, scope: 'all' });
    // Settled "Who is the owner": users with role_preset 'owner'.
    await harnessSql()`
      update public.app_user set role_preset = 'owner'
      where id = any(${[ownerOne.appUserId, ownerTwo.appUserId]}::uuid[])`;
    await harnessSql()`
      update public.app_user set role_preset = 'designer'
      where id = any(${[designer.appUserId, noCosts.appUserId]}::uuid[])`;
    const run = ['view_projects', 'run_fast_renders', 'run_standard_renders'] as const;
    await setPermissions(tA, designer.membershipId, [...run]);
    await setPermissions(tA, ownerOne.membershipId, [...run, 'see_company_costs']);
    await setPermissions(tA, ownerTwo.membershipId, [...run, 'see_company_costs']);
    await setPermissions(tA, noCosts.membershipId, ['view_projects']);
    const b = await createMember({ tenantId: tB, scope: 'all' });
    await setPermissions(tB, b.membershipId, [...run, 'see_company_costs']);
    const c = await createMember({ tenantId: tC, scope: 'all' });
    await harnessSql()`update public.app_user set role_preset = 'owner' where id = ${c.appUserId}::uuid`;
    await setPermissions(tC, c.membershipId, [...run, 'see_company_costs']);
    sDesigner = await signIn(designer.email);
    sOwnerOne = await signIn(ownerOne.email);
    sNoCosts = await signIn(noCosts.email);
    sB = await signIn(b.email);
    sC = await signIn(c.email);
    for (const t of [tA, tB, tC]) await setPrice(t, 'fast', '0.06');
    await setAllowance(tB, '20.00');
    await waitForStorageReady({ withinMs: 5000 });
  }, 120000);

  beforeEach(() => {
    stub.next = null;
    clearStubOutbox();
  });

  afterAll(async () => {
    try {
      await harnessSql()`delete from public.job where tenant_id = any(${[tA, tB, tC]}::uuid[])`;
      const { adminDb } = await import('../../../test-harness/rls/fixtures');
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'renders'
          and (name like ${tA + '/%'} or name like ${tC + '/%'})`;
      if (rows.length > 0)
        await adminDb()
          .storage.from('renders')
          .remove(rows.map((r) => r.name));
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-1117-1 spending past the allowance refills it, notifies the owners, and Generate stays enabled', async () => {
    // The worked example: balance $0.04, a $0.06 Fast render.
    await setAllowance(tA, '0.04');
    const before = await allowance(tA);
    const renderId = await request(sDesigner, pA, 'fast');
    // The price is the one taken at request: a later price change does not reach this render.
    await setPrice(tA, 'fast', '0.25');
    await run(tA);

    const row = await renderRow(renderId);
    expect(row.status).toBe('needs_review');
    expect(row.cost_usd).toBe('0.0600');
    expect(row.charged_at).not.toBeNull();

    // -$0.02 -> +$50.00 -> $49.98, refilled once.
    const after = await allowance(tA);
    expect(after!.balance_usd).toBe('49.98');
    expect(after!.last_refilled_at > before!.last_refilled_at).toBe(true);

    // render_allowance.refilled, written by the system on the company's allowance.
    const events = await refilled(tA);
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ object_type: 'render_allowance', object_id: tA, actor: null });
    expect(events[0]!.details).toMatchObject({
      refillUsd: 50,
      balanceUsd: 49.98,
      reachedUsd: -0.02,
      renderId,
    });

    // One notification per owner, in-app, linking to Settings > Render models; none for the designer.
    for (const owner of [ownerOne, ownerTwo]) {
      const notes = await refillNotices(owner.appUserId);
      expect(notes).toHaveLength(1);
      expect(notes[0]).toMatchObject({
        project_id: null,
        link: '/settings/render-models',
        payload: {},
        in_app: true,
      });
    }
    expect(await refillNotices(designer.appUserId)).toEqual([]);

    // And by email (each owner's default settings: in-app and email).
    await runJobs({ onlyTenantId: tA });
    const mail = readStubOutbox();
    expect(mail.filter((m) => m.to === ownerOne.email).map((m) => m.subject)).toEqual([
      'Render allowance refilled',
    ]);
    expect(mail.filter((m) => m.to === ownerTwo.email)).toHaveLength(1);
    expect(mail.filter((m) => m.to === designer.email)).toEqual([]);

    // Generate stays enabled: the next request is queued as before (no spending block).
    const next = await requestRender(db(sDesigner), {
      projectId: pA,
      tier: 'fast',
      style: 'Daylight',
      inputs: {},
    });
    expect(next.ok).toBe(true);
  });

  it('a render that leaves money in the allowance only lowers the balance', async () => {
    await setPrice(tA, 'fast', '0.06');
    await setAllowance(tA, '10.00');
    const eventsBefore = (await refilled(tA)).length;
    const renderId = await request(sDesigner, pA, 'fast');
    await run(tA);
    expect((await renderRow(renderId)).cost_usd).toBe('0.0600');
    // The queued render from the AC test ran in the same pass at its own request price ($0.25).
    expect((await allowance(tA))!.balance_usd).toBe('9.69');
    expect(await refilled(tA)).toHaveLength(eventsBefore);
  });

  it('a balance landing exactly on $0.00 refills', async () => {
    await setAllowance(tA, '0.06');
    const eventsBefore = (await refilled(tA)).length;
    await request(sDesigner, pA, 'fast');
    await run(tA);
    expect((await allowance(tA))!.balance_usd).toBe('50.00');
    expect(await refilled(tA)).toHaveLength(eventsBefore + 1);
  });

  it('a failed render is not counted against the allowance', async () => {
    await setAllowance(tA, '0.04');
    const eventsBefore = (await refilled(tA)).length;
    const renderId = await request(sDesigner, pA, 'fast');
    stub.next = async () => {
      throw new Error('provider down');
    };
    await runJobs({ onlyTenantId: tA });
    const row = await renderRow(renderId);
    expect(row.status).toBe('failed');
    expect(row.charged_at).toBeNull();
    expect((await allowance(tA))!.balance_usd).toBe('0.04');
    expect(await refilled(tA)).toHaveLength(eventsBefore);
  });

  it('with no allowance row only render.cost_usd is set', async () => {
    const renderId = await request(sC, pC, 'fast');
    await run(tC);
    expect((await renderRow(renderId)).cost_usd).toBe('0.0600');
    expect(await allowance(tC)).toBeUndefined();
    expect(await refilled(tC)).toEqual([]);
  });

  it('the summary: this period per tier, the refill history newest first, only with See company costs', async () => {
    await setAllowance(tA, '30.00');
    // The period starts now: the renders charged by the tests above are before it.
    await harnessSql()`
      update public.render_allowance set last_refilled_at = now() where tenant_id = ${tA}::uuid`;
    const id1 = await request(sDesigner, pA, 'fast');
    const id2 = await request(sDesigner, pA, 'fast');
    await run(tA);
    expect((await renderRow(id1)).status).toBe('needs_review');
    expect((await renderRow(id2)).status).toBe('needs_review');

    const s = await loadAllowanceSummary(db(sOwnerOne));
    expect(s.allowance).toMatchObject({ amountUsd: 50, balanceUsd: 29.88, refillAmountUsd: 50 });
    expect(s.tiers).toEqual({
      fast: { count: 2, spentUsd: 0.12 },
      standard: { count: 0, spentUsd: 0 },
      photoreal: { count: 0, spentUsd: 0 },
    });
    expect(s.used).toEqual({ count: 2, spentUsd: 0.12 });
    expect(s.refills).toHaveLength((await refilled(tA)).length);
    expect(s.refills.length).toBeGreaterThanOrEqual(2);
    expect(s.refills[0]!.refillUsd).toBe(50);
    expect(s.refills[0]!.at >= s.refills[1]!.at).toBe(true);
    expect(s.refills[0]!.notified).toHaveLength(2);

    expect(await loadAllowanceLeft(db(sOwnerOne))).toBe(29.88);

    // Without See company costs the summary is refused.
    await expect(loadAllowanceSummary(db(sNoCosts))).rejects.toMatchObject({ code: '42501' });
  });

  it('rule 4: one company never reads or changes another company allowance', async () => {
    // Company B's own summary: its allowance, no refills, none of A's spend.
    const b = await loadAllowanceSummary(db(sB));
    expect(b.allowance).toMatchObject({ amountUsd: 50, balanceUsd: 20 });
    expect(b.used).toEqual({ count: 0, spentUsd: 0 });
    expect(b.refills).toEqual([]);
    expect(await loadAllowanceLeft(db(sB))).toBe(20);
    // A member of A cannot change B's row (no write policy) or read it.
    const write = await db(sOwnerOne)
      .from('render_allowance')
      .update({ balance_usd: 0 })
      .eq('tenant_id', tB)
      .select('tenant_id');
    expect(write.data ?? []).toEqual([]);
    const read = await db(sOwnerOne).from('render_allowance').select('tenant_id').eq('tenant_id', tB);
    expect(read.data).toEqual([]);
    expect((await allowance(tB))!.balance_usd).toBe('20.00');
    // A's renders charged nothing to B, and B's owner got no notice.
    expect(await refilled(tB)).toEqual([]);
    void pB;
  });
});
