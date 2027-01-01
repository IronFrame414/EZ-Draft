// EZD-3143 Render statuses, one retry, then Failed with the error (2.5D build spec "Flow of one render" steps 3 to 6:
// "The job goes to a queue with status Queued", "The render worker takes the job (status Rendering)", "(status Done)",
// "A failure retries once, then shows Failed with the error"; AC-EZD-3143-1 to -4). The worker routes are called as
// the worker program calls them (Authorization: Bearer <key>). The stored status values stay pending, running,
// needs_review and failed; the words shown for them are the Render view's and the list's (render-view.test.tsx,
// renders-list.test.tsx).
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
import { POST as failRoute } from '../../app/api/worker/fail/route';
import { POST as heartbeatRoute } from '../../app/api/worker/heartbeat/route';
import type { Database } from '../db/database.types';
import { listRenders } from './list';
import { bundleFiles } from './paths';
import { queueRender, requestRenders, setRenderBundle } from './renders';
import { readRenderView } from './view';
import { connectWorker, newWorkerSecret, type WorkerClaim } from './worker';

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../errors/report', () => ({
  reportError: vi.fn(async () => undefined),
  reportJobFailure: vi.fn(async () => undefined),
}));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const BASE = 'http://localhost:3000';
const enc = (v: unknown) => new TextEncoder().encode(typeof v === 'string' ? v : JSON.stringify(v));

