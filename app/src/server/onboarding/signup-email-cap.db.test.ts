// EZD-2103 (AC-EZD-2103-3; CLAUDE.md rule 4; vault/build/assumptions/EZD-2103.md): the site-wide daily cap on
// sign-up emails, in the database. Expected values: under the cap each take counts one and is allowed; at the cap
// nothing more is counted, the take is not allowed, and the alert is handed out once a day; the counter
// (signup_email_day and signup_email_take) is reachable only through the secret key: no signed-out caller and no
// member of any company reads, writes or calls it.
// The table is one row per UTC day for the whole site, so each test starts by removing today's row. Only this
// file and the sign-up e2e spec touch it.
import { randomInt } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  adminDb,
  anonDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';

type Take = { allowed: boolean; alert: boolean; day: string };

async function take(cap: number): Promise<Take> {
  const { data, error } = await adminDb().rpc('signup_email_take', { p_cap: cap });
  if (error) throw error;
  return data as Take;
}

async function today(): Promise<{ day: string; sent: number; alerted: boolean }[]> {
  return harnessSql()<{ day: string; sent: number; alerted: boolean }[]>`
    select day::text as day, sent, alerted_at is not null as alerted
    from public.signup_email_day where day = (now() at time zone 'utc')::date`;
}

let memberA: Session;
let memberB: Session;

beforeAll(async () => {
  const tenantA = await createTenant();
  const tenantB = await createTenant();
  memberA = await signIn((await createMember({ tenantId: tenantA, scope: 'all' })).email);
  memberB = await signIn((await createMember({ tenantId: tenantB, scope: 'all' })).email);
});

beforeEach(async () => {
  await harnessSql()`delete from public.signup_email_day where tenant_id is null`;
});

afterAll(async () => {
  try {
    await harnessSql()`delete from public.signup_email_day where tenant_id is null`;
    await cleanup();
  } finally {
    await closeHarness();
  }
});

describe('EZD-2103 signup_email_take: the daily cap', () => {
  it("counts one email per take under the cap, in today's UTC row", async () => {
    const [{ utc }] = await harnessSql()<{ utc: string }[]>`
      select ((now() at time zone 'utc')::date)::text as utc`;
    expect(await take(3)).toEqual({ allowed: true, alert: false, day: utc });
    expect(await take(3)).toEqual({ allowed: true, alert: false, day: utc });
    expect(await today()).toEqual([{ day: utc, sent: 2, alerted: false }]);
  });

  it('at the cap no more is counted or allowed, and the alert is handed out exactly once that day', async () => {
    for (let i = 0; i < 3; i += 1) expect((await take(3)).allowed).toBe(true);
    const refused = [await take(3), await take(3), await take(3)];
    expect(refused.map((r) => r.allowed)).toEqual([false, false, false]);
    expect(refused.map((r) => r.alert)).toEqual([true, false, false]);
    const rows = await today();
    expect(rows).toHaveLength(1);
    expect(rows[0].sent).toBe(3);
    expect(rows[0].alerted).toBe(true);
  });

  it('takes at the same moment never pass the cap, and one of the refused gets the alert', async () => {
    const results = await Promise.all(Array.from({ length: 12 }, () => take(5)));
    expect(results.filter((r) => r.allowed)).toHaveLength(5);
    expect(results.filter((r) => r.alert)).toHaveLength(1);
    expect((await today())[0].sent).toBe(5);
  });

  it('a new day starts from nothing: an earlier day at its cap does not refuse today', async () => {
    await harnessSql()`
      insert into public.signup_email_day (day, sent, alerted_at)
      values ((now() at time zone 'utc')::date - 1, 3, now() - interval '1 day')`;
    expect(await take(3)).toMatchObject({ allowed: true, alert: false });
    expect((await today())[0].sent).toBe(1);
  });

  it('refuses a cap that is missing or below 1', async () => {
    for (const cap of [0, -1]) {
      const { error } = await adminDb().rpc('signup_email_take', { p_cap: cap });
      expect(error?.code, String(cap)).toBe('22023');
    }
    const { error } = await adminDb().rpc('signup_email_take', { p_cap: null as unknown as number });
    expect(error?.code).toBe('22023');
    expect(await today()).toEqual([]);
  });
});

