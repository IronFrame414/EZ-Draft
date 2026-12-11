// EZD-1714 (AC-EZD-1714-1..5; Q-0372: 100 credits a month; fast 1, standard 2, photoreal 5; $1 a credit for an extra;
// unused credits roll over one month then expire, oldest used first; the $3 cap on included renders' real cost; one
// free Redo of an extra, a redo of an included render uses credits; extras to Stripe as metered usage keyed by render id;
// trial renders blocked; Worth Properties never limited; office users reminded at 80% and 100%; provider cost only to
// the operator; CLAUDE.md rules 4 and 5). Expected numbers come from Q-0372's figures. The render job runs in-process
// with a stub image; Stripe is the stub.
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { expectSafeToRunTwice } from '../../../test-harness/jobs/run-twice';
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
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { waitForStorageReady } from '../../../test-harness/storage/storage-state';
import { stubStripeBilling, type StubUsageCall } from '../billing/stripe';
import type { Database } from '../db/database.types';
import { runJobs } from '../jobs/runner';
import type { RenderImage } from './generate';
import {
  assignRenderCredits,
  creditRefusal,
  loadRenderCredits,
  quoteRenderCredits,
} from './credits';
import { createRenderExtraUsageHandler } from './extra-usage';
import { queueRender, requestRender, retryRender } from './renders';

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

type Tier = 'fast' | 'standard' | 'photoreal';
const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const RUN = [
  'view_projects',
  'run_fast_renders',
  'run_standard_renders',
  'run_photoreal_renders',
] as const;

async function png(): Promise<Uint8Array> {
  const buf = await sharp({
    create: { width: 64, height: 48, channels: 3, background: { r: 190, g: 170, b: 140 } },
  })
    .png()
    .toBuffer();
  return new Uint8Array(buf);
}

type Company = { tenant: string; project: string; member: Member; s: Session };