const post = (path: string, body: unknown, key?: string) =>
  new Request(`${BASE}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) },
    body: JSON.stringify(body),
  });

const GLB = new Uint8Array([0x67, 0x6c, 0x54, 0x46, 2, 0, 0, 0]);
const MATERIALS = { version: 1, entries: [] };
const SCENE =
  '{"version":1,"lights":[],"camera":{"position":[0,1.5,0],"target":[1,1.2,-1],"fov":50},"output":{"width":1920,"height":1440}}';

type Company = { t: string; p: string; s: Session; key: string };

describe('EZD-3143 a bundle render retries once, then reads Failed with the error', () => {
  let release: (() => Promise<void>) | null = null;
  const tenants: string[] = [];

  async function exchange(s: Session): Promise<string> {
    const connected = await connectWorker(db(s));
    if (!connected.ok) throw new Error(connected.code);
    const res = await exchangeRoute(post('/api/worker/exchange', { token: connected.token, name: 'Office workstation' }));
    expect(res.status).toBe(200);
    return ((await res.json()) as { key: string }).key;
  }

  const heartbeat = (key: string) =>
    heartbeatRoute(
      post(
        '/api/worker/heartbeat',
        { gpuLabel: null, gpuMemoryGb: null, workerVersion: '1.0.0', runner: 'stub', tiers: ['standard'] },
        key,
      ),
    );

  async function company(): Promise<Company> {
    const t = await createTenant();
    tenants.push(t);
    const [p] = await createProjects(t, 1);
    const m = await createMember({ tenantId: t, scope: 'all' });
    await setPermissions(t, m.membershipId, ['view_projects', 'run_standard_renders', 'settings_render_models']);
    const s = await signIn(m.email);
    const key = await exchange(s);
    expect((await heartbeat(key)).status).toBe(200);
    return { t, p: p!, s, key };
  }

  // A bundle render as the Render view makes it (EZD-3137, EZD-3138): the row, its three files, set_render_bundle, the job.
  async function queueBundle(c: Company) {
    const made = await requestRenders(
      db(c.s),
      { projectId: c.p, tier: 'standard', style: 'Golden', inputs: {}, queue: false },
      1,
    );
    if (!made.ok) throw new Error(made.code);
    const renderId = made.renders[0]!.renderId;
    const files = bundleFiles({ tenantId: c.t, projectId: c.p, renderId });
    const bucket = db(c.s).storage.from('renders');
    for (const [p, bytes, type] of [
      [files.gltf, GLB, 'model/gltf-binary'],
      [files.materials, enc(MATERIALS), 'application/json'],
      [files.scene, enc(SCENE), 'application/json'],
    ] as const) {
      const signed = await bucket.createSignedUploadUrl(p);
      expect(signed.error, p).toBeNull();
      const up = await bucket.uploadToSignedUrl(p, signed.data!.token, new Blob([bytes as BlobPart], { type }), {
        contentType: type,
      });
      expect(up.error, p).toBeNull();
    }
    expect((await setRenderBundle(db(c.s), renderId, 'final')).ok).toBe(true);
    const q = await queueRender(db(c.s), renderId);
    if (!q.ok) throw new Error(q.code);
    return { renderId, jobId: q.jobId };
  }

  const claim = async (key: string): Promise<WorkerClaim | null> => {
    const res = await claimRoute(post('/api/worker/claim', {}, key));
    expect(res.status).toBe(200);
    return ((await res.json()) as { job: WorkerClaim | null }).job;
  };

  const fail = (key: string, body: Record<string, unknown>) => failRoute(post('/api/worker/fail', body, key));

  const failClaim = async (key: string, job: WorkerClaim, code: string) => {
    const res = await fail(key, { jobId: job.jobId, runId: job.runId, code });
    expect(res.status).toBe(200);
    return ((await res.json()) as { status: string }).status;
  };

  const complete = async (key: string, job: WorkerClaim) => {
    const image = new Uint8Array(
      await sharp({ create: { width: 800, height: 600, channels: 3, background: { r: 90, g: 120, b: 150 } } })
        .png()
        .toBuffer(),
    );
    const up = await adminDb()
      .storage.from('renders')
      .uploadToSignedUrl(job.upload.path, job.upload.token, image, { contentType: 'image/png' });
    expect(up.error).toBeNull();
    return completeRoute(post('/api/worker/complete', { jobId: job.jobId, runId: job.runId }, key));
  };

  const renderOf = async (id: string) =>
    (
      await harnessSql()<
        { status: string; error_text: string | null; cost_usd: string | null; charged_at: Date | null; ran_on: string | null }[]
      >`select status, error_text, cost_usd::text, charged_at, ran_on from public.render where id = ${id}::uuid`
    )[0]!;

  const jobOf = async (id: string) =>
    (
      await harnessSql()<{ status: string; attempts: number; max_attempts: number; error: string | null }[]>`
        select status, attempts, max_attempts, error from public.job where id = ${id}::uuid`
    )[0]!;

  const expireLease = (jobId: string) =>
    harnessSql()`update public.job set lease_expires_at = now() - interval '1 second' where id = ${jobId}::uuid`;

  const errorCode = async (res: Response) => ((await res.json()) as { error: { code: string } }).error.code;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    await waitForStorageReady({ withinMs: 5000 });
  }, 60000);

  afterAll(async () => {
    try {
      if (tenants.length > 0) {
        const rows = await harnessSql()<{ name: string }[]>`
          select name from storage.objects
          where bucket_id = 'renders' and split_part(name, '/', 1) = any(${tenants}::text[])`;
        if (rows.length > 0) await adminDb().storage.from('renders').remove(rows.map((r) => r.name));
        await harnessSql()`delete from public.job where tenant_id = any(${tenants}::uuid[])`;
      }
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('AC-EZD-3143-1 one failure goes back to Queued, is claimed again, and on success reads Done', async () => {
    const A = await company();
    const r = await queueBundle(A);
    expect((await renderOf(r.renderId)).status).toBe('pending');
    expect(await jobOf(r.jobId)).toMatchObject({ status: 'queued', attempts: 0, max_attempts: 2 });

    const first = await claim(A.key);
    expect(first).toMatchObject({ jobId: r.jobId, renderId: r.renderId });
    expect((await renderOf(r.renderId)).status).toBe('running');
    expect(await jobOf(r.jobId)).toMatchObject({ status: 'running', attempts: 1 });

    expect(await failClaim(A.key, first!, 'runner_failed')).toBe('queued');
    expect(await renderOf(r.renderId)).toMatchObject({ status: 'pending', error_text: null });
    expect(await jobOf(r.jobId)).toMatchObject({ status: 'queued', attempts: 1, error: 'runner_failed' });
    // The first claim's run no longer holds it.
    expect((await complete(A.key, first!)).status).toBe(409);

    const second = await claim(A.key);
    expect(second).toMatchObject({ jobId: r.jobId, renderId: r.renderId });
    expect(second!.runId).not.toBe(first!.runId);
    expect(await jobOf(r.jobId)).toMatchObject({ status: 'running', attempts: 2 });
    expect((await complete(A.key, second!)).status).toBe(200);
    // Done is the finished status; the approval flow after it is unchanged (needs_review).
    expect(await renderOf(r.renderId)).toMatchObject({ status: 'needs_review', ran_on: 'worker' });
    expect((await jobOf(r.jobId)).status).toBe('done');
  });

  it("AC-EZD-3143-1 two failures read Failed with the second failure's code, and no third claim is offered", async () => {
    const A = await company();
    const r = await queueBundle(A);
    const first = await claim(A.key);
    expect(await failClaim(A.key, first!, 'bundle_download_failed')).toBe('queued');
    const second = await claim(A.key);
    expect(second).toMatchObject({ jobId: r.jobId });
    expect(await failClaim(A.key, second!, 'upload_failed')).toBe('failed');
    expect(await renderOf(r.renderId)).toMatchObject({ status: 'failed', error_text: 'upload_failed' });
    expect(await jobOf(r.jobId)).toMatchObject({ status: 'failed', attempts: 2, error: 'upload_failed' });
    expect(await claim(A.key)).toBeNull();
    // The Render view and the renders list read it as a failed bundle render with that code.
    const view = await readRenderView(db(A.s), A.p, r.renderId, { canSeeCosts: false });
    expect(view).toMatchObject({ status: 'failed', bundle: true, errorText: 'upload_failed' });
    const list = await listRenders(db(A.s), A.p, { kind: 'all' });
    expect(list.renders.find((x) => x.id === r.renderId)).toMatchObject({
      status: 'failed',
      bundle: true,
      errorText: 'upload_failed',
    });
    // A third report of the finished claim is refused.
    const again = await fail(A.key, { jobId: second!.jobId, runId: second!.runId, code: 'runner_failed' });
    expect(again.status).toBe(409);
  });

  it('AC-EZD-3143-2 a claim whose lease runs out counts as the first failure; a second runs out to Failed', async () => {
    const A = await company();
    const r = await queueBundle(A);
    const first = await claim(A.key);
    expect(first).toMatchObject({ jobId: r.jobId });
    await expireLease(r.jobId);
    // The next claim takes it back for its one retry.
    const second = await claim(A.key);
    expect(second).toMatchObject({ jobId: r.jobId, renderId: r.renderId });
    expect(second!.runId).not.toBe(first!.runId);
    expect(await jobOf(r.jobId)).toMatchObject({ status: 'running', attempts: 2, error: 'lease_expired' });
    // The run whose lease ran out cannot report or complete any more.
    expect((await fail(A.key, { jobId: first!.jobId, runId: first!.runId, code: 'runner_failed' })).status).toBe(409);

    await expireLease(r.jobId);
    expect(await claim(A.key)).toBeNull();
    expect(await renderOf(r.renderId)).toMatchObject({ status: 'failed', error_text: 'lease_expired' });
    expect(await jobOf(r.jobId)).toMatchObject({ status: 'failed', attempts: 2 });
  });

  it('AC-EZD-3143-2 an AI render job still has max_attempts 1, and its worker claim counts no attempt', async () => {
    const A = await company();
    const made = await requestRenders(
      db(A.s),
      { projectId: A.p, tier: 'standard', style: 'Golden', inputs: {}, queue: false },
      1,
    );
    if (!made.ok) throw new Error(made.code);
    const q = await queueRender(db(A.s), made.renders[0]!.renderId);
    if (!q.ok) throw new Error(q.code);
    expect(await jobOf(q.jobId)).toMatchObject({ status: 'queued', attempts: 0, max_attempts: 1 });
    // Not a bundle render: no bundle flag on the list row.
    const rows = (await listRenders(db(A.s), A.p, { kind: 'all' })).renders;
    expect(rows.find((x) => x.id === made.renders[0]!.renderId)?.bundle).toBeUndefined();
    const job = await claim(A.key);
    expect(job).toMatchObject({ jobId: q.jobId });
    expect(await jobOf(q.jobId)).toMatchObject({ status: 'running', attempts: 0, max_attempts: 1 });
    // The fail route is for bundle renders only: an AI claim is not the worker's to fail.
    expect((await fail(A.key, { jobId: job!.jobId, runId: job!.runId, code: 'runner_failed' })).status).toBe(409);
    // Its lease running out is not swept by the worker: the cloud runner retakes it as before (EZD-1104a).
    await expireLease(q.jobId);
    expect(await claim(A.key)).toBeNull();
    expect(await jobOf(q.jobId)).toMatchObject({ status: 'running', attempts: 0 });
    expect((await renderOf(made.renders[0]!.renderId)).status).toBe('running');
  });

  it("AC-EZD-3143-3 render_worker_fail refuses a wrong or revoked key, a claim it does not hold, and another company's key", async () => {
    const A = await company();
    const B = await company();
    const r = await queueBundle(A);
    const job = (await claim(A.key))!;
    const body = { jobId: job.jobId, runId: job.runId, code: 'runner_failed' };

    // No key, a malformed one and a well-formed key no worker holds.
    expect((await failRoute(post('/api/worker/fail', body))).status).toBe(401);
    const wrong = await fail(newWorkerSecret(), body);
    expect(wrong.status).toBe(401);
    expect(await errorCode(wrong)).toBe('worker_key_invalid');
    // Company B's worker with A's job and run.
    const other = await fail(B.key, body);
    expect(other.status).toBe(409);
    expect(await errorCode(other)).toBe('worker_claim_lost');
    // A's own worker with a run it does not hold, and with a job id that is not a job.
    expect((await fail(A.key, { ...body, runId: randomUUID() })).status).toBe(409);
    expect((await fail(A.key, { ...body, jobId: randomUUID() })).status).toBe(409);
    // A code outside the list.
    expect((await fail(A.key, { ...body, code: 'anything' })).status).toBe(400);
    // None of those touched the render or the job.
    expect((await renderOf(r.renderId)).status).toBe('running');
    expect(await jobOf(r.jobId)).toMatchObject({ status: 'running', attempts: 1, error: null });

    // Connect worker again: the old key is revoked at once and refused.
    const old = A.key;
    A.key = await exchange(A.s);
    const revoked = await fail(old, body);
    expect(revoked.status).toBe(401);
    expect(await errorCode(revoked)).toBe('worker_key_invalid');
    expect(await renderOf(r.renderId)).toMatchObject({ status: 'running', error_text: null });
  });

  it("AC-EZD-3143-3 a member of company B cannot see company A's failed render or its error", async () => {
    const A = await company();
    const B = await company();
    const r = await queueBundle(A);
    expect(await failClaim(A.key, (await claim(A.key))!, 'runner_failed')).toBe('queued');
    expect(await failClaim(A.key, (await claim(A.key))!, 'bundle_image_path_invalid')).toBe('failed');

    const own = await db(A.s).from('render').select('status, error_text').eq('id', r.renderId);
    expect(own.error).toBeNull();
    expect(own.data).toEqual([{ status: 'failed', error_text: 'bundle_image_path_invalid' }]);
    const theirs = await db(B.s).from('render').select('status, error_text').eq('id', r.renderId);
    expect(theirs.error).toBeNull();
    expect(theirs.data).toEqual([]);
    const jobs = await db(B.s).from('job').select('id, error').eq('id', r.jobId);
    expect(jobs.data ?? []).toEqual([]);
  });

  it('AC-EZD-3143-4 a failed or retried bundle render has no cost and draws no allowance or credits', async () => {
    const A = await company();
    // A billed company (credits apply) with a dollar allowance.
    await harnessSql()`
      insert into public.billing_account (tenant_id, stripe_customer_id, status)
      values (${A.t}::uuid, ${'cus_t' + randomUUID().replace(/-/g, '')}, 'active')`;
    await harnessSql()`
      insert into public.render_tier_model (tenant_id, tier, provider, model_id, output_size, cost_usd_per_render)
      values (${A.t}::uuid, 'standard', 'stub', 'stub-image', '2k', 0.25)
      on conflict (tenant_id, tier) do update set cost_usd_per_render = excluded.cost_usd_per_render`;
    await harnessSql()`
      insert into public.render_allowance (tenant_id, amount_usd, balance_usd, refill_amount_usd)
      values (${A.t}::uuid, 50, 50, 50)`;
    const balance = async () =>
      (await harnessSql()<{ b: string }[]>`
        select balance_usd::text as b from public.render_allowance where tenant_id = ${A.t}::uuid`)[0]!.b;
    const uses = async (renderId: string) =>
      (await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.render_credit where render_id = ${renderId}::uuid`)[0]!.n;

    // Retried, then done on the worker: $0.00, nothing drawn.
    const retried = await queueBundle(A);
    expect(await failClaim(A.key, (await claim(A.key))!, 'runner_failed')).toBe('queued');
    expect((await complete(A.key, (await claim(A.key))!)).status).toBe(200);
    expect(await renderOf(retried.renderId)).toMatchObject({ status: 'needs_review', cost_usd: '0.0000' });
    expect(await uses(retried.renderId)).toBe(0);

    // Failed twice: no cost, never charged.
    const failed = await queueBundle(A);
    expect(await failClaim(A.key, (await claim(A.key))!, 'runner_failed')).toBe('queued');
    expect(await failClaim(A.key, (await claim(A.key))!, 'runner_failed')).toBe('failed');
    expect(await renderOf(failed.renderId)).toMatchObject({ status: 'failed', cost_usd: null, charged_at: null });
    expect(await uses(failed.renderId)).toBe(0);

    expect(await balance()).toBe('50.00');
  });
});
