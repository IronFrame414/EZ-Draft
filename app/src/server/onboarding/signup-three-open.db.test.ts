// EZD-2165 (external security audit 2026-12-17 X16, X17; security audit N6; AC-EZD-2165-1, -2, -4; CLAUDE.md
// rule 4): the daily limit per address and the three open sign-ups per email, in the database.
// Expected values, from the ticket and its acceptance criteria:
// - 5 sign-up requests a day per address on top of 3 an hour: the 6th in a day answers 'daily_limit' and writes
//   nothing; the 4th in an hour still answers 'throttled'.
// - A second and a third sign-up with the same email keep the earlier open sign-ups and their links working; a
//   fourth drops the oldest; Finish on any one discards the others for that email.
// - Asking the site cap without counting (signup_email_full) is tested in signup-email-cap.db.test.ts, the one
//   file that changes today's count.
// - No new table. The new column and function are reachable only with the secret key; a used sign-up row of one
//   company is out of reach of another company's member.
// SQL now() cannot be faked, so ageing backdates rows through the harness.
import { createHash, randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';
import {
  adminDb,
  anonDb,
  cleanup,
  cleanupCreated,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  nextEmail,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import { newCustomerId, newSubscriptionId } from '../billing/fixtures/stripe-events';

// Finish makes a company, and a new company queues jobs (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const hex64 = () => randomBytes(32).toString('hex');
const tokenHash = () => createHash('sha256').update(randomBytes(32)).digest('hex');

type Result = Record<string, unknown>;
type Request = { email?: string; company?: string; person?: string; hash?: string; ip?: string | null };

const madeTenants: string[] = [];
const madeUsers: string[] = [];
const madeEmails: string[] = [];
const usedIps: string[] = [];
const newEmail = (): string => {
  const email = nextEmail();
  madeEmails.push(email);
  return email;
};
const newIp = (): string => {
  const ip = hex64();
  usedIps.push(ip);
  return ip;
};

async function request(over: Request): Promise<Result> {
  const { data, error } = await adminDb().rpc('signup_request', {
    p_email: over.email ?? newEmail(),
    p_company_name: over.company ?? 'Harbor Remodeling',
    p_person_name: over.person ?? 'Dana Reyes',
    p_token_sha256: over.hash ?? tokenHash(),
    p_ip_key_hash: (over.ip === undefined ? null : over.ip) as string,
  });
  if (error) throw error;
  return data as Result;
}

async function status(hash: string): Promise<Result> {
  const { data, error } = await adminDb().rpc('signup_status', { p_token_sha256: hash });
  if (error) throw error;
  return data as Result;
}

async function finish(hash: string): Promise<Result> {
  const { data, error } = await adminDb().rpc('finish_company_signup', {
    p_token_sha256: hash,
    p_customer: newCustomerId(),
    p_subscription: newSubscriptionId(),
    p_trial_ends_at: null as unknown as string,
  });
  if (error) throw error;
  const result = data as Result;
  if (result.status === 'created') {
    madeTenants.push(result.tenantId as string);
    madeUsers.push(result.appUserId as string);
  }
  return result;
}

// Moves a row back in time, so the next request for the same email is later than it.
async function age(signupId: unknown, minutes: number): Promise<void> {
  await harnessSql()`
    update public.company_signup set created_at = created_at - make_interval(mins => ${minutes})
    where id = ${signupId as string}::uuid`;
}

async function openHashes(email: string): Promise<string[]> {
  const rows = await harnessSql()<{ token_sha256: string }[]>`
    select token_sha256 from public.company_signup
    where email = ${email} and consumed_at is null and dropped_at is null`;
  return rows.map((r) => r.token_sha256).sort();
}

async function countForIp(ip: string): Promise<number> {
  const [row] = await harnessSql()<{ n: number }[]>`
    select count(*)::int as n from public.company_signup where ip_key_hash = ${ip}`;
  return row.n;
}

let memberA: Session;
let memberB: Session;

beforeAll(async () => {
  memberA = await signIn((await createMember({ tenantId: await createTenant(), scope: 'all' })).email);
  memberB = await signIn((await createMember({ tenantId: await createTenant(), scope: 'all' })).email);
});

afterAll(async () => {
  try {
    await cleanupCreated({ tenantIds: madeTenants, authUserIds: [], appUserIds: madeUsers });
    if (madeEmails.length > 0) {
      await harnessSql()`delete from public.company_signup where email in ${harnessSql()(madeEmails)}`;
    }
    if (usedIps.length > 0) {
      await harnessSql()`delete from public.company_signup where ip_key_hash in ${harnessSql()(usedIps)}`;
    }
    await cleanup();
  } finally {
    await closeHarness();
  }
});

describe('EZD-2165 the daily limit per address (AC-EZD-2165-1, AC-EZD-2165-4: 5 a day on top of 3 an hour)', () => {
  // Three requests, then the hour is aged past, then two more: five in the day, none refused by the hour.
  async function fiveInADay(ip: string): Promise<void> {
    for (let i = 0; i < 3; i += 1) expect((await request({ ip })).status, `request ${i + 1}`).toBe('created');
    await harnessSql()`
      update public.company_signup set created_at = created_at - interval '2 hours' where ip_key_hash = ${ip}`;
    for (let i = 3; i < 5; i += 1) expect((await request({ ip })).status, `request ${i + 1}`).toBe('created');
  }

  it('the sixth request from one address in a day answers daily_limit and writes nothing', async () => {
    const ip = newIp();
    await fiveInADay(ip);
    const email = newEmail();
    const hash = tokenHash();
    expect(await request({ ip, email, hash })).toEqual({ status: 'daily_limit' });
    expect(await countForIp(ip)).toBe(5);
    expect(await openHashes(email)).toEqual([]);
    expect(await status(hash)).toEqual({ live: false });
    // It stays refused however long the hour's count has been empty.
    await harnessSql()`
      update public.company_signup set created_at = created_at - interval '90 minutes'
      where ip_key_hash = ${ip} and created_at > now() - interval '1 hour'`;
    expect(await request({ ip })).toEqual({ status: 'daily_limit' });
  });

  it('another address is not held back, and a request with no address is counted for nobody', async () => {
    const ip = newIp();
    await fiveInADay(ip);
    expect(await request({ ip })).toEqual({ status: 'daily_limit' });
    expect((await request({ ip: newIp() })).status).toBe('created');
    for (let i = 0; i < 6; i += 1) expect((await request({ ip: null })).status, `no address ${i + 1}`).toBe('created');
  });

  it('the day ends: requests made over 24 hours ago no longer count', async () => {
    const ip = newIp();
    await fiveInADay(ip);
    expect(await request({ ip })).toEqual({ status: 'daily_limit' });
    await harnessSql()`
      update public.company_signup set created_at = created_at - interval '24 hours 1 minute'
      where ip_key_hash = ${ip}`;
    expect((await request({ ip })).status).toBe('created');
  });

  it('the hourly limit of 3 still applies: the fourth request in an hour is throttled', async () => {
    const ip = newIp();
    for (let i = 0; i < 3; i += 1) expect((await request({ ip })).status).toBe('created');
    expect(await request({ ip })).toEqual({ status: 'throttled' });
    expect(await countForIp(ip)).toBe(3);
  });

  it('a known email is refused the same way: the limit is asked before the email is looked at', async () => {
    const ip = newIp();
    await fiveInADay(ip);
    const member = await createMember({ tenantId: await createTenant(), scope: 'all' });
    expect(await request({ ip, email: member.email })).toEqual({ status: 'daily_limit' });
  });

  it('a dropped sign-up still counts for the address that made it', async () => {
    const outsider = newIp();
    const email = newEmail();
    await fiveInADayFor(outsider, email);
    // All five of the outsider's rows for this email are dropped or pushed out by three later requests.
    for (let i = 0; i < 3; i += 1) await request({ email, ip: newIp() });
    const [left] = await harnessSql()<{ open: number; all: number }[]>`
      select count(*) filter (where dropped_at is null)::int as open, count(*)::int as all
      from public.company_signup where ip_key_hash = ${outsider}`;
    expect(left).toEqual({ open: 0, all: 5 });
    expect(await request({ ip: outsider })).toEqual({ status: 'daily_limit' });
  });

  async function fiveInADayFor(ip: string, email: string): Promise<void> {
    for (let i = 0; i < 3; i += 1) expect((await request({ ip, email })).status).toBe('created');
    await harnessSql()`
      update public.company_signup set created_at = created_at - interval '2 hours' where ip_key_hash = ${ip}`;
    for (let i = 3; i < 5; i += 1) expect((await request({ ip, email })).status).toBe('replaced');
  }
});

describe('EZD-2165 up to three open sign-ups per email (AC-EZD-2165-2; AC-EZD-2165-4: three open sign-ups, Finish discarding the rest)', () => {
  it('a second and a third sign-up keep the earlier ones and every link works', async () => {
    const email = newEmail();
    const hashes = [tokenHash(), tokenHash(), tokenHash()];
    const names = ['Harbor Remodeling', 'Made Up Co', 'Another Made Up Co'];
    const ids: unknown[] = [];
    for (let i = 0; i < 3; i += 1) {
      const made = await request({ email, hash: hashes[i], company: names[i], person: `Person ${i + 1}` });
      expect(made.status, `sign-up ${i + 1}`).toBe('created');
      ids.push(made.signupId);
    }
    expect(new Set(ids).size).toBe(3);
    expect(await openHashes(email)).toEqual([...hashes].sort());
    for (let i = 0; i < 3; i += 1) {
      expect(await status(hashes[i]), `link ${i + 1}`).toEqual({
        live: true,
        signupId: ids[i],
        companyName: names[i],
        personName: `Person ${i + 1}`,
        email,
      });
    }
  });

  it('a fourth drops the oldest: its link is dead and makes no company; the other three work', async () => {
    const email = newEmail();
    const hashes = [tokenHash(), tokenHash(), tokenHash(), tokenHash()];
    for (let i = 0; i < 3; i += 1) {
      const made = await request({ email, hash: hashes[i], company: i === 0 ? 'Oldest Co' : 'Harbor Remodeling' });
      // Each earlier request is older than the next one.
      await age(made.signupId, 30 - i * 10);
    }
    const fourth = await request({ email, hash: hashes[3] });
    expect(fourth.status).toBe('replaced');
    expect(typeof fourth.signupId).toBe('string');

    expect(await openHashes(email)).toEqual(hashes.slice(1).sort());
    expect(await status(hashes[0])).toEqual({ live: false });
    expect(await finish(hashes[0])).toEqual({ status: 'refused' });
    const [noCompany] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.tenant where name = 'Oldest Co'`;
    expect(noCompany.n).toBe(0);
    for (const hash of hashes.slice(1)) expect((await status(hash)).live).toBe(true);
  });

  it('a fifth drops the next oldest: never more than three open', async () => {
    const email = newEmail();
    const hashes = [tokenHash(), tokenHash(), tokenHash(), tokenHash(), tokenHash()];
    for (let i = 0; i < 5; i += 1) {
      const made = await request({ email, hash: hashes[i] });
      await age(made.signupId, 50 - i * 10);
    }
    expect(await openHashes(email)).toEqual(hashes.slice(2).sort());
  });

  it('Finish on any one makes that company and discards the others for that email', async () => {
    const email = newEmail();
    const hashes = [tokenHash(), tokenHash(), tokenHash()];
    await request({ email, hash: hashes[0], company: 'Made Up Co', person: 'Not Dana' });
    await request({ email, hash: hashes[1], company: 'Harbor Remodeling', person: 'Dana Reyes' });
    await request({ email, hash: hashes[2], company: 'Another Made Up Co', person: 'Not Dana Either' });

    // The middle one: neither the oldest nor the newest.
    const made = await finish(hashes[1]);
    expect(made.status).toBe('created');
    const [row] = await harnessSql()<{ tenant_name: string; user_name: string }[]>`
      select t.name as tenant_name, u.name as user_name
      from public.membership m
      join public.tenant t on t.id = m.tenant_id
      join public.app_user u on u.id = m.user_id
      where m.id = ${made.membershipId as string}::uuid`;
    expect(row).toEqual({ tenant_name: 'Harbor Remodeling', user_name: 'Dana Reyes' });

    expect(await openHashes(email)).toEqual([]);
    for (const hash of [hashes[0], hashes[2]]) {
      expect(await status(hash)).toEqual({ live: false });
      expect(await finish(hash)).toEqual({ status: 'refused' });
    }
    const [others] = await harnessSql()<{ dropped: number; used: number }[]>`
      select count(*) filter (where dropped_at is not null and consumed_at is null)::int as dropped,
             count(*) filter (where consumed_at is not null and dropped_at is null)::int as used
      from public.company_signup where email = ${email}`;
    expect(others).toEqual({ dropped: 2, used: 1 });
    const [companies] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.tenant where name in ('Made Up Co', 'Another Made Up Co')`;
    expect(companies.n).toBe(0);
  });

  it("Finish discards only that email's sign-ups", async () => {
    const email = newEmail();
    const other = newEmail();
    const hash = tokenHash();
    const otherHash = tokenHash();
    await request({ email, hash });
    await request({ email: other, hash: otherHash });
    expect((await finish(hash)).status).toBe('created');
    expect((await status(otherHash)).live).toBe(true);
  });

  it('a sign-up taken back (its email was not sent) leaves the others open', async () => {
    const email = newEmail();
    const first = tokenHash();
    await request({ email, hash: first });
    const second = await request({ email });
    const { data, error } = await adminDb().rpc('signup_discard', { p_signup_id: second.signupId as string });
    expect(error).toBeNull();
    expect(data).toBe(true);
    expect(await openHashes(email)).toEqual([first]);
    expect((await status(first)).live).toBe(true);
  });
});

describe('EZD-2165 reachable only through the secret key (AC-4, rule 4)', () => {
  const callers = (): { label: string; client: SupabaseClient }[] => [
    { label: 'signed out', client: anonDb({ gate: true }) },
    { label: 'signed out, from a browser', client: anonDb({ gate: false }) },
    { label: 'a member of company A', client: memberA.serverDb as unknown as SupabaseClient },
    { label: 'a member of company B', client: memberB.serverDb as unknown as SupabaseClient },
  ];

  it('nobody but the secret key may call signup_email_full', async () => {
    for (const { label, client } of callers()) {
      const { data, error } = await client.rpc('signup_email_full', { p_cap: 100 });
      expect(data, label).toBeNull();
      expect(error?.code, label).toBe('42501');
    }
    const grants = await harnessSql()<{ routine_name: string; grantee: string }[]>`
      select routine_name, grantee from information_schema.routine_privileges
      where routine_schema = 'public' and privilege_type = 'EXECUTE'
        and routine_name in
          ('signup_email_full', 'signup_request', 'signup_status', 'signup_discard', 'finish_company_signup')
        and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')
      order by routine_name, grantee`;
    expect(grants.map((g) => `${g.routine_name}:${g.grantee}`)).toEqual([
      'finish_company_signup:service_role',
      'signup_discard:service_role',
      'signup_email_full:service_role',
      'signup_request:service_role',
      'signup_status:service_role',
    ]);
  });

  it('no member of any company, and nobody signed out, reads a dropped sign-up or brings it back', async () => {
    const email = newEmail();
    const hash = tokenHash();
    const first = await request({ email, hash });
    await age(first.signupId, 30);
    for (let i = 0; i < 3; i += 1) await request({ email });
    expect(await status(hash)).toEqual({ live: false });
    const id = first.signupId as string;

    for (const { label, client } of callers()) {
      const read = await client.from('company_signup').select('id, email, dropped_at').eq('id', id);
      expect(read.data ?? [], label).toEqual([]);
      const changed = await client.from('company_signup').update({ dropped_at: null }).eq('id', id).select();
      expect(changed.data ?? [], label).toEqual([]);
      const removed = await client.from('company_signup').delete().eq('id', id).select();
      expect(removed.data ?? [], label).toEqual([]);
    }
    const [row] = await harnessSql()<{ dropped: boolean }[]>`
      select dropped_at is not null as dropped from public.company_signup where id = ${id}::uuid`;
    expect(row).toEqual({ dropped: true });
    expect(await status(hash)).toEqual({ live: false });
  });
});

// Rule 4, AC-EZD-2165-4 ("database tests ... proving one company cannot read another's rows"): the ticket adds no
// table or policy; a sign-up row that names a company (a used one) is out of reach of every other company's
// member, with the new column in the row.
describe('EZD-2165 company_signup', () => {
  describeTenantIsolation('company_signup', {
    makeRow: (tenantId) => ({
      tenant_id: tenantId,
      email: nextEmail(),
      company_name: 'Harbor Remodeling',
      person_name: 'Dana Reyes',
      token_sha256: tokenHash(),
      consumed_at: new Date().toISOString(),
    }),
    update: { company_name: 'Changed', dropped_at: new Date().toISOString() },
  });
});
