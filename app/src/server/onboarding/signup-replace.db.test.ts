// EZD-2105 (external security audit 2026-12-11 X12; AC-EZD-2105-1, AC-EZD-2105-2, AC-EZD-2105-3; CLAUDE.md rule 4):
// a second sign-up with the same email replaces the open one, in the database. Expected values, from the
// acceptance criteria: the email's one open row then has the new request's company name, person name and token
// hash; the old token's hash matches no row, its link is not live and Finish with it is refused (no company);
// the per-address limit stays 3 an hour and counts the replacing request, and a replaced request still counts
// for the address that made it; an email that can already sign in answers 'unavailable' as before and nothing is
// written; signup_request runs only with the secret key; no member of any company reads or changes an open
// sign-up row or another company's used one.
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

function requestArgs(over: Request) {
  return {
    p_email: over.email ?? nextEmail(),
    p_company_name: over.company ?? 'Harbor Remodeling',
    p_person_name: over.person ?? 'Dana Reyes',
    p_token_sha256: over.hash ?? tokenHash(),
    p_ip_key_hash: over.ip === undefined ? null : over.ip,
  };
}

async function request(over: Request): Promise<Result> {
  const { data, error } = await adminDb().rpc('signup_request', requestArgs(over));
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
    p_trial_ends_at: null,
  });
  if (error) throw error;
  return data as Result;
}

type Row = { id: string; company_name: string; person_name: string; token_sha256: string; ip_key_hash: string | null };

async function rowsFor(email: string): Promise<Row[]> {
  return harnessSql()<Row[]>`
    select id::text as id, company_name, person_name, token_sha256, ip_key_hash
    from public.company_signup where email = ${email}`;
}

async function rowsWithHash(hash: string): Promise<number> {
  const [row] = await harnessSql()<{ n: number }[]>`
    select count(*)::int as n from public.company_signup where token_sha256 = ${hash}`;
  return row.n;
}

const usedIps: string[] = [];
const newIp = (): string => {
  const ip = hex64();
  usedIps.push(ip);
  return ip;
};

const madeTenants: string[] = [];
const madeUsers: string[] = [];
const madeEmails: string[] = [];
const newEmail = (): string => {
  const email = nextEmail();
  madeEmails.push(email);
  return email;
};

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
      await harnessSql()`
        delete from public.error_tunnel_throttle where scope = 'signup' and key_hash in ${harnessSql()(usedIps)}`;
    }
    await cleanup();
  } finally {
    await closeHarness();
  }
});

