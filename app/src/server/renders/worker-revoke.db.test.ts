// EZD-2240 (AC-EZD-2240-1 "... issues the connect token, shows the worker's status, last heartbeat and GPU label, and
// revokes it"; AC-EZD-2240-4 "Tests prove that a member without the permission, and another company, can neither see
// nor issue nor revoke a token"; CLAUDE.md rule 4 for public.render_worker_revoke). Settings > Render worker's Revoke
// (20270102090000_render_worker_revoke.sql): the company's worker is revoked at once, its key gets 401 on the worker
// routes, and an unused connect token stops working. Local database through the EZD-006 harness; no job rows.
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { POST as exchangeRoute } from '../../app/api/worker/exchange/route';
import { POST as heartbeatRoute } from '../../app/api/worker/heartbeat/route';
import type { Database } from '../db/database.types';
import { connectWorker, loadWorkerSummary, revokeWorker } from './worker';

// EZD-2095: the worker routes import the render completion code (it writes public.render, whose trigger queues a
// job), so this file holds the shared job-queue lock for its whole run, though it makes no job itself.
holdJobQueueSharedForFile();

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

const exchange = (token: string) =>
  exchangeRoute(post('/api/worker/exchange', { token, name: 'Office Mac' }));

const heartbeat = (key: string) =>
  heartbeatRoute(
    post(
      '/api/worker/heartbeat',
      { gpuLabel: 'Apple M4 Max', runner: 'stub', tiers: ['standard'], workerVersion: '1.0' },
      key,
    ),
  );

const liveWorkers = async (tenant: string) =>
  (
    await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.render_worker where tenant_id = ${tenant}::uuid and revoked_at is null`
  )[0]!.n;

const unusedTokens = async (tenant: string) =>
  (
    await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.render_worker_token where tenant_id = ${tenant}::uuid and used_at is null`
  )[0]!.n;

describe('EZD-2240 Revoke the render worker', () => {
  let tA = '';
  let tB = '';
  let sA: Session;
  let sB: Session;
  let sNoSetting: Session;

  async function connectAndExchange(s: Session): Promise<string> {
    const c = await connectWorker(db(s));
    if (!c.ok) throw new Error(c.code);
    const res = await exchange(c.token);
    expect(res.status).toBe(200);
    return ((await res.json()) as { key: string }).key;
  }

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    const a = await createMember({ tenantId: tA, scope: 'all' });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    const noSetting = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, ['view_projects', 'settings_render_models']);
    await setPermissions(tB, b.membershipId, ['view_projects', 'settings_render_models']);
    // Everything but the worker's switch, including See company costs.
    await setPermissions(tA, noSetting.membershipId, [
      'view_projects',
      'see_company_costs',
      'settings_company',
      'settings_defaults',
    ]);
    sA = await signIn(a.email);
    sB = await signIn(b.email);
    sNoSetting = await signIn(noSetting.email);
  }, 120000);

  afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('AC-EZD-2240-1 the card shows the worker with its heartbeat and GPU label; Revoke disconnects it at once', async () => {
    const key = await connectAndExchange(sA);
    expect((await heartbeat(key)).status).toBe(200);
    const before = await loadWorkerSummary(db(sA));
    expect(before.worker?.name).toBe('Office Mac');
    expect(before.worker?.gpuLabel).toBe('Apple M4 Max');
    expect(before.worker?.connected).toBe(true);
    expect(before.worker?.lastHeartbeatAt).not.toBeNull();

    const r = await revokeWorker(db(sA));
    expect(r).toEqual({ ok: true, revoked: true });
    expect(await liveWorkers(tA)).toBe(0);
    expect((await loadWorkerSummary(db(sA))).worker).toBeNull();
    // A revoked key gets 401 on every worker route (EZD-1104a Settled "How a key is revoked").
    expect((await heartbeat(key)).status).toBe(401);

    // Revoking with no worker is no error and says nothing was revoked.
    expect(await revokeWorker(db(sA))).toEqual({ ok: true, revoked: false });
  });

  it('AC-EZD-2240-1 Revoke also stops a connect token that was issued and not yet used', async () => {
    const c = await connectWorker(db(sA));
    if (!c.ok) throw new Error(c.code);
    expect(await unusedTokens(tA)).toBe(1);
    expect(await revokeWorker(db(sA))).toEqual({ ok: true, revoked: false });
    expect(await unusedTokens(tA)).toBe(0);
    expect((await exchange(c.token)).status).toBe(401);
  });

  it('AC-EZD-2240-4 a member without settings_render_models can neither see, issue nor revoke', async () => {
    const key = await connectAndExchange(sA);
    const tokensBefore = await unusedTokens(tA);

    await expect(loadWorkerSummary(db(sNoSetting))).rejects.toMatchObject({ code: '42501' });
    expect(await connectWorker(db(sNoSetting))).toEqual({ ok: false, code: 'permission_denied' });
    expect(await revokeWorker(db(sNoSetting))).toEqual({ ok: false, code: 'permission_denied' });

    // Nothing changed: the worker is still live, no token was made, and its key still works.
    expect(await liveWorkers(tA)).toBe(1);
    expect(await unusedTokens(tA)).toBe(tokensBefore);
    expect((await heartbeat(key)).status).toBe(200);
  });

  it("AC-EZD-2240-4 another company's member can neither see nor revoke this company's worker or token", async () => {
    const key = await connectAndExchange(sA);
    // A pending connect token of company A, as Connect worker leaves one until it is traded.
    await harnessSql()`
      insert into public.render_worker_token (tenant_id, token_hash, expires_at)
      values (${tA}::uuid, ${'f'.repeat(64)}, now() + interval '1 hour')`;
    expect(await liveWorkers(tA)).toBe(1);
    expect(await unusedTokens(tA)).toBe(1);

    // Company B sees no worker (not A's) and its Revoke touches only B.
    expect((await loadWorkerSummary(db(sB))).worker).toBeNull();
    expect(await revokeWorker(db(sB))).toEqual({ ok: true, revoked: false });
    expect(await liveWorkers(tA)).toBe(1);
    expect(await unusedTokens(tA)).toBe(1);
    expect((await heartbeat(key)).status).toBe(200);

    // B's Connect issues B's own token and leaves A's worker and token alone.
    expect((await connectWorker(db(sB))).ok).toBe(true);
    expect(await unusedTokens(tB)).toBe(1);
    expect(await liveWorkers(tA)).toBe(1);
    expect(await unusedTokens(tA)).toBe(1);
  });

  it('render_worker_revoke is not executable signed out', async () => {
    const rows = await harnessSql()<{ anon: boolean; authenticated: boolean }[]>`
      select has_function_privilege('anon', 'public.render_worker_revoke()', 'execute') as anon,
        has_function_privilege('authenticated', 'public.render_worker_revoke()', 'execute') as authenticated`;
    expect(rows[0]).toEqual({ anon: false, authenticated: true });
  });
});