// EZD-2165 (audit 2026-12-17 X16; AC-EZD-2165-1): the form asks whether the cap is reached, for a request that
// sends no email, so that at the cap every email gets the same line. Asking counts nothing. Expected values: the
// site cap is 100 a day; below it not full, at it full.
describe('EZD-2165 signup_email_full: asking the cap without counting', () => {
  async function full(cap: number): Promise<boolean> {
    const { data, error } = await adminDb().rpc('signup_email_full', { p_cap: cap });
    if (error) throw error;
    return data as boolean;
  }

  it('is not full with nothing counted today, and asking writes no row', async () => {
    expect(await full(100)).toBe(false);
    expect(await today()).toEqual([]);
  });

  it('is not full at 99 of 100, full at 100, and asking changes neither the count nor the alert', async () => {
    for (let i = 0; i < 99; i += 1) await take(100);
    expect(await full(100)).toBe(false);
    await take(100);
    expect(await full(100)).toBe(true);
    expect(await full(100)).toBe(true);
    const rows = await today();
    expect(rows.map((r) => ({ sent: r.sent, alerted: r.alerted }))).toEqual([{ sent: 100, alerted: false }]);
    // The alert is still handed to the first refused take, not used up by asking.
    expect((await take(100)).alert).toBe(true);
  });

  it("an earlier day at its cap does not make today full", async () => {
    await harnessSql()`
      insert into public.signup_email_day (day, sent) values ((now() at time zone 'utc')::date - 1, 100)`;
    expect(await full(100)).toBe(false);
  });

  it('refuses a cap that is missing or below 1', async () => {
    for (const cap of [0, -1, null]) {
      const { data, error } = await adminDb().rpc('signup_email_full', { p_cap: cap as number });
      expect(data, String(cap)).toBeNull();
      expect(error?.code, String(cap)).toBe('22023');
    }
  });
});

describe('EZD-2103 the cap counter is reachable only through the secret key', () => {
  const callers = (): { label: string; client: SupabaseClient }[] => [
    // Each with the server's gate header, so only the grants and the policies stand between them and the counter.
    { label: 'signed out', client: anonDb({ gate: true }) },
    { label: 'signed out, from a browser', client: anonDb({ gate: false }) },
    { label: 'a member of company A', client: memberA.serverDb },
    { label: 'a member of company B', client: memberB.serverDb },
  ];

  it('nobody but the secret key may call signup_email_take, and a refused call counts nothing', async () => {
    for (const { label, client } of callers()) {
      const { data, error } = await client.rpc('signup_email_take', { p_cap: 1 });
      expect(data, label).toBeNull();
      expect(error?.code, label).toBe('42501');
    }
    expect(await today()).toEqual([]);
    const grants = await harnessSql()<{ grantee: string }[]>`
      select grantee from information_schema.routine_privileges
      where routine_schema = 'public' and routine_name = 'signup_email_take' and privilege_type = 'EXECUTE'
        and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')
      order by grantee`;
    expect(grants.map((g) => g.grantee)).toEqual(['service_role']);
  });

  it('nobody but the secret key reads or changes a signup_email_day row', async () => {
    await take(1);
    await take(1);
    const before = await today();
    expect(before[0]).toMatchObject({ sent: 1, alerted: true });
    const day = before[0].day;

    for (const { label, client } of callers()) {
      const read = await client.from('signup_email_day').select('day, sent');
      expect(read.data ?? [], label).toEqual([]);

      const reset = await client
        .from('signup_email_day')
        .update({ sent: 0, alerted_at: null })
        .eq('day', day)
        .select();
      expect(reset.data ?? [], label).toEqual([]);

      const removed = await client.from('signup_email_day').delete().eq('day', day).select();
      expect(removed.data ?? [], label).toEqual([]);

      const added = await client.from('signup_email_day').insert({ day: '2000-01-01', sent: 0 }).select();
      expect(added.data ?? [], label).toEqual([]);
      expect(added.error, label).not.toBeNull();
    }
    expect(await today()).toEqual(before);
    expect(await harnessSql()`select 1 from public.signup_email_day where day = '2000-01-01'`).toHaveLength(0);

    // The secret key does read it.
    const own = await adminDb().from('signup_email_day').select('sent').eq('day', day);
    expect(own.data).toEqual([{ sent: 1 }]);
  });
});

// The table carries a tenant_id column (the locked RLS audit asks for one on every table), which the site's own
// rows never set. A row that did name a company is still out of reach of every other company's member. The day
// is far in the future, so the function's housekeeping and today's count never meet it.
describe('EZD-2103 signup_email_day', () => {
  describeTenantIsolation('signup_email_day', {
    makeRow: (tenantId) => ({
      tenant_id: tenantId,
      day: `${randomInt(3000, 9000)}-${String(randomInt(1, 13)).padStart(2, '0')}-${String(randomInt(1, 29)).padStart(2, '0')}`,
      sent: 0,
    }),
    update: { sent: 5 },
  });
});