describe('EZD-2105 a second sign-up with the same email replaces the open one', () => {
  it('the open row gets the new names and token; the old hash matches no row and its link is dead (AC-1, AC-3)', async () => {
    const email = newEmail();
    const oldHash = tokenHash();
    const newHash = tokenHash();
    const first = await request({ email, hash: oldHash, company: 'Made Up Co', person: 'Not Dana' });
    expect(first.status).toBe('created');
    expect((await status(oldHash)).live).toBe(true);

    const second = await request({
      email: ` ${email.toUpperCase()} `,
      hash: newHash,
      company: 'Harbor Remodeling',
      person: 'Dana Reyes',
    });
    expect(second.status).toBe('replaced');
    expect(typeof second.signupId).toBe('string');
    // A new id, so the new link's email is never taken for a repeat of the first one.
    expect(second.signupId).not.toBe(first.signupId);

    expect(await rowsFor(email)).toEqual([
      {
        id: second.signupId,
        company_name: 'Harbor Remodeling',
        person_name: 'Dana Reyes',
        token_sha256: newHash,
        ip_key_hash: null,
      },
    ]);
    expect(await rowsWithHash(oldHash)).toBe(0);
    expect(await status(oldHash)).toEqual({ live: false });
    expect(await status(newHash)).toEqual({
      live: true,
      signupId: second.signupId,
      companyName: 'Harbor Remodeling',
      personName: 'Dana Reyes',
      email,
    });
  });

  it('the old link cannot make a company; the new link makes it with the new names (AC-1)', async () => {
    const email = newEmail();
    const oldHash = tokenHash();
    const newHash = tokenHash();
    await request({ email, hash: oldHash, company: 'Made Up Co', person: 'Not Dana' });
    await request({ email, hash: newHash, company: 'Harbor Remodeling', person: 'Dana Reyes' });

    expect(await finish(oldHash)).toEqual({ status: 'refused' });
    const [none] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.app_user where email = ${email}`;
    expect(none.n).toBe(0);
    const [noCompany] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.tenant where name = 'Made Up Co'`;
    expect(noCompany.n).toBe(0);

    const made = await finish(newHash);
    expect(made.status).toBe('created');
    madeTenants.push(made.tenantId as string);
    madeUsers.push(made.appUserId as string);
    const [row] = await harnessSql()<{ tenant_name: string; user_name: string }[]>`
      select t.name as tenant_name, u.name as user_name
      from public.membership m
      join public.tenant t on t.id = m.tenant_id
      join public.app_user u on u.id = m.user_id
      where m.id = ${made.membershipId as string}::uuid`;
    expect(row).toEqual({ tenant_name: 'Harbor Remodeling', user_name: 'Dana Reyes' });
  });

  it('each replacement gives the new link a full 24 hours and the new terms time', async () => {
    const email = newEmail();
    const first = await request({ email });
    await harnessSql()`
      update public.company_signup
      set created_at = created_at - interval '23 hours', expires_at = expires_at - interval '23 hours',
          terms_accepted_at = terms_accepted_at - interval '23 hours'
      where id = ${first.signupId as string}::uuid`;
    const second = await request({ email });
    expect(second.status).toBe('replaced');
    const [row] = await harnessSql()<{ life_ms: number; left_ms: number; terms_is_now: boolean }[]>`
      select (extract(epoch from (expires_at - created_at)) * 1000)::float8 as life_ms,
             (extract(epoch from (expires_at - now())) * 1000)::float8 as left_ms,
             terms_accepted_at = created_at as terms_is_now
      from public.company_signup where id = ${second.signupId as string}::uuid`;
    expect(row.life_ms).toBe(24 * 60 * 60 * 1000);
    expect(row.left_ms).toBeGreaterThan(23.9 * 60 * 60 * 1000);
    expect(row.terms_is_now).toBe(true);
  });

  it('a used sign-up is never replaced: its email can sign in, so the answer is unavailable (AC-2)', async () => {
    const email = newEmail();
    const hash = tokenHash();
    await request({ email, hash });
    const made = await finish(hash);
    expect(made.status).toBe('created');
    madeTenants.push(made.tenantId as string);
    madeUsers.push(made.appUserId as string);
    const before = await rowsFor(email);
    expect((await request({ email, company: 'Made Up Co' })).status).toBe('unavailable');
    expect(await rowsFor(email)).toEqual(before);
  });

  it('an email that can already sign in answers unavailable even with an open sign-up, which stays as it was (AC-2)', async () => {
    // The person was added to a company after signing up: the email can now sign in, and its open row is still there.
    const member = await createMember({ tenantId: await createTenant(), scope: 'all' });
    const email = member.email;
    madeEmails.push(email);
    const hash = tokenHash();
    await harnessSql()`
      insert into public.company_signup (email, company_name, person_name, token_sha256)
      values (${email}, 'Harbor Remodeling', 'Dana Reyes', ${hash})`;
    const before = await rowsFor(email);
    expect(before).toHaveLength(1);
    expect(await request({ email, company: 'Made Up Co' })).toEqual({ status: 'unavailable' });
    expect(await rowsFor(email)).toEqual(before);
    expect(before[0].token_sha256).toBe(hash);
  });
});

