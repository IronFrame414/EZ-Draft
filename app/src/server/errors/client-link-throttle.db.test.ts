// EZD-2101 (AC-EZD-2101-1, AC-EZD-2101-3; security audit 2026-12-11 N1, external audit X14 (c); Q-0276;
// vault/build/assumptions/EZD-2101.md), local database. The client link routes take slots from a per-address count of
// their own: client_link_take (anon only, gated), 600 per key per rolling hour (the limit written in the assumptions
// file), kept apart from the error tunnel's 60 (Q-0276) by the row's scope and by the key's own prefix. Expected
// numbers: 60 from Q-0276, 600 from the assumptions file. Holds the error-alert lock for the whole file, because the
// tunnel tests clear error_tunnel_throttle (resolve/route.test.ts does the same).
// AC-EZD-2101-4 (the gate passes): the gate's test step runs this file with the app Vitest project (and with it
// client-verify-address.db.test.ts and the client page's page.test.tsx), so the gate fails when a client route stops
// taking its slot from the client count, when the two counts share slots, or when the limit is not 600.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { holdErrorAlertLock } from '../../../test-harness/errors/alert-lock';
import { throttleTestAddresses } from '../../../test-harness/errors/throttle-address';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import {
  anonDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { GET as PAGE_DATA } from '../../app/api/c/[token]/route';
import { GET as COMMENTS, POST as COMMENT } from '../../app/api/c/[token]/comments/route';
import { POST as APPROVE } from '../../app/api/c/[token]/approve/route';
import { GET as RENDERS } from '../../app/api/c/[token]/renders/route';
import { GET as SHEETS } from '../../app/api/c/[token]/sheets/route';
import { POST as CHOOSE } from '../../app/api/c/[token]/selections/route';
import { GET as SELECTIONS_PDF } from '../../app/api/c/[token]/selections-pdf/route';
import { POST as VERIFY } from '../../app/api/c/[token]/verify-email/route';
import { POST as RESOLVE } from '../../app/api/share-links/resolve/route';
import { clientIp, throttleKey } from '../auth/throttle';
import type { Database } from '../db/database.types';
import { CLIENT_LINK_LIMIT, clientLinkAllows, clientLinkKey, clientLinkTake } from './client-link-throttle';
import { tunnelAllows } from './tunnel-throttle';

const TOKEN = 'Z'.repeat(43);
const freshKey = () => randomBytes(32).toString('hex');
// EZD-2160: addresses no other test file uses, never repeated in this file (throttle-address.ts).
const address = throttleTestAddresses();
const from = (x: string) => new Headers({ 'x-forwarded-for': x });
// The tunnel's key of an address (tunnel-throttle.ts) and the client routes' key of the same address.
const tunnelKeyOf = (x: string) => throttleKey('ip', clientIp(from(x), {}) as string);
const clientKeyOf = (x: string) => throttleKey('ip', `client-link:${clientIp(from(x), {}) as string}`);

type Scope = 'tunnel' | 'client';

async function prefill(key: string, scope: Scope, n: number, ageSeconds = 0): Promise<void> {
  await harnessSql()`
    insert into public.error_tunnel_throttle (key_hash, scope, at)
    select ${key}, ${scope}, now() - make_interval(secs => ${ageSeconds})
    from generate_series(1, ${n})`;
}

async function slots(key: string, scope: Scope): Promise<number> {
  const rows = await harnessSql()<{ n: number }[]>`
    select count(*)::int as n from public.error_tunnel_throttle where key_hash = ${key} and scope = ${scope}`;
  return rows[0].n;
}

async function take(fn: 'client_link_take' | 'error_tunnel_take', key: string | null, events: number | null) {
  return anonDb({ gate: true }).rpc(fn, { p_ip_key: key, p_events: events });
}

const ctx = { params: Promise.resolve({ token: TOKEN }) };
const get = (path: string, x: string) => new Request(`http://localhost:3000${path}`, { headers: from(x) });
const post = (path: string, x: string, body: unknown) =>
  new Request(`http://localhost:3000${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-forwarded-for': x },
    body: JSON.stringify(body),
  });

// AC-EZD-2101-1: the eight /api/c/<token> routes (comments has two methods) and /api/share-links/resolve.
const ROUTES: { name: string; call: (x: string) => Promise<Response> }[] = [
  { name: 'GET /api/c/[token]', call: (x) => PAGE_DATA(get(`/api/c/${TOKEN}`, x), ctx) },
  { name: 'GET /api/c/[token]/comments', call: (x) => COMMENTS(get(`/api/c/${TOKEN}/comments`, x), ctx) },
  { name: 'POST /api/c/[token]/comments', call: (x) => COMMENT(post(`/api/c/${TOKEN}/comments`, x, {}), ctx) },
  { name: 'POST /api/c/[token]/approve', call: (x) => APPROVE(post(`/api/c/${TOKEN}/approve`, x, {}), ctx) },
  { name: 'GET /api/c/[token]/renders', call: (x) => RENDERS(get(`/api/c/${TOKEN}/renders`, x), ctx) },
  { name: 'GET /api/c/[token]/sheets', call: (x) => SHEETS(get(`/api/c/${TOKEN}/sheets`, x), ctx) },
  { name: 'POST /api/c/[token]/selections', call: (x) => CHOOSE(post(`/api/c/${TOKEN}/selections`, x, {}), ctx) },
  {
    name: 'GET /api/c/[token]/selections-pdf',
    call: (x) => SELECTIONS_PDF(get(`/api/c/${TOKEN}/selections-pdf`, x), ctx),
  },
  {
    name: 'POST /api/c/[token]/verify-email',
    call: (x) => VERIFY(post(`/api/c/${TOKEN}/verify-email`, x, {}), ctx),
  },
  {
    name: 'POST /api/share-links/resolve',
    call: (x) => RESOLVE(post('/api/share-links/resolve', x, { token: TOKEN })),
  },
];

describe('EZD-2101 the client link routes have their own per-address count', () => {
  let release: () => Promise<void>;
  let releaseJobQueue: (() => Promise<void>) | undefined;
  let a: Session;
  let b: Session;
  const used: string[] = [];

  const track = (key: string) => {
    used.push(key);
    return key;
  };
  function fresh(): { x: string; tunnelKey: string; clientKey: string } {
    const x = address();
    return { x, tunnelKey: track(tunnelKeyOf(x)), clientKey: track(clientKeyOf(x)) };
  }

  beforeAll(async () => {
    release = await holdErrorAlertLock();
    releaseJobQueue = await holdJobQueueShared();
    const one = await createMember({ tenantId: await createTenant(), scope: 'all' });
    const two = await createMember({ tenantId: await createTenant(), scope: 'all' });
    a = await signIn(one.email);
    b = await signIn(two.email);
  }, 240000);

  afterAll(async () => {
    try {
      if (used.length > 0) {
        await harnessSql()`delete from public.error_tunnel_throttle where key_hash in ${harnessSql()(used)}`;
      }
      await cleanup();
      await closeHarness();
    } finally {
      await releaseJobQueue?.();
      await release();
    }
  });

  it('AC-EZD-2101-1 the client limit is 600 an hour, higher than the tunnel limit of 60 (Q-0276)', () => {
    expect(CLIENT_LINK_LIMIT).toBe(600);
    expect(CLIENT_LINK_LIMIT).toBeGreaterThan(60);
  });

  it('client_link_take gives 600 slots per key in a rolling hour, then refuses and writes nothing', async () => {
    const key = track(freshKey());
    await prefill(key, 'client', 599);
    expect((await take('client_link_take', key, 1)).data).toBe(true);
    expect(await slots(key, 'client')).toBe(600);
    expect((await take('client_link_take', key, 1)).data).toBe(false);
    expect(await slots(key, 'client')).toBe(600);
    // Another key is not held back, and slots older than an hour are free again.
    expect((await take('client_link_take', track(freshKey()), 1)).data).toBe(true);
    const old = track(freshKey());
    await prefill(old, 'client', 600, 3601);
    expect((await take('client_link_take', old, 1)).data).toBe(true);
    expect(await slots(old, 'client')).toBe(1);
  });

  it('AC-EZD-2101-1 @smoke a used-up tunnel count does not refuse the client count, and the other way round, even on one key', async () => {
    const key = track(freshKey());
    await prefill(key, 'tunnel', 60);
    expect((await take('error_tunnel_take', key, 1)).data).toBe(false);
    expect((await take('client_link_take', key, 1)).data).toBe(true);
    expect(await slots(key, 'client')).toBe(1);
    expect(await slots(key, 'tunnel')).toBe(60);

    const other = track(freshKey());
    await prefill(other, 'client', 600);
    expect((await take('client_link_take', other, 1)).data).toBe(false);
    // The tunnel keeps Q-0276's 60: 60 events pass on this key, the 61st is refused.
    expect((await take('error_tunnel_take', other, 60)).data).toBe(true);
    expect((await take('error_tunnel_take', other, 1)).data).toBe(false);
    expect(await slots(other, 'tunnel')).toBe(60);
    expect(await slots(other, 'client')).toBe(600);
  });

  it('the client key of an address has its own prefix: it is never the tunnel key of that address', () => {
    const x = address();
    expect(clientLinkKey(from(x), {})).toBe(clientKeyOf(x));
    expect(clientLinkKey(from(x), {})).not.toBe(tunnelKeyOf(x));
    expect(clientLinkKey(from(x), {})).toMatch(/^[0-9a-f]{64}$/);
  });

  it.each(ROUTES)('AC-EZD-2101-1 $name takes its slot from the client count, not the tunnel count', async ({ call }) => {
    // The address has used up its tunnel count: the route still answers, and takes one client slot.
    const first = fresh();
    await prefill(first.tunnelKey, 'tunnel', 60);
    const passed = await call(first.x);
    expect(passed.status).not.toBe(429);
    expect(passed.status).toBeLessThan(500);
    expect(await slots(first.clientKey, 'client')).toBe(1);
    expect(await slots(first.tunnelKey, 'tunnel')).toBe(60);

    // The address has used up its client count: 429, nothing more taken, and the error tunnel still lets it report.
    const second = fresh();
    await prefill(second.clientKey, 'client', 600);
    const refused = await call(second.x);
    expect(refused.status).toBe(429);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe('too_many_requests');
    expect(await slots(second.clientKey, 'client')).toBe(600);
    expect(await tunnelAllows(from(second.x), 1, {})).toBe(true);
    expect(await slots(second.tunnelKey, 'tunnel')).toBe(1);
  });

  it('AC-EZD-2101-3 the "unknown" address is one shared key and is counted; no address (local only) is not counted', async () => {
    const vercel = { VERCEL_ENV: 'production' };
    // On Vercel a missing, private or unreadable address is the one key 'unknown'.
    const unknown = track(throttleKey('ip', 'client-link:unknown'));
    expect(clientLinkKey(new Headers(), vercel)).toBe(unknown);
    expect(clientLinkKey(from('10.1.2.3'), vercel)).toBe(unknown);
    expect(clientLinkKey(from('not an address'), vercel)).toBe(unknown);
    const before = await slots(unknown, 'client');
    await prefill(unknown, 'client', 600 - before);
    expect(await clientLinkAllows(new Headers(), vercel)).toBe(false);
    await harnessSql()`delete from public.error_tunnel_throttle where key_hash = ${unknown}`;
    expect(await clientLinkAllows(new Headers(), vercel)).toBe(true);
    expect(await slots(unknown, 'client')).toBe(1);
    // Off Vercel (local, CI) a request with no address has no key and takes no slot.
    expect(clientLinkKey(new Headers(), {})).toBeNull();
    expect(await clientLinkAllows(new Headers(), {})).toBe(true);
  });

  it('AC-EZD-2101-3 the count fails closed: a database error throws instead of letting the call through', async () => {
    const failing = {
      rpc: async () => ({ data: null, error: { message: 'connection refused' } }),
    } as unknown as SupabaseClient<Database>;
    await expect(clientLinkTake(failing, freshKey(), 1)).rejects.toThrow('client_link_throttle_unavailable');
    const odd = { rpc: async () => ({ data: null, error: null }) } as unknown as SupabaseClient<Database>;
    await expect(clientLinkTake(odd, freshKey(), 1)).rejects.toThrow('client_link_throttle_unavailable');
  });

  it('AC-EZD-2101-3 client_link_take is anon only, needs the gate header and refuses a bad key or count', async () => {
    const args = { p_ip_key: track(freshKey()), p_events: 1 };
    expect((await anonDb({ gate: false }).rpc('client_link_take', args)).error).not.toBeNull();
    expect((await a.serverDb.rpc('client_link_take', args)).error).not.toBeNull();
    expect((await anonDb({ gate: true }).rpc('client_link_take', args)).data).toBe(true);
    for (const [key, events] of [
      [null, 1],
      ['abc', 1],
      ['A'.repeat(64), 1],
      [args.p_ip_key, 0],
      [args.p_ip_key, null],
    ] as const) {
      const bad = await take('client_link_take', key, events);
      expect(bad.error?.code, `${key} ${events}`).toBe('22023');
    }
  });

  it('AC-EZD-2101-3 two companies: no member and no signed-out caller reads or changes a count row', async () => {
    const key = track(freshKey());
    await prefill(key, 'client', 3);
    for (const db of [a.serverDb, b.serverDb, anonDb({ gate: true })]) {
      const read = await db.from('error_tunnel_throttle').select('id').eq('key_hash', key);
      expect(read.data ?? []).toEqual([]);
      const change = await db
        .from('error_tunnel_throttle')
        .update({ at: '2000-01-01T00:00:00Z' })
        .eq('key_hash', key)
        .select('id');
      expect(change.data ?? []).toEqual([]);
      const gone = await db.from('error_tunnel_throttle').delete().eq('key_hash', key).select('id');
      expect(gone.data ?? []).toEqual([]);
      const write = await db.from('error_tunnel_throttle').insert({ key_hash: key, scope: 'client' });
      expect(write.error).not.toBeNull();
    }
    expect(await slots(key, 'client')).toBe(3);
  });
});
