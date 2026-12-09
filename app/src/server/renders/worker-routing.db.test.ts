// EZD-1104a (vault/build/assumptions/EZD-1104a.md Settled "AC added": "Connect worker shows a token once; a second
// exchange of the same token fails; a revoked key gets 401 on heartbeat" and "a worker heartbeat in one company never
// routes another company's job" (database test); "Where the one-time token lives" (1 hour, single use); "How a key
// is revoked"; "A stub runner must never take production renders"; "Where "Use local worker first" is stored" (no row
// reads as on); "Card numbers"; Settled "Who may connect a worker" (settings_render_models; dollars only with See
// company costs); CLAUDE.md rule 4: render_worker, render_worker_token and render_worker_setting are isolated per
// company). Local database through the EZD-006 harness; times moved with SQL.
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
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
import { POST as claimRoute } from '../../app/api/worker/claim/route';
import { POST as exchangeRoute } from '../../app/api/worker/exchange/route';
import { POST as heartbeatRoute } from '../../app/api/worker/heartbeat/route';
import type { Database } from '../db/database.types';
import { saveRenderModelsSettings } from '../render-settings/render-settings';
import { requestRender } from './renders';
import {
  connectWorker,
  hashWorkerSecret,
  loadWorkerOffline,
  loadWorkerSummary,
  setLocalFirst,
  workerDbClient,
  workerHeartbeat,
} from './worker';

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../errors/report', () => ({
  reportError: vi.fn(async () => undefined),
  reportJobFailure: vi.fn(async () => undefined),
}));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;
const BASE = 'http://localhost:3000';
const ALL_TIERS = ['fast', 'standard', 'photoreal'] as const;