describe('EZD-1714 render credits', () => {
  let release: (() => Promise<void>) | null = null;
  const tenants: string[] = [];

  const setPrice = (tenantId: string, tier: Tier, price: string) => harnessSql()`
    insert into public.render_tier_model (tenant_id, tier, provider, model_id, output_size, cost_usd_per_render)
    values (${tenantId}::uuid, ${tier}, 'stub', 'stub-image', '2k', ${price}::numeric)
    on conflict (tenant_id, tier) do update set cost_usd_per_render = excluded.cost_usd_per_render`;

  const bill = (tenantId: string, status: 'active' | 'trialing') => harnessSql()`
    insert into public.billing_account (tenant_id, stripe_customer_id, status)
    values (${tenantId}::uuid, ${'cus_t' + randomUUID().replace(/-/g, '')}, ${status})`;

  const month = () =>
    harnessSql()<{ m: string }[]>`select private.render_credit_month(now())::text as m`;

  // Uses of credits this month with no render behind them, to set a balance (as postgres; insert is allowed).
  const spend = async (tenantId: string, credits: number) => {
    const m = (await month())[0]!.m;
    await harnessSql()`
      insert into public.render_credit (tenant_id, kind, month, credits, render_id, cost_usd)
      values (${tenantId}::uuid, 'use', ${m}::date, ${-credits}, ${randomUUID()}::uuid, 0)`;
  };

  const record = (tenantId: string) =>
    harnessSql()<
      {
        kind: string;
        month: string;
        credits: number;
        render_id: string | null;
        cost_usd: string | null;
        extra_usd: string;
      }[]
    >`
      select kind, month::text, credits, render_id::text, cost_usd::text, extra_usd::text
      from public.render_credit where tenant_id = ${tenantId}::uuid order by at, id`;

  const renderRow = async (id: string) =>
    (
      await harnessSql()<
        {
          status: string;
          credit_kind: string | null;
          credits: number | null;
          redo_of: string | null;
        }[]
      >`
        select status, credit_kind, credits, redo_of::text from public.render where id = ${id}::uuid`
    )[0]!;

  async function company(
    opts: { billing?: 'active' | 'trialing' | 'exempt' | 'none'; costs?: boolean } = {},
  ) {
    const tenant = await createTenant();
    tenants.push(tenant);
    const [project] = await createProjects(tenant, 1);
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, [
      ...RUN,
      ...(opts.costs === false ? [] : (['see_company_costs'] as const)),
      'edit_model',
    ]);
    const billing = opts.billing ?? 'active';
    if (billing === 'active' || billing === 'trialing') await bill(tenant, billing);
    if (billing === 'exempt') {
      await bill(tenant, 'active');
      await harnessSql()`update public.tenant set billing_exempt = true where id = ${tenant}::uuid`;
    }
    for (const t of ['fast', 'standard', 'photoreal'] as const) await setPrice(tenant, t, '0.10');
    return { tenant, project: project!, member, s: await signIn(member.email) } satisfies Company;
  }

  /** One pending, unqueued render. */
  async function start(c: Company, tier: Tier): Promise<string> {
    const r = await requestRender(db(c.s), {
      projectId: c.project,
      tier,
      style: 'Daylight',
      inputs: {},
      queue: false,
    });
    if (!r.ok) throw new Error(r.code);
    return r.renderId;
  }

  async function queue(c: Company, id: string) {
    const q = await queueRender(db(c.s), id);
    if (!q.ok) throw new Error(q.code);
  }

  async function run(tenantId: string, costUsd = 0.1) {
    stub.next = async () => ({ bytes: await png(), contentType: 'image/png', costUsd });
    await runJobs({ onlyTenantId: tenantId });
  }

  /** The queued render's job fails at the provider: the render ends failed, uncharged. */
  async function runFailing(tenantId: string) {
    stub.next = async () => {
      throw new Error('provider down');
    };
    await runJobs({ onlyTenantId: tenantId });
  }

  /** A render decided and queued whose job failed; answers its id. */
  async function failed(
    c: Company,
    tier: Tier,
    o: { confirmExtra?: boolean; redoOf?: string } = {},
  ): Promise<string> {
    const id = await start(c, tier);
    const a = await assignRenderCredits(db(c.s), {
      renderIds: [id],
      confirmExtra: o.confirmExtra ?? false,
      redoOf: o.redoOf ?? null,
    });
    if (!a.ok) throw new Error(a.code);
    await queue(c, id);
    await runFailing(c.tenant);
    expect((await renderRow(id)).status).toBe('failed');
    return id;
  }

  /** A render decided, queued and finished; answers its id. */
  async function render(
    c: Company,
    tier: Tier,
    o: { confirmExtra?: boolean; redoOf?: string } = {},
  ): Promise<string> {
    const id = await start(c, tier);
    const a = await assignRenderCredits(db(c.s), {
      renderIds: [id],
      confirmExtra: o.confirmExtra ?? false,
      redoOf: o.redoOf ?? null,
    });
    if (!a.ok) throw new Error(a.code);
    await queue(c, id);
    await run(c.tenant);
    return id;
  }

  beforeAll(async () => {
    release = await holdJobQueueShared();
    await waitForStorageReady({ withinMs: 5000 });
  }, 120000);

  beforeEach(() => {
    stub.next = null;
  });

  afterAll(async () => {
    try {
      if (tenants.length > 0) {
        await harnessSql()`delete from public.job where tenant_id = any(${tenants}::uuid[])`;
        const rows = await harnessSql()<{ name: string }[]>`
          select name from storage.objects where bucket_id = 'renders'
            and split_part(name, '/', 1) = any(${tenants})`;
        if (rows.length > 0)
          await adminDb()
            .storage.from('renders')
            .remove(rows.map((r) => r.name));
      }
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-1714-1 a paying company gets 100 credits a month; fast uses 1, standard 2, photoreal 5', async () => {
    const c = await company();
    expect(await loadRenderCredits(db(c.s))).toEqual({
      mode: 'credits',
      granted: 100,
      carriedOver: 0,
      used: 0,
      left: 100,
      held: 0,
      extraCount: 0,
      extraUsd: 0,
    });
    const fast = await render(c, 'fast');
    const standard = await render(c, 'standard');
    const photoreal = await render(c, 'photoreal');
    expect(await loadRenderCredits(db(c.s))).toMatchObject({ used: 8, left: 92, held: 0 });
    const rows = await record(c.tenant);
    expect(rows.map((r) => [r.kind, r.credits, r.render_id])).toEqual([
      ['grant', 100, null],
      ['use', -1, fast],
      ['use', -2, standard],
      ['use', -5, photoreal],
    ]);
  }, 120000);

  it('AC-EZD-1714-1 a queued included render holds its credits until it finishes; a failed one uses none', async () => {
    const c = await company();
    const id = await start(c, 'photoreal');
    await assignRenderCredits(db(c.s), { renderIds: [id], confirmExtra: false });
    await queue(c, id);
    expect(await loadRenderCredits(db(c.s))).toMatchObject({ left: 100, held: 5 });
    stub.next = async () => {
      throw new Error('provider down');
    };
    await runJobs({ onlyTenantId: c.tenant });
    expect((await renderRow(id)).status).toBe('failed');
    expect(await loadRenderCredits(db(c.s))).toMatchObject({ used: 0, left: 100, held: 0 });
    expect((await record(c.tenant)).map((r) => r.kind)).toEqual(['grant']);
  }, 120000);

  // Review finding (held credits leaked): a decision holds nothing until the render is queued.
  it('AC-EZD-1714-1 a render decided but never queued holds no credits and can be decided and queued again', async () => {
    const c = await company();
    await loadRenderCredits(db(c.s));
    await spend(c.tenant, 95);
    const stuck = await start(c, 'photoreal');
    expect(
      await assignRenderCredits(db(c.s), { renderIds: [stuck], confirmExtra: false }),
    ).toEqual({ ok: true, extraUsd: 0 });
    // The queue step failed: no job. Nothing is held, and the 5 credits left still cover another photoreal render.
    expect(await renderRow(stuck)).toMatchObject({ status: 'pending', credit_kind: 'included' });
    expect(await loadRenderCredits(db(c.s))).toMatchObject({ left: 5, held: 0 });
    expect(await quoteRenderCredits(db(c.s), { tier: 'photoreal', count: 1 })).toMatchObject({
      extraCount: 0,
    });
    // The same render is decided again and queued.
    expect(
      await assignRenderCredits(db(c.s), { renderIds: [stuck], confirmExtra: false }),
    ).toEqual({ ok: true, extraUsd: 0 });
    await queue(c, stuck);
    expect(await loadRenderCredits(db(c.s))).toMatchObject({ left: 5, held: 5 });
    await run(c.tenant);
    expect(await loadRenderCredits(db(c.s))).toMatchObject({ used: 100, left: 0, held: 0 });
  }, 120000);

  it('AC-EZD-1714-2 two renders decided against the same last credits: the second to queue is refused as an extra', async () => {
    const c = await company();
    await loadRenderCredits(db(c.s));
    await spend(c.tenant, 95);
    const a = await start(c, 'photoreal');
    const b = await start(c, 'photoreal');
    for (const id of [a, b]) {
      expect(await assignRenderCredits(db(c.s), { renderIds: [id], confirmExtra: false })).toEqual({
        ok: true,
        extraUsd: 0,
      });
    }
    await queue(c, a);
    const refused = await queueRender(db(c.s), b).catch((e: unknown) => e);
    expect(creditRefusal(refused as { code?: string })).toEqual({
      ok: false,
      code: 'render_extra_confirm',
      extraUsd: 5,
    });
    expect(await loadRenderCredits(db(c.s))).toMatchObject({ left: 5, held: 5 });
    // With the confirm it is decided again, as an extra, and queued.
    expect(await assignRenderCredits(db(c.s), { renderIds: [b], confirmExtra: true })).toEqual({
      ok: true,
      extraUsd: 5,
    });
    await queue(c, b);
    expect(await renderRow(b)).toMatchObject({ credit_kind: 'extra', credits: 5 });
    // One call's renders count each other: 5 credits left hold one photoreal render, the second is extra.
    const d = await company();
    await loadRenderCredits(db(d.s));
    await spend(d.tenant, 95);
    const pair = [await start(d, 'photoreal'), await start(d, 'photoreal')];
    expect(await assignRenderCredits(db(d.s), { renderIds: pair, confirmExtra: false })).toEqual({
      ok: false,
      code: 'render_extra_confirm',
      extraUsd: 5,
    });
  }, 120000);

  it('AC-EZD-1714-3 a free Redo decided but never queued does not use up the free redo', async () => {
    const c = await company();
    await loadRenderCredits(db(c.s));
    await spend(c.tenant, 100);
    const extra = await render(c, 'fast', { confirmExtra: true });
    const stuck = await start(c, 'fast');
    await assignRenderCredits(db(c.s), { renderIds: [stuck], confirmExtra: false, redoOf: extra });
    expect((await renderRow(stuck)).credit_kind).toBe('free_redo');
    expect(
      await quoteRenderCredits(db(c.s), { tier: 'fast', count: 1, redoOf: extra }),
    ).toMatchObject({ extraCount: 0, freeRedo: true });
    const redo = await render(c, 'fast', { redoOf: extra });
    expect((await renderRow(redo)).credit_kind).toBe('free_redo');
    // The free redo is used now: the stuck one cannot be queued free.
    const refused = await queueRender(db(c.s), stuck).catch((e: unknown) => e);
    expect(creditRefusal(refused as { code?: string })).toEqual({
      ok: false,
      code: 'render_extra_confirm',
      extraUsd: 1,
    });
  }, 120000);

  it('AC-EZD-1714-1 unused credits roll over one month then expire, oldest used first', async () => {
    const c = await company();
    const sql = harnessSql();
    const settle = (at: string) =>
      sql`select private.render_credit_settle(${c.tenant}::uuid, ${at}::timestamptz)`;
    const use = (m: string, n: number) => sql`
      insert into public.render_credit (tenant_id, kind, month, credits, render_id, cost_usd)
      values (${c.tenant}::uuid, 'use', ${m}::date, ${-n}, ${randomUUID()}::uuid, 0)`;
    const rows = async () =>
      (
        await sql<{ kind: string; month: string; credits: number }[]>`
          select kind, month::text, credits from public.render_credit
          where tenant_id = ${c.tenant}::uuid and kind <> 'use' order by month, kind`
      ).map((r) => `${r.month} ${r.kind} ${r.credits}`);

    await settle('2025-01-10T12:00:00Z');
    await use('2025-01-01', 30); // January leaves 70 of its own.
    await settle('2025-02-02T12:00:00Z');
    await use('2025-02-01', 10); // From January's 70 first: 60 of them are left, all 100 of February's.
    await settle('2025-03-05T12:00:00Z');
    await use('2025-03-01', 150); // February's 100 first, then 50 of March's.
    await settle('2025-04-01T00:00:00Z');
    expect(await rows()).toEqual([
      '2025-01-01 grant 100',
      // January's 60 left unused in February expire; February's own 100 carry over.
      '2025-02-01 expiry -60',
      '2025-02-01 grant 100',
      '2025-02-01 rollover 70',
      '2025-03-01 grant 100',
      '2025-03-01 rollover 100',
      // March used all it carried in first, then 50 of its own: 50 carry over, nothing expires.
      '2025-04-01 grant 100',
      '2025-04-01 rollover 50',
    ]);
  }, 120000);

  it('AC-EZD-1714-2 with no credits left the next render is extra: refused without the confirm, $1 a credit, sent to Stripe keyed by render id', async () => {
    const c = await company();
    await loadRenderCredits(db(c.s));
    await spend(c.tenant, 99);
    // Standard needs 2 credits; 1 is left.
    expect(await quoteRenderCredits(db(c.s), { tier: 'standard', count: 1 })).toEqual({
      mode: 'credits',
      extraCount: 1,
      extraUsd: 2,
      freeRedo: false,
    });
    const id = await start(c, 'standard');
    expect(await assignRenderCredits(db(c.s), { renderIds: [id], confirmExtra: false })).toEqual({
      ok: false,
      code: 'render_extra_confirm',
      extraUsd: 2,
    });
    expect((await renderRow(id)).credit_kind).toBeNull();
    // Queued with no decision: the database refuses it too.
    const backstop = await db(c.s).rpc('queue_render', { p_render: id });
    expect(creditRefusal(backstop.error!)).toEqual({
      ok: false,
      code: 'render_extra_confirm',
      extraUsd: 2,
    });

    expect(await assignRenderCredits(db(c.s), { renderIds: [id], confirmExtra: true })).toEqual({
      ok: true,
      extraUsd: 2,
    });
    expect(await renderRow(id)).toMatchObject({ credit_kind: 'extra', credits: 2 });
    await queue(c, id);
    stub.next = async () => ({ bytes: await png(), contentType: 'image/png', costUsd: 0.1 });
    // The usage job runs here too, with billing off in tests (nothing sent); the stub run below sends it.
    await runJobs({ onlyTenantId: c.tenant });
    const extra = (await record(c.tenant)).find((r) => r.render_id === id)!;
    expect(extra).toMatchObject({
      kind: 'extra',
      credits: 0,
      extra_usd: '2.00',
      cost_usd: '0.1000',
    });
    // The balance is untouched by an extra.
    expect(await loadRenderCredits(db(c.s))).toMatchObject({ left: 1, extraCount: 1, extraUsd: 2 });

    const jobs = await harnessSql()<{ id: string; payload: { renderId: string } }[]>`
      select id, payload from public.job where tenant_id = ${c.tenant}::uuid and kind = 'render_extra_usage'`;
    expect(jobs.map((j) => j.payload)).toEqual([{ renderId: id }]);
    const customer = (
      await harnessSql()<{ c: string }[]>`
        select stripe_customer_id as c from public.billing_account where tenant_id = ${c.tenant}::uuid`
    )[0]!.c;
    const calls: StubUsageCall[] = [];
    const handler = createRenderExtraUsageHandler({
      db: () => adminDb() as unknown as SupabaseClient<Database>,
      stripe: () => stubStripeBilling(undefined, calls),
    });
    const ctx = {
      job: {
        id: jobs[0]!.id,
        tenant_id: c.tenant,
        project_id: null,
        kind: 'render_extra_usage',
        attempts: 1,
      },
      payload: { renderId: id },
      state: null,
      progress: async () => {},
      timeLeft: () => Number.MAX_SAFE_INTEGER,
      sleep: async () => {},
      signal: new AbortController().signal,
    };
    expect(await handler.run(ctx as never)).toEqual({ done: { sent: true, dollars: 2 } });
    await handler.run(ctx as never);
    expect(calls).toEqual([{ customer, renderId: id, dollars: 2 }]);
  }, 120000);

  it('AC-EZD-1714-2 once included renders reach $3 of real cost in the month, the next render is extra', async () => {
    const c = await company();
    await setPrice(c.tenant, 'photoreal', '1.50');
    const one = await start(c, 'photoreal');
    const two = await start(c, 'photoreal');
    const three = await start(c, 'photoreal');
    // Each is decided in order: $1.50, then $3.00 held, so the third is extra though 90 credits are left.
    expect(
      await assignRenderCredits(db(c.s), { renderIds: [one, two, three], confirmExtra: true }),
    ).toEqual({ ok: true, extraUsd: 5 });
    expect((await renderRow(one)).credit_kind).toBe('included');
    expect((await renderRow(two)).credit_kind).toBe('included');
    expect((await renderRow(three)).credit_kind).toBe('extra');
  }, 120000);

  it('AC-EZD-1714-2 Retry of a failed included render is decided again: included while credits cover it, else refused as an extra', async () => {
    // Credits cover it: the retried render holds its credit again and uses it when it finishes.
    const c = await company();
    await loadRenderCredits(db(c.s));
    await spend(c.tenant, 99);
    const a = await failed(c, 'fast');
    expect(await loadRenderCredits(db(c.s))).toMatchObject({ used: 99, left: 1, held: 0 });
    expect(await retryRender(db(c.s), a)).toMatchObject({ ok: true, renderId: a });
    expect(await renderRow(a)).toMatchObject({ status: 'pending', credit_kind: 'included', credits: 1 });
    expect(await loadRenderCredits(db(c.s))).toMatchObject({ left: 1, held: 1 });
    await run(c.tenant);
    expect((await record(c.tenant)).find((r) => r.render_id === a)).toMatchObject({
      kind: 'use',
      credits: -1,
      extra_usd: '0.00',
    });
    expect(await loadRenderCredits(db(c.s))).toMatchObject({ used: 100, left: 0, held: 0 });

    // The credits went meanwhile: Retry would be an extra, which is never made without its confirm.
    const d = await company();
    await loadRenderCredits(db(d.s));
    await spend(d.tenant, 95);
    const b = await failed(d, 'photoreal');
    await spend(d.tenant, 1); // 4 left: a photoreal render needs 5.
    expect(await retryRender(db(d.s), b)).toEqual({ ok: false, code: 'render_extra_confirm' });
    expect(await renderRow(b)).toMatchObject({ status: 'failed', credit_kind: 'included' });
    expect((await record(d.tenant)).some((r) => r.render_id === b)).toBe(false);
    expect(
      (
        await harnessSql()`
          select 1 from public.job where tenant_id = ${d.tenant}::uuid and kind = 'render'
            and status = 'queued'`
      ).length,
    ).toBe(0);

    // The $3 cap: included renders reached $3 of real cost, so Retry of an included render is refused too.
    const e = await company();
    await loadRenderCredits(db(e.s));
    const f = await failed(e, 'fast');
    const m = (await month())[0]!.m;
    await harnessSql()`
      insert into public.render_credit (tenant_id, kind, month, credits, render_id, cost_usd)
      values (${e.tenant}::uuid, 'use', ${m}::date, -1, ${randomUUID()}::uuid, 3.00)`;
    expect(await retryRender(db(e.s), f)).toEqual({ ok: false, code: 'render_extra_confirm' });
  }, 180000);

  it('AC-EZD-1714-2 Retry of a failed render with no decision yet is decided: included, or refused with no credits left', async () => {
    // Failed before the company was on credits (no billing account then), so it carries no decision.
    const c = await company({ billing: 'none' });
    const id = await start(c, 'standard');
    await queue(c, id);
    await runFailing(c.tenant);
    expect(await renderRow(id)).toMatchObject({ status: 'failed', credit_kind: null });
    await bill(c.tenant, 'active');
    await loadRenderCredits(db(c.s));
    await spend(c.tenant, 100);
    expect(await retryRender(db(c.s), id)).toEqual({ ok: false, code: 'render_extra_confirm' });
    expect(await renderRow(id)).toMatchObject({ status: 'failed', credit_kind: null });

    const d = await company({ billing: 'none' });
    const other = await start(d, 'standard');
    await queue(d, other);
    await runFailing(d.tenant);
    await bill(d.tenant, 'active');
    expect(await retryRender(db(d.s), other)).toMatchObject({ ok: true });
    expect(await renderRow(other)).toMatchObject({
      status: 'pending',
      credit_kind: 'included',
      credits: 2,
    });
    await run(d.tenant);
    expect(await loadRenderCredits(db(d.s))).toMatchObject({ used: 2, left: 98 });
  }, 180000);

  it('AC-EZD-1714-2, -3 Retry of a failed extra or free Redo keeps its decision: no new confirm, still free once', async () => {
    const c = await company();
    await loadRenderCredits(db(c.s));
    await spend(c.tenant, 100);
    const extra = await failed(c, 'standard', { confirmExtra: true });
    expect((await record(c.tenant)).some((r) => r.render_id === extra)).toBe(false);
    expect(await retryRender(db(c.s), extra)).toMatchObject({ ok: true });
    expect(await renderRow(extra)).toMatchObject({ credit_kind: 'extra', credits: 2 });
    await run(c.tenant);
    expect((await record(c.tenant)).find((r) => r.render_id === extra)).toMatchObject({
      kind: 'extra',
      credits: 0,
      extra_usd: '2.00',
    });

    const redo = await failed(c, 'standard', { redoOf: extra });
    expect(await renderRow(redo)).toMatchObject({ credit_kind: 'free_redo', credits: 0 });
    expect(await retryRender(db(c.s), redo)).toMatchObject({ ok: true });
    expect(await renderRow(redo)).toMatchObject({
      status: 'pending',
      credit_kind: 'free_redo',
      credits: 0,
      redo_of: extra,
    });
    await run(c.tenant);
    expect((await record(c.tenant)).find((r) => r.render_id === redo)).toMatchObject({
      kind: 'redo',
      credits: 0,
      extra_usd: '0.00',
    });
  }, 180000);

  it('AC-EZD-1714-4 Retry by a company in its trial is refused; Worth Properties retries with no credits', async () => {
    const c = await company();
    const id = await failed(c, 'fast');
    await harnessSql()`
      update public.billing_account set status = 'trialing' where tenant_id = ${c.tenant}::uuid`;
    expect(await retryRender(db(c.s), id)).toEqual({ ok: false, code: 'render_trial' });
    expect((await renderRow(id)).status).toBe('failed');

    const w = await company({ billing: 'exempt' });
    const wid = await start(w, 'photoreal');
    await queue(w, wid);
    await runFailing(w.tenant);
    expect(await retryRender(db(w.s), wid)).toMatchObject({ ok: true });
    expect(await renderRow(wid)).toMatchObject({ status: 'pending', credit_kind: null, credits: null });
    expect(await record(w.tenant)).toEqual([]);
  }, 180000);

  it('AC-EZD-1714-3 an extra render gets one free Redo; a redo of an included render uses credits', async () => {
    const c = await company();
    await loadRenderCredits(db(c.s));
    await spend(c.tenant, 100);
    const extra = await render(c, 'fast', { confirmExtra: true });
    expect((await renderRow(extra)).credit_kind).toBe('extra');

    expect(
      await quoteRenderCredits(db(c.s), { tier: 'fast', count: 1, redoOf: extra }),
    ).toMatchObject({
      extraCount: 0,
      freeRedo: true,
    });
    const redo = await render(c, 'fast', { redoOf: extra });
    expect(await renderRow(redo)).toMatchObject({
      credit_kind: 'free_redo',
      credits: 0,
      redo_of: extra,
    });
    const row = (await record(c.tenant)).find((r) => r.render_id === redo)!;
    expect(row).toMatchObject({ kind: 'redo', credits: 0, extra_usd: '0.00' });
    // Free once: a second redo of the same extra is charged as any render (no credits left: extra).
    expect(
      await quoteRenderCredits(db(c.s), { tier: 'fast', count: 1, redoOf: extra }),
    ).toMatchObject({
      extraCount: 1,
      extraUsd: 1,
      freeRedo: false,
    });
    expect(
      (
        await harnessSql()`
          select 1 from public.job where tenant_id = ${c.tenant}::uuid and kind = 'render_extra_usage'
            and payload ->> 'renderId' = ${redo}`
      ).length,
    ).toBe(0);

    const d = await company();
    const included = await render(d, 'standard');
    const again = await render(d, 'standard', { redoOf: included });
    expect(await renderRow(again)).toMatchObject({
      credit_kind: 'included',
      credits: 2,
      redo_of: included,
    });
    expect((await record(d.tenant)).find((r) => r.render_id === again)).toMatchObject({
      kind: 'redo',
      credits: -2,
    });
    expect(await loadRenderCredits(db(d.s))).toMatchObject({ used: 4, left: 96 });
  }, 180000);

  it('AC-EZD-1714-4 a company in its trial cannot render; Worth Properties (billing exempt) has no credits', async () => {
    const t = await company({ billing: 'trialing' });
    expect(await loadRenderCredits(db(t.s))).toEqual({ mode: 'trial' });
    expect(await quoteRenderCredits(db(t.s), { tier: 'fast', count: 1 })).toEqual({
      mode: 'trial',
    });
    const made = await db(t.s).rpc('request_render', {
      p_project: t.project,
      p_tier: 'fast',
      p_style: 'Daylight',
      p_inputs: {},
      p_queue: false,
    });
    expect(made.error).not.toBeNull();
    expect(creditRefusal(made.error!)).toEqual({ ok: false, code: 'render_trial' });
    expect(
      (await harnessSql()`select 1 from public.render where tenant_id = ${t.tenant}::uuid`).length,
    ).toBe(0);

    for (const billing of ['exempt', 'none'] as const) {
      const w = await company({ billing });
      expect(await loadRenderCredits(db(w.s))).toEqual({ mode: 'none' });
      expect(await quoteRenderCredits(db(w.s), { tier: 'photoreal', count: 4 })).toEqual({
        mode: 'none',
      });
      const id = await render(w, 'photoreal');
      expect(await renderRow(id)).toMatchObject({
        status: 'needs_review',
        credit_kind: null,
        credits: null,
      });
      expect(await record(w.tenant)).toEqual([]);
    }
  }, 180000);

  it('AC-EZD-1714-5 the credit record is append-only and members never read it or a provider cost', async () => {
    const c = await company();
    await render(c, 'fast');
    const sql = harnessSql();
    await expect(
      sql`update public.render_credit set credits = 0 where tenant_id = ${c.tenant}::uuid`,
    ).rejects.toThrow(/render_credit_append_only/);
    await expect(
      sql`delete from public.render_credit where tenant_id = ${c.tenant}::uuid`,
    ).rejects.toThrow(/render_credit_append_only/);
    const read = await db(c.s).from('render_credit').select('*');
    expect(read.error).toBeNull();
    expect(read.data).toEqual([]);
    const summary = await db(c.s).rpc('render_credit_summary');
    const quote = await db(c.s).rpc('render_credit_quote', {
      p_tier: 'fast',
      p_count: 1,
      p_redo_of: null as never,
    });
    for (const body of [summary.data, quote.data]) {
      expect(JSON.stringify(body)).not.toMatch(/cost/i);
    }
    // Extras in dollars only with See company costs.
    const n = await company({ costs: false });
    expect(await loadRenderCredits(db(n.s))).not.toHaveProperty('extraUsd');
  }, 120000);

  it("AC-EZD-1714-5 office users are reminded once at 80% and once at 100% of the month's credits", async () => {
    const c = await company();
    const field = await createMember({ tenantId: c.tenant, scope: 'all' });
    await setPermissions(c.tenant, field.membershipId, ['view_projects']);
    const notes = (userId: string) =>
      harnessSql()<{ payload: { percent: string }; link: string }[]>`
        select payload, link from public.notification
        where user_id = ${userId}::uuid and kind = 'render_credits_used' order by created_at`;
    await loadRenderCredits(db(c.s));
    await spend(c.tenant, 78);
    await render(c, 'fast'); // 79: under 80%.
    expect(await notes(c.member.appUserId)).toEqual([]);
    await render(c, 'fast'); // 80.
    await render(c, 'fast'); // 81: no second 80% reminder.
    await spend(c.tenant, 17);
    await render(c, 'standard'); // 100.
    expect(await notes(c.member.appUserId)).toEqual([
      { payload: { percent: '80' }, link: '/settings/render-models' },
      { payload: { percent: '100' }, link: '/settings/render-models' },
    ]);
    expect(await notes(field.appUserId)).toEqual([]);
  }, 180000);

  it('EZD-1714 the render_extra_usage job is safe to run twice', async () => {
    await expectSafeToRunTwice('render_extra_usage', { payload: { renderId: randomUUID() } });
  });

  // Rule 4: one company's credit record is invisible and unwritable to another company's member.
  describeTenantIsolation('render_credit', {
    makeRow: (tenantId) => ({
      tenant_id: tenantId,
      kind: 'grant',
      month: '2026-01-01',
      credits: 100,
    }),
    update: { credits: 0 },
  });
});
