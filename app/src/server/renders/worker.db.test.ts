// EZD-1104a Local worker protocol (AC-EZD-1104a-1 "API test: with a fresh heartbeat a job is claimable by the worker
// and is not sent to the cloud adapter", AC-EZD-1104a-2 "with a stale heartbeat (the Defaults value shortened in the
// test) it runs on the cloud stub adapter", AC-EZD-1104a-3 "an abandoned claim is requeued";
// vault/build/assumptions/EZD-1104a.md Settled "Numbers for tests": the test's own fresh and stale heartbeat times
// against render_worker_timeout set to 1 minute in the test company's Defaults; the lease expiry from the same value;
// the cloud path is EZD-1103's stub adapter and recording; "Cost of a worker render" $0.00 and no allowance drawn).
// The worker routes are called as the worker program calls them (Authorization: Bearer <key>); times are moved with
// SQL, never with sleeps. The cloud runner runs in-process on the AI stub recordings (AI_MODE=stub).
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearStubRecordings, lastStubRequests } from '../ai/test-harness/stub';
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
  type Session,
} from '../../../test-harness/rls/fixtures';
import { waitForStorageReady } from '../../../test-harness/storage/storage-state';
import { POST as claimRoute } from '../../app/api/worker/claim/route';
import { POST as completeRoute } from '../../app/api/worker/complete/route';
import { POST as exchangeRoute } from '../../app/api/worker/exchange/route';
import { POST as heartbeatRoute } from '../../app/api/worker/heartbeat/route';
import type { Database } from '../db/database.types';
import { runJobs } from '../jobs/runner';
import { saveRenderModelsSettings } from '../render-settings/render-settings';
import { queueRender, requestRender } from './renders';
import { connectWorker, type WorkerClaim } from './worker';

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../errors/report', () => ({
  reportError: vi.fn(async () => undefined),
  reportJobFailure: vi.fn(async () => undefined),
}));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const BASE = 'http://localhost:3000';

const post = (path: string, body: unknown, key?: string) =>
  new Request(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify(body),
  });

// The photoreal tier on EZD-1103's stub image model at $0.14 (the cloud stub adapter).
const PHOTOREAL_PRICE = 0.14;

async function png(width: number, height: number): Promise<Uint8Array> {
  return new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: { r: 90, g: 120, b: 150 } } })
      .png()
      .toBuffer(),
  );
}

type JobRow = {
  status: string;
  attempts: number;
  error: string | null;
  run_id: string | null;
  due_in_s: number;
  lease_in_s: number | null;
};
const jobOf = async (id: string) =>
  (
    await harnessSql()<JobRow[]>`
      select status, attempts, error, run_id,
        extract(epoch from (run_after - now()))::float8 as due_in_s,
        extract(epoch from (lease_expires_at - now()))::float8 as lease_in_s
      from public.job where id = ${id}::uuid`
  )[0]!;

type RenderRow = {
  status: string;
  ran_on: string | null;
  cost_usd: string | null;
  output_path: string | null;
};
const renderOf = async (id: string) =>
  (
    await harnessSql()<RenderRow[]>`
      select status, ran_on, cost_usd::text, output_path from public.render where id = ${id}::uuid`
  )[0]!;