describe('EZD-2105 the per-address limit still counts the replacing request (AC-2: 3 an hour)', () => {
  it('replacing the same email over and over from one address: the 4th request is throttled and changes nothing', async () => {
    const email = newEmail();
    const ip = newIp();
    const hashes = [tokenHash(), tokenHash(), tokenHash(), tokenHash()];
    expect((await request({ email, ip, hash: hashes[0] })).status).toBe('created');
    expect((await request({ email, ip, hash: hashes[1] })).status).toBe('replaced');
    expect((await request({ email, ip, hash: hashes[2] })).status).toBe('replaced');
    expect(await request({ email, ip, hash: hashes[3] })).toEqual({ status: 'throttled' });
    const rows = await rowsFor(email);
    expect(rows).toHaveLength(1);
    expect(rows[0].token_sha256).toBe(hashes[2]);
    expect(rows[0].ip_key_hash).toBe(ip);
  });

  it('the replacing request counts for its own address: after replacing 3 emails, its 4th request is throttled', async () => {
    const ip = newIp();
    for (let i = 0; i < 3; i += 1) {
      const email = newEmail();
      expect((await request({ email, ip: newIp() })).status, `first ${i + 1}`).toBe('created');
      expect((await request({ email, ip })).status, `replacing ${i + 1}`).toBe('replaced');
    }
    expect((await request({ email: newEmail(), ip })).status).toBe('throttled');
  });

  it('a replaced request still counts for the address that made it', async () => {
    const outsider = newIp();
    const emails = [newEmail(), newEmail(), newEmail()];
    for (const email of emails) expect((await request({ email, ip: outsider })).status).toBe('created');
    // The real people sign up, each from their own address, and replace all three.
    for (const email of emails) expect((await request({ email, ip: newIp() })).status).toBe('replaced');
    const [left] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.company_signup where ip_key_hash = ${outsider}`;
    expect(left.n).toBe(0);
    expect((await request({ email: newEmail(), ip: outsider })).status).toBe('throttled');
  });

  it('the hour still ends: a replaced request made over an hour ago no longer counts', async () => {
    const outsider = newIp();
    const emails = [newEmail(), newEmail(), newEmail()];
    for (const email of emails) await request({ email, ip: outsider });
    await harnessSql()`
      update public.company_signup set created_at = created_at - interval '61 minutes'
      where ip_key_hash = ${outsider}`;
    for (const email of emails) expect((await request({ email, ip: newIp() })).status).toBe('replaced');
    expect((await request({ email: newEmail(), ip: outsider })).status).toBe('created');
  });

  it('a request with no address replaces too, and is counted for nobody', async () => {
    const email = newEmail();
    expect((await request({ email, ip: null })).status).toBe('created');
    expect((await request({ email, ip: null })).status).toBe('replaced');
    expect(await rowsFor(email)).toHaveLength(1);
  });
});

describe('EZD-2105 the replace happens only through the secret key (AC-3)', () => {
  const callers = (): { label: string; client: SupabaseClient }[] => [
    { label: 'signed out', client: anonDb({ gate: true }) },
    { label: 'signed out, from a browser', client: anonDb({ gate: false }) },
    { label: 'a member of company A', client: memberA.serverDb as unknown as SupabaseClient },
    { label: 'a member of company B', client: memberB.serverDb as unknown as SupabaseClient },
  ];

  it('nobody but the secret key may call signup_request, and a refused call replaces nothing', async () => {
    const email = newEmail();
    const hash = tokenHash();
    await request({ email, hash, company: 'Harbor Remodeling', person: 'Dana Reyes' });
    const before = await rowsFor(email);
    for (const { label, client } of callers()) {
      const { data, error } = await client.rpc(
        'signup_request',
        requestArgs({ email, company: 'Made Up Co', person: 'Not Dana' }),
      );
      expect(data, label).toBeNull();
      expect(error?.code, label).toBe('42501');
    }
    expect(await rowsFor(email)).toEqual(before);
    expect((await status(hash)).live).toBe(true);

    const grants = await harnessSql()<{ grantee: string }[]>`
      select grantee from information_schema.routine_privileges
      where routine_schema = 'public' and routine_name = 'signup_request' and privilege_type = 'EXECUTE'
        and grantee in ('PUBLIC', 'anon', 'authenticated', 'service_role')
      order by grantee`;
    expect(grants.map((g) => g.grantee)).toEqual(['service_role']);
  });

  it('no member of any company, and nobody signed out, reads or changes an open sign-up row', async () => {
    const email = newEmail();
    const hash = tokenHash();
    const made = await request({ email, hash, company: 'Harbor Remodeling', person: 'Dana Reyes' });
    const id = made.signupId as string;
    const before = await rowsFor(email);

    for (const { label, client } of callers()) {
      const read = await client.from('company_signup').select('id, email, token_sha256').eq('id', id);
      expect(read.data ?? [], label).toEqual([]);
      const all = await client.from('company_signup').select('id');
      expect(all.data ?? [], label).toEqual([]);

      const changed = await client
        .from('company_signup')
        .update({ company_name: 'Made Up Co', person_name: 'Not Dana', token_sha256: tokenHash() })
        .eq('id', id)
        .select();
      expect(changed.data ?? [], label).toEqual([]);

      const removed = await client.from('company_signup').delete().eq('id', id).select();
      expect(removed.data ?? [], label).toEqual([]);

      const added = await client
        .from('company_signup')
        .insert({ email: newEmail(), company_name: 'Made Up Co', person_name: 'Not Dana', token_sha256: tokenHash() })
        .select();
      expect(added.data ?? [], label).toEqual([]);
      expect(added.error, label).not.toBeNull();
    }
    expect(await rowsFor(email)).toEqual(before);
    expect((await status(hash)).live).toBe(true);
  });

  it('nobody but the secret key reads or writes the kept count of a replaced request', async () => {
    const outsider = newIp();
    const email = newEmail();
    await request({ email, ip: outsider });
    await request({ email, ip: newIp() });
    const kept = () => harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.error_tunnel_throttle
      where scope = 'signup' and key_hash = ${outsider}`;
    expect((await kept())[0].n).toBe(1);
    for (const { label, client } of callers()) {
      const read = await client.from('error_tunnel_throttle').select('id').eq('key_hash', outsider);
      expect(read.data ?? [], label).toEqual([]);
      const removed = await client.from('error_tunnel_throttle').delete().eq('key_hash', outsider).select();
      expect(removed.data ?? [], label).toEqual([]);
      const added = await client
        .from('error_tunnel_throttle')
        .insert({ key_hash: outsider, scope: 'signup' })
        .select();
      expect(added.data ?? [], label).toEqual([]);
      expect(added.error, label).not.toBeNull();
    }
    expect((await kept())[0].n).toBe(1);
  });
});

// Rule 4: a sign-up row that names a company (a used one) is out of reach of every other company's member.
describe('EZD-2105 company_signup', () => {
  describeTenantIsolation('company_signup', {
    makeRow: (tenantId) => ({
      tenant_id: tenantId,
      email: nextEmail(),
      company_name: 'Harbor Remodeling',
      person_name: 'Dana Reyes',
      token_sha256: tokenHash(),
      consumed_at: new Date().toISOString(),
    }),
    update: { company_name: 'Changed', token_sha256: tokenHash() },
  });
});
