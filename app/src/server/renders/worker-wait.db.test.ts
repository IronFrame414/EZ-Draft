// EZD-3144 No worker online: jobs wait and the screen says so (2.5D build spec "Render worker": "When no worker is
// online, jobs wait in the queue and the UI says so."; audit row "Jobs wait when no worker is online ... Remove
// fallback"; AC-EZD-3144-1, -2, -3 (the database half), -4; 20261231120000_render_bundle_wait.sql). The worker routes are
// called as the worker program calls them (Authorization: Bearer <key>); the app's own job runner is runJobs, as the
// sweep and enqueue start it; the AI provider is a counting stub (CLAUDE.md rule 5). Times are moved with SQL; the
// worker timeout is the default 2 minutes (20261209120300_render_worker_routing.sql render_worker_timeout).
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
import { POST as heartbeatRoute } from '../../app/api/worker/heartbeat/route';
import type { Database } from '../db/database.types';
import { runJobs } from '../jobs/runner';
import { bundleFiles } from './paths';
import { queueRender, requestRenders, setRenderBundle } from './renders';
import { connectWorker, loadWorkerWaiting, setLocalFirst, type WorkerClaim } from './worker';

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../errors/report', () => ({
  reportError: vi.fn(async () => undefined),
  reportJobFailure: vi.fn(async () => undefined),
}));
// The cloud AI path: must never be reached for a bundle render.
const provider = vi.hoisted(() => ({ calls: 0 }));
vi.mock('./generate', () => ({
  generateRenderImage: async () => {
    provider.calls += 1;
    throw new Error('provider called');
  },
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

describe('EZD-3144 a bundle render waits for a worker and never runs on the cloud', () => {
  let release: (() => Promise<void>) | null = null;
  const tenants: string[] = [];

  async function exchange(s: Session): Promise<string> {
    const connected = await connectWorker(db(s));
    if (!connected.ok) throw new Error(connected.code);
    const res = await exchangeRoute(post('/api/worker/exchange', { token: connected.token, name: 'Office workstation' }));
    expect(res.status).toBe(200);
    return ((await res.json()) as { key: string }).key;
  }

  const heartbeat = async (key: string) => {
    const res = await heartbeatRoute(
      post(
        '/api/worker/heartbeat',
        { gpuLabel: null, gpuMemoryGb: null, workerVersion: '1.0.0', runner: 'stub', tiers: ['standard'] },
        key,
      ),
    );
    expect(res.status).toBe(200);
  };

  // A company with a connected worker that has not sent a heartbeat yet (no worker online).
  async function company(): Promise<Company> {
    const t = await createTenant();
    tenants.push(t);
    const [p] = await createProjects(t, 1);
    const m = await createMember({ tenantId: t, scope: 'all' });
    await setPermissions(t, m.membershipId, ['view_projects', 'run_standard_renders', 'settings_render_models']);
    const s = await signIn(m.email);
    const key = await exchange(s);
    return { t, p: p!, s, key };
  }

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

  async function queueAi(c: Company) {
    const made = await requestRenders(
      db(c.s),
      { projectId: c.p, tier: 'standard', style: 'Golden', inputs: {}, queue: false },
      1,
    );
    if (!made.ok) throw new Error(made.code);
    const renderId = made.renders[0]!.renderId;
    const q = await queueRender(db(c.s), renderId);
    if (!q.ok) throw new Error(q.code);
    return { renderId, jobId: q.jobId };
  }

  const claim = async (key: string): Promise<WorkerClaim | null> => {
    const res = await claimRoute(post('/api/worker/claim', {}, key));
    expect(res.status).toBe(200);
    return ((await res.json()) as { job: WorkerClaim | null }).job;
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
        { status: string; cost_usd: string | null; charged_at: Date | null; ran_on: string | null }[]
      >`select status, cost_usd::text, charged_at, ran_on from public.render where id = ${id}::uuid`
    )[0]!;

  const jobOf = async (id: string) =>
    (
      await harnessSql()<
        { status: string; attempts: number; error: string | null; run_id: string | null; started_at: Date | null }[]
      >`select status, attempts, error, run_id::text, started_at from public.job where id = ${id}::uuid`
    )[0]!;

  // The job has waited longer than the worker timeout (2 minutes): its run_after is long past.
  const waitedPastTimeout = (jobId: string) =>
    harnessSql()`update public.job set run_after = now() - interval '10 minutes',
      created_at = now() - interval '10 minutes' where id = ${jobId}::uuid`;

  const staleHeartbeat = (key: Company) =>
    harnessSql()`update public.render_worker set last_heartbeat_at = now() - interval '10 minutes'
      where tenant_id = ${key.t}::uuid and revoked_at is null`;

  const expireLease = (jobId: string) =>
    harnessSql()`update public.job set lease_expires_at = now() - interval '1 second' where id = ${jobId}::uuid`;

  const allowance = async (t: string) =>
    (await harnessSql()<{ b: string }[]>`
      select balance_usd::text as b from public.render_allowance where tenant_id = ${t}::uuid`)[0]?.b;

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

  it('AC-EZD-3144-1 with no worker heartbeat a bundle render stays pending past the timeout, no provider called, nothing charged', async () => {
    const A = await company();
    await harnessSql()`
      insert into public.render_allowance (tenant_id, amount_usd, balance_usd, refill_amount_usd)
      values (${A.t}::uuid, 50, 50, 50)`;
    const r = await queueBundle(A);
    await waitedPastTimeout(r.jobId);
    provider.calls = 0;

    const summary = await runJobs({ onlyTenantId: A.t });
    expect(summary.claimed).toBe(0);
    expect(provider.calls).toBe(0);
    expect(await jobOf(r.jobId)).toMatchObject({ status: 'queued', attempts: 0, run_id: null, started_at: null });
    expect(await renderOf(r.renderId)).toMatchObject({ status: 'pending', cost_usd: null, charged_at: null });
    expect(await allowance(A.t)).toBe('50.00');

    // A worker that went quiet (heartbeat older than the timeout) changes nothing either.
    await heartbeat(A.key);
    await staleHeartbeat(A);
    await waitedPastTimeout(r.jobId);
    expect((await runJobs({ onlyTenantId: A.t })).claimed).toBe(0);
    expect(provider.calls).toBe(0);
    expect(await jobOf(r.jobId)).toMatchObject({ status: 'queued', attempts: 0 });
    expect((await renderOf(r.renderId)).status).toBe('pending');

    // The runner did tick past the timeout: an AI render queued the same way is still taken to the cloud.
    const ai = await queueAi(A);
    await waitedPastTimeout(ai.jobId);
    expect((await runJobs({ onlyTenantId: A.t })).claimed).toBe(1);
    expect((await jobOf(ai.jobId)).attempts).toBe(1);
    expect(await jobOf(r.jobId)).toMatchObject({ status: 'queued', attempts: 0 });
    expect(await allowance(A.t)).toBe('50.00');
  });

  it('AC-EZD-3144-2 a worker that heartbeats then claims runs the same job to completion', async () => {
    const A = await company();
    const r = await queueBundle(A);
    await waitedPastTimeout(r.jobId);
    expect((await runJobs({ onlyTenantId: A.t })).claimed).toBe(0);

    await heartbeat(A.key);
    const job = await claim(A.key);
    expect(job).toMatchObject({ jobId: r.jobId, renderId: r.renderId });
    expect((await complete(A.key, job!)).status).toBe(200);
    expect(await renderOf(r.renderId)).toMatchObject({ status: 'needs_review', ran_on: 'worker', cost_usd: '0.0000' });
    expect((await jobOf(r.jobId)).status).toBe('done');
  });

  it('AC-EZD-3144-2 a claim whose lease expires goes back to the queue for a worker, not to the cloud', async () => {
    const A = await company();
    const r = await queueBundle(A);
    await heartbeat(A.key);
    const first = await claim(A.key);
    expect(first).toMatchObject({ jobId: r.jobId });
    const held = await jobOf(r.jobId);
    expect(held).toMatchObject({ status: 'running', attempts: 1 });

    // The worker goes quiet and its lease runs out: the app's runner does not retake it.
    await staleHeartbeat(A);
    await expireLease(r.jobId);
    provider.calls = 0;
    expect((await runJobs({ onlyTenantId: A.t })).claimed).toBe(0);
    expect(provider.calls).toBe(0);
    expect(await jobOf(r.jobId)).toMatchObject({ status: 'running', attempts: 1, run_id: held.run_id });

    // The worker comes back: the expired claim is returned to the queue and taken again by the worker.
    await heartbeat(A.key);
    const second = await claim(A.key);
    expect(second).toMatchObject({ jobId: r.jobId, renderId: r.renderId });
    expect(second!.runId).not.toBe(first!.runId);
    expect(await jobOf(r.jobId)).toMatchObject({ status: 'running', attempts: 2, error: 'lease_expired' });
    expect((await complete(A.key, second!)).status).toBe(200);
    expect(await renderOf(r.renderId)).toMatchObject({ status: 'needs_review', ran_on: 'worker' });
  });

  it('AC-EZD-3144-2 with Use local worker first off the worker still takes bundle renders, not AI renders', async () => {
    const A = await company();
    expect(await setLocalFirst(db(A.s), false)).toMatchObject({ ok: true });
    const ai = await queueAi(A);
    const r = await queueBundle(A);
    await heartbeat(A.key);
    expect(await claim(A.key)).toMatchObject({ jobId: r.jobId });
    expect(await claim(A.key)).toBeNull();
    expect((await jobOf(ai.jobId)).status).toBe('queued');
  });

  it('AC-EZD-3144-3 the waiting answer: yes while a bundle render is Queued and no worker is online', async () => {
    const A = await company();
    // Nothing queued: no note.
    expect(await loadWorkerWaiting(db(A.s), A.p)).toBe(false);
    // An AI render queued: it runs on the cloud, so no waiting note.
    await queueAi(A);
    expect(await loadWorkerWaiting(db(A.s), A.p)).toBe(false);
    const r = await queueBundle(A);
    expect(await loadWorkerWaiting(db(A.s), A.p)).toBe(true);
    // A worker comes online: the note goes.
    await heartbeat(A.key);
    expect(await loadWorkerWaiting(db(A.s), A.p)).toBe(false);
    // It goes quiet again: the note is back.
    await staleHeartbeat(A);
    expect(await loadWorkerWaiting(db(A.s), A.p)).toBe(true);
    // No worker connected at all also counts as none online.
    await harnessSql()`update public.render_worker set revoked_at = now() where tenant_id = ${A.t}::uuid`;
    expect(await loadWorkerWaiting(db(A.s), A.p)).toBe(true);
    // Once it is no longer Queued (here: failed), no note.
    await harnessSql()`update public.job set status = 'failed', finished_at = now() where id = ${r.jobId}::uuid`;
    expect((await renderOf(r.renderId)).status).toBe('failed');
    expect(await loadWorkerWaiting(db(A.s), A.p)).toBe(false);
  });

  it("AC-EZD-3144-4 company B's online worker never sees or claims company A's waiting job", async () => {
    const A = await company();
    const B = await company();
    const r = await queueBundle(A);
    await waitedPastTimeout(r.jobId);
    await heartbeat(B.key);
    expect(await claim(B.key)).toBeNull();
    expect(await jobOf(r.jobId)).toMatchObject({ status: 'queued', attempts: 0, run_id: null });
    expect((await renderOf(r.renderId)).status).toBe('pending');
    // B's worker being online does not count as A's: A still waits.
    expect(await loadWorkerWaiting(db(A.s), A.p)).toBe(true);
    // B's member learns nothing about A's project or its render.
    expect(await loadWorkerWaiting(db(B.s), A.p)).toBe(false);
    const theirs = await db(B.s).from('render').select('id').eq('id', r.renderId);
    expect(theirs.data ?? []).toEqual([]);
    const jobs = await db(B.s).from('job').select('id').eq('id', r.jobId);
    expect(jobs.data ?? []).toEqual([]);
    // A's own worker then takes it.
    await heartbeat(A.key);
    expect(await claim(A.key)).toMatchObject({ jobId: r.jobId });
  });
});