const post = (path: string, body: unknown, key?: string) =>
  new Request(`${BASE}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(key ? { authorization: `Bearer ${key}` } : {}),
    },
    body: JSON.stringify(body),
  });

const exchange = (token: string) =>
  exchangeRoute(post('/api/worker/exchange', { token, name: 'Office workstation' }));

const heartbeat = (key: string) =>
  heartbeatRoute(
    post('/api/worker/heartbeat', { runner: 'stub', tiers: ALL_TIERS, workerVersion: '1.0' }, key),
  );

const dueInSeconds = async (jobId: string) =>
  (
    await harnessSql()<{ s: number }[]>`
      select extract(epoch from (run_after - now()))::float8 as s from public.job where id = ${jobId}::uuid`
  )[0]!.s;

describe('EZD-1104a local worker: tokens, keys and routing', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let tB = '';
  let pA = '';
  let pB = '';
  let sA: Session;
  let sB: Session;
  let sNoCosts: Session;
  let sNoSetting: Session;

  async function connectAndExchange(s: Session): Promise<string> {
    const c = await connectWorker(db(s));
    if (!c.ok) throw new Error(c.code);
    const res = await exchange(c.token);
    expect(res.status).toBe(200);
    return ((await res.json()) as { key: string }).key;
  }

  const queueFast = async (s: Session, projectId: string) => {
    const r = await requestRender(db(s), { projectId, tier: 'fast' });
    if (!r.ok) throw new Error(r.code);
    return r as { renderId: string; jobId: string };
  };

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    [pB] = await createProjects(tB, 1);
    const perms = [
      'view_projects',
      'run_fast_renders',
      'settings_render_models',
      'see_company_costs',
    ] as const;
    const a = await createMember({ tenantId: tA, scope: 'all' });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    const noCosts = await createMember({ tenantId: tA, scope: 'all' });
    const noSetting = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, perms);
    await setPermissions(tB, b.membershipId, perms);
    await setPermissions(tA, noCosts.membershipId, ['view_projects', 'settings_render_models']);
    await setPermissions(tA, noSetting.membershipId, ['view_projects', 'see_company_costs']);
    sA = await signIn(a.email);
    sB = await signIn(b.email);
    sNoCosts = await signIn(noCosts.email);
    sNoSetting = await signIn(noSetting.email);
    for (const s of [sA, sB]) {
      const saved = await saveRenderModelsSettings(db(s), {
        tiers: [
          { tier: 'fast', model: 'gemini-3.1-flash-lite-image-1k' },
          { tier: 'standard', model: 'gemini-3.1-flash-image-2k' },
          { tier: 'photoreal', model: 'stub-image-1k' },
        ],
      });
      expect(saved.ok).toBe(true);
    }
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

  it('Connect worker shows a token once: only its hash is stored, and a second exchange of it fails', async () => {
    const c = await connectWorker(db(sA));
    if (!c.ok) throw new Error(c.code);
    expect(c.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const stored = await harnessSql()<{ token_hash: string; ttl: number }[]>`
      select token_hash, extract(epoch from (expires_at - created_at))::int as ttl
      from public.render_worker_token where tenant_id = ${tA}::uuid and used_at is null`;
    // The hash only, for 1 hour.
    expect(stored).toEqual([{ token_hash: hashWorkerSecret(c.token), ttl: 3600 }]);

    const first = await exchange(c.token);
    expect(first.status).toBe(200);
    const body = (await first.json()) as { key: string; company: string };
    expect(body.key).toMatch(/^[A-Za-z0-9_-]{43}$/);
    const worker = await harnessSql()<{ key_hash: string; name: string }[]>`
      select key_hash, name from public.render_worker where tenant_id = ${tA}::uuid and revoked_at is null`;
    expect(worker).toEqual([{ key_hash: hashWorkerSecret(body.key), name: 'Office workstation' }]);

    const second = await exchange(c.token);
    expect(second.status).toBe(401);
    expect(await second.json()).toMatchObject({ error: { code: 'worker_token_invalid' } });
  });

  it('an expired token fails', async () => {
    const c = await connectWorker(db(sA));
    if (!c.ok) throw new Error(c.code);
    await harnessSql()`
      update public.render_worker_token set expires_at = now() - interval '1 second'
      where token_hash = ${hashWorkerSecret(c.token)}`;
    expect((await exchange(c.token)).status).toBe(401);
  });

  it('a revoked key gets 401 on heartbeat and claim; no key at all gets 401', async () => {
    const oldKey = await connectAndExchange(sA);
    expect((await heartbeat(oldKey)).status).toBe(200);
    // Connect worker again: the current worker is disconnected at once.
    const c = await connectWorker(db(sA));
    expect(c).toMatchObject({ ok: true, revoked: true });
    const hb = await heartbeat(oldKey);
    expect(hb.status).toBe(401);
    expect(await hb.json()).toMatchObject({ error: { code: 'worker_key_invalid' } });
    expect((await claimRoute(post('/api/worker/claim', {}, oldKey))).status).toBe(401);
    expect((await claimRoute(post('/api/worker/claim', {}))).status).toBe(401);
    expect((await heartbeatRoute(post('/api/worker/heartbeat', { tiers: [] }))).status).toBe(401);
  });

  it("a worker heartbeat in one company never routes another company's job", async () => {
    // Company B has a fresh worker serving every tier; company A has none connected.
    const keyB = await connectAndExchange(sB);
    expect((await heartbeat(keyB)).status).toBe(200);
    await connectWorker(db(sA));

    const a = await queueFast(sA, pA);
    // A's job is not held for any worker: it is due now for the cloud.
    expect(await dueInSeconds(a.jobId)).toBeLessThanOrEqual(0);
    // B's worker never claims A's job.
    const claimed = await claimRoute(post('/api/worker/claim', {}, keyB));
    expect(await claimed.json()).toEqual({ job: null });
    const [job] = await harnessSql()<{ status: string }[]>`
      select status from public.job where id = ${a.jobId}::uuid`;
    expect(job!.status).toBe('queued');

    // B's own job is held for B's worker and claimed by it.
    const b = await queueFast(sB, pB);
    expect(await dueInSeconds(b.jobId)).toBeGreaterThan(100);
    const claimedB = await claimRoute(post('/api/worker/claim', {}, keyB));
    expect(await claimedB.json()).toMatchObject({ job: { jobId: b.jobId } });
    await harnessSql()`delete from public.job where id = any(${[a.jobId, b.jobId]}::uuid[])`;
  });

  it('with Use local worker first off, renders go to the cloud and the worker gets none', async () => {
    const key = await connectAndExchange(sA);
    expect((await heartbeat(key)).status).toBe(200);
    expect(await setLocalFirst(db(sA), false)).toEqual({ ok: true });
    const r = await queueFast(sA, pA);
    expect(await dueInSeconds(r.jobId)).toBeLessThanOrEqual(0);
    expect(await (await claimRoute(post('/api/worker/claim', {}, key))).json()).toEqual({
      job: null,
    });

    // Back on (no row reads as on; the saved row is on again): renders wait for the worker.
    expect(await setLocalFirst(db(sA), true)).toEqual({ ok: true });
    const r2 = await queueFast(sA, pA);
    expect(await dueInSeconds(r2.jobId)).toBeGreaterThan(100);
    await harnessSql()`delete from public.job where id = any(${[r.jobId, r2.jobId]}::uuid[])`;
  });

  it('a stub runner in production is never routed renders', async () => {
    const key = await connectAndExchange(sA);
    await workerHeartbeat(
      workerDbClient(),
      key,
      { gpuLabel: null, gpuMemoryGb: null, workerVersion: '1.0', runner: 'stub', tiers: ['fast'] },
      true,
    );
    const r = await queueFast(sA, pA);
    expect(await dueInSeconds(r.jobId)).toBeLessThanOrEqual(0);
    expect(await (await claimRoute(post('/api/worker/claim', {}, key))).json()).toEqual({
      job: null,
    });
    const s = await loadWorkerSummary(db(sA));
    expect(s.worker).toMatchObject({ runner: 'stub', routable: false, connected: true });
    await harnessSql()`delete from public.job where id = ${r.jobId}::uuid`;
  });

  it('the card numbers: status, queue and the period counts; dollars only with See company costs', async () => {
    const key = await connectAndExchange(sA);
    // Not heard from yet: Offline.
    expect((await loadWorkerSummary(db(sA))).worker).toMatchObject({
      name: 'Office workstation',
      connected: false,
    });
    await heartbeatRoute(
      post(
        '/api/worker/heartbeat',
        {
          gpuLabel: 'RTX 4090',
          gpuMemoryGb: 24,
          workerVersion: '1.0',
          runner: 'stub',
          tiers: ['fast'],
        },
        key,
      ),
    );
    const r = await queueFast(sA, pA);
    // Two finished renders this period (no allowance row: all time): one on the worker, one on the cloud at $0.75.
    const finished = async (ranOn: 'worker' | 'cloud', cost: number, no: number) => {
      const id = randomUUID();
      const dir = `${tA}/${pA}/${id}`;
      await harnessSql()`
        insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, status, ran_on,
          cost_usd, output_path, preview_path, thumb_path)
        select ${id}::uuid, tenant_id, project_id, model_version_id, tier, render_no + ${no}, 'needs_review',
          ${ranOn}, ${cost}, ${dir + '/full.png'}, ${dir + '/1600.jpg'}, ${dir + '/400.jpg'}
        from public.render where id = ${r.renderId}::uuid`;
    };
    await finished('worker', 0.5, 100);
    await finished('cloud', 0.75, 101);

    const s = await loadWorkerSummary(db(sA));
    expect(s.worker).toMatchObject({
      name: 'Office workstation',
      gpuLabel: 'RTX 4090',
      gpuMemoryGb: 24,
      workerVersion: '1.0',
      runner: 'stub',
      tiers: ['fast'],
      routable: true,
      connected: true,
    });
    expect(s).toMatchObject({
      localFirst: true,
      timeoutMinutes: 2,
      queue: 1,
      localJobs: 1,
      periodRenders: 2,
      cloudRuns: 1,
      cloudUsd: 0.75,
    });

    // Without See company costs the dollar key is never sent.
    const plain = await loadWorkerSummary(db(sNoCosts));
    expect(plain.cloudRuns).toBe(1);
    expect('cloudUsd' in plain).toBe(false);

    // Without settings_render_models: no card, no token, no switch.
    await expect(loadWorkerSummary(db(sNoSetting))).rejects.toMatchObject({ code: '42501' });
    expect(await connectWorker(db(sNoSetting))).toEqual({ ok: false, code: 'permission_denied' });
    expect(await setLocalFirst(db(sNoSetting), false)).toEqual({
      ok: false,
      code: 'permission_denied',
    });
    await harnessSql()`delete from public.job where id = ${r.jobId}::uuid`;
  });

  it('the Render screen note: any member learns only that the connected worker is offline with local first on', async () => {
    const key = await connectAndExchange(sA);
    // Exchanged but not heard from yet: offline. A member without settings_render_models may read it.
    expect(await loadWorkerOffline(db(sNoSetting))).toBe(true);
    expect((await heartbeat(key)).status).toBe(200);
    expect(await loadWorkerOffline(db(sNoSetting))).toBe(false);
    // Past the timeout (Defaults default 2 minutes): offline.
    await harnessSql()`
      update public.render_worker set last_heartbeat_at = now() - interval '121 seconds'
      where tenant_id = ${tA}::uuid and revoked_at is null`;
    expect(await loadWorkerOffline(db(sA))).toBe(true);
    // Company B's member never sees A's worker.
    const keyB = await connectAndExchange(sB);
    expect((await heartbeat(keyB)).status).toBe(200);
    expect(await loadWorkerOffline(db(sB))).toBe(false);
    // Switch off: no note.
    expect(await setLocalFirst(db(sA), false)).toEqual({ ok: true });
    expect(await loadWorkerOffline(db(sA))).toBe(false);
    expect(await setLocalFirst(db(sA), true)).toEqual({ ok: true });
  });

  it('no API role reads or writes the worker tables directly', async () => {
    const workers = await db(sA).from('render_worker').select('*');
    expect(workers.data ?? []).toEqual([]);
    const tokens = await db(sA).from('render_worker_token').select('*');
    expect(tokens.data ?? []).toEqual([]);
    const put = await db(sA)
      .from('render_worker_setting')
      .upsert({ tenant_id: tA, local_first: false });
    expect(put.error).not.toBeNull();
  });
});

describe('EZD-1104a tenant isolation', () => {
  describeTenantIsolation('render_worker', {
    makeRow: (tenantId) => ({
      tenant_id: tenantId,
      name: 'Office workstation',
      key_hash: hashWorkerSecret(`${tenantId}-${Math.random()}`),
    }),
  });
  describeTenantIsolation('render_worker_token', {
    makeRow: (tenantId) => ({
      tenant_id: tenantId,
      token_hash: hashWorkerSecret(`${tenantId}-${Math.random()}`),
      expires_at: new Date(Date.now() + 3600_000).toISOString(),
    }),
  });
  describeTenantIsolation('render_worker_setting', {
    makeRow: (tenantId) => ({ tenant_id: tenantId, local_first: false }),
  });
});