describe('EZD-1104a local worker protocol', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let pA = '';
  let sA: Session;
  let key = '';

  const heartbeat = (extra: Record<string, unknown> = {}) =>
    heartbeatRoute(
      post(
        '/api/worker/heartbeat',
        {
          gpuLabel: 'Test GPU',
          gpuMemoryGb: 24,
          workerVersion: '1.0',
          runner: 'stub',
          tiers: ['photoreal'],
          ...extra,
        },
        key,
      ),
    );

  const claim = async (): Promise<WorkerClaim | null> => {
    const res = await claimRoute(post('/api/worker/claim', {}, key));
    expect(res.status).toBe(200);
    return ((await res.json()) as { job: WorkerClaim | null }).job;
  };

  // The heartbeat's age, moved with SQL.
  const heartbeatAgo = (seconds: number) => harnessSql()`
    update public.render_worker set last_heartbeat_at = now() - make_interval(secs => ${seconds})
    where tenant_id = ${tA}::uuid and revoked_at is null`;

  // Generate as EZD-1109 does: the row, its guide image in its folder, then the job (queue_render routes it).
  const queue = async () => {
    const r = await requestRender(db(sA), {
      projectId: pA,
      tier: 'photoreal',
      style: 'Golden',
      queue: false,
    });
    if (!r.ok) throw new Error(r.code);
    const up = await adminDb()
      .storage.from('renders')
      .upload(`${tA}/${pA}/${r.renderId}/guide.png`, await png(6, 4), { contentType: 'image/png' });
    if (up.error) throw up.error;
    const q = await queueRender(db(sA), r.renderId);
    if (!q.ok) throw new Error(q.code);
    return { renderId: r.renderId, jobId: q.jobId };
  };

  const balance = async () =>
    (
      await harnessSql()<{ b: string }[]>`
        select balance_usd::text as b from public.render_allowance where tenant_id = ${tA}::uuid`
    )[0]!.b;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    const a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, [
      'view_projects',
      'run_photoreal_renders',
      'settings_render_models',
      'see_company_costs',
    ]);
    sA = await signIn(a.email);
    await waitForStorageReady({ withinMs: 5000 });
    const saved = await saveRenderModelsSettings(db(sA), {
      tiers: [
        { tier: 'fast', model: 'gemini-3.1-flash-lite-image-1k' },
        { tier: 'standard', model: 'gemini-3.1-flash-image-2k' },
        { tier: 'photoreal', model: 'stub-image-1k', costUsdPerRender: PHOTOREAL_PRICE },
      ],
      allowance: { amountUsd: 50, refillAmountUsd: 50 },
    });
    expect(saved.ok).toBe(true);
    // The Defaults value shortened for the test: 1 minute.
    await harnessSql()`
      update public.tenant set defaults = defaults || '{"render_worker_timeout": 1}'::jsonb where id = ${tA}::uuid`;

    // Settings > Render models > Connect worker, then the worker trades the token for its key.
    const connected = await connectWorker(db(sA));
    if (!connected.ok) throw new Error(connected.code);
    const res = await exchangeRoute(
      post('/api/worker/exchange', { token: connected.token, name: 'Office workstation' }),
    );
    expect(res.status).toBe(200);
    key = ((await res.json()) as { key: string }).key;
    expect(key).toMatch(/^[A-Za-z0-9_-]{43}$/);
  }, 120000);

  beforeEach(async () => {
    clearStubRecordings();
    // Each test starts with the company's earlier renders finished or gone.
    await harnessSql()`delete from public.job where tenant_id = ${tA}::uuid and status in ('queued', 'running')`;
  });

  afterAll(async () => {
    try {
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'renders' and name like ${tA + '/%'}`;
      if (rows.length > 0)
        await adminDb()
          .storage.from('renders')
          .remove(rows.map((r) => r.name));
      await harnessSql()`delete from public.job where tenant_id = ${tA}::uuid`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-1104a-1 with a fresh heartbeat the job is claimable by the worker and is not sent to the cloud adapter', async () => {
    const hb = await heartbeat();
    expect(hb.status).toBe(200);
    expect(await hb.json()).toEqual({ timeoutSeconds: 60, leaseExtended: false });
    // Fresh: 30 s old against the 1 minute timeout.
    await heartbeatAgo(30);
    const before = await balance();

    const r = await queue();
    // The job waits the timeout (1 minute) for the worker, so the cloud runner leaves it alone.
    const queued = await jobOf(r.jobId);
    expect(queued.status).toBe('queued');
    expect(queued.due_in_s).toBeGreaterThan(55);
    expect(queued.due_in_s).toBeLessThanOrEqual(60);
    const cloud = await runJobs({ onlyTenantId: tA });
    expect(cloud.claimed).toBe(0);
    expect(lastStubRequests('stub')).toHaveLength(0);

    // The worker claims it: leased for the timeout under a new run id; no attempt counted.
    const job = await claim();
    expect(job).toMatchObject({
      jobId: r.jobId,
      renderId: r.renderId,
      projectId: pA,
      tier: 'photoreal',
    });
    expect(job!.leaseSeconds).toBe(60);
    // The guide image is signed for the worker; there is no mask.
    expect(job!.guideUrl).toContain(`${r.renderId}/guide.png`);
    expect(job!.maskUrl).toBeNull();
    const running = await jobOf(r.jobId);
    expect(running).toMatchObject({ status: 'running', attempts: 0, run_id: job!.runId });
    expect(running.lease_in_s).toBeGreaterThan(55);
    expect(running.lease_in_s).toBeLessThanOrEqual(60);
    expect((await renderOf(r.renderId)).status).toBe('running');
    // A second claim finds nothing, and the cloud runner still does not take it.
    expect(await claim()).toBeNull();
    expect((await runJobs({ onlyTenantId: tA })).claimed).toBe(0);

    // The worker uploads its image to the claim's signed upload and completes.
    const up = await adminDb()
      .storage.from('renders')
      .uploadToSignedUrl(job!.upload.path, job!.upload.token, await png(2000, 1000), {
        contentType: 'image/png',
      });
    expect(up.error).toBeNull();
    const done = await completeRoute(
      post('/api/worker/complete', { jobId: job!.jobId, runId: job!.runId }, key),
    );
    expect(done.status).toBe(200);
    expect(await done.json()).toEqual({ renderId: r.renderId });

    const dir = `${tA}/${pA}/${r.renderId}`;
    // Needs review, ran on the worker, $0.00, and the allowance is not drawn.
    expect(await renderOf(r.renderId)).toEqual({
      status: 'needs_review',
      ran_on: 'worker',
      cost_usd: '0.0000',
      output_path: `${dir}/full.png`,
    });
    expect(await balance()).toBe(before);
    expect((await jobOf(r.jobId)).status).toBe('done');
    // The cloud adapter was never called.
    expect(lastStubRequests('stub')).toHaveLength(0);
    // The upload is removed once the copies are made.
    const left = await harnessSql()<{ name: string }[]>`
      select name from storage.objects where bucket_id = 'renders' and name like ${dir + '/%'} order by name`;
    expect(left.map((o) => o.name)).toEqual([
      `${dir}/1600.jpg`,
      `${dir}/400.jpg`,
      `${dir}/full.png`,
      `${dir}/guide.png`,
    ]);
  });

  it('AC-EZD-1104a-2 with a stale heartbeat the render runs on the cloud stub adapter', async () => {
    expect((await heartbeat()).status).toBe(200);
    // Stale: 61 s old against the 1 minute timeout.
    await heartbeatAgo(61);
    const before = Number(await balance());

    const r = await queue();
    const queued = await jobOf(r.jobId);
    expect(queued.status).toBe('queued');
    expect(queued.due_in_s).toBeLessThanOrEqual(0);

    const summary = await runJobs({ onlyTenantId: tA });
    // The photoreal render and the requester's notification email (EZD-1110).
    expect(summary.done).toBe(2);
    expect(lastStubRequests('stub')).toHaveLength(1);
    const row = await renderOf(r.renderId);
    expect(row).toMatchObject({ status: 'needs_review', ran_on: 'cloud', cost_usd: '0.1400' });
    expect(Number(await balance())).toBeCloseTo(before - PHOTOREAL_PRICE, 2);
    // Nothing is left for the worker.
    expect(await claim()).toBeNull();
  });

  it('AC-EZD-1104a-3 an abandoned claim is requeued: the cloud runner retakes it when the lease expires', async () => {
    expect((await heartbeat()).status).toBe(200);
    const r = await queue();
    const job = await claim();
    expect(job?.jobId).toBe(r.jobId);

    // A heartbeat that names the claim extends its lease (positive control for "abandoned").
    const hb = await heartbeat({ jobId: job!.jobId, runId: job!.runId });
    expect(await hb.json()).toEqual({ timeoutSeconds: 60, leaseExtended: true });

    // The worker goes quiet: the lease (1 minute) runs out. Before it does, the cloud leaves the claim alone.
    expect((await runJobs({ onlyTenantId: tA })).claimed).toBe(0);
    await harnessSql()`
      update public.job set lease_expires_at = lease_expires_at - interval '61 seconds' where id = ${r.jobId}::uuid`;
    expect((await jobOf(r.jobId)).lease_in_s).toBeLessThan(0);

    const summary = await runJobs({ onlyTenantId: tA });
    expect(summary.claimed).toBeGreaterThanOrEqual(1);
    expect(lastStubRequests('stub')).toHaveLength(1);
    const retaken = await jobOf(r.jobId);
    expect(retaken.status).toBe('done');
    // One attempt: the cloud's (the worker's claim counted none), so the render was not failed.
    expect(retaken.attempts).toBe(1);
    expect(await renderOf(r.renderId)).toMatchObject({ status: 'needs_review', ran_on: 'cloud' });

    // The worker that comes back late cannot complete the retaken claim, and cannot extend it.
    const late = await completeRoute(
      post('/api/worker/complete', { jobId: job!.jobId, runId: job!.runId }, key),
    );
    expect(late.status).toBe(409);
    expect(await late.json()).toMatchObject({ error: { code: 'worker_claim_lost' } });
    const hb2 = await heartbeat({ jobId: job!.jobId, runId: job!.runId });
    expect(await hb2.json()).toEqual({ timeoutSeconds: 60, leaseExtended: false });
  });
});
