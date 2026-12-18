// EZD-1713 (AC-EZD-1713-1; CLAUDE.md rule 4; vault/build/assumptions/EZD-1713.md Settled rows). Expected values:
// "Abuse limits" (3 sign-ups an hour per IP, 1 open sign-up per email, the link lasts 24 hours); "Sign-up against
// the invite-only hook" (the link makes the tenant, the app_user and an active Owner membership; the hook then lets
// the email in, and not before); "Seeding a new company" (every per-company seed of supabase/seed.sql, a
// billing_account with status trialing and trial_ends_at = now + 14 days; Q-0237 "Free trial: 14 days"); "Terms"
// (the time is stored on the sign-up row and copied to the tenant); "Onboarding steps" (Company, then Invite your
// team, then finished; an owner who leaves part way resumes at the first unfinished step).
// SQL now() cannot be faked, so ageing backdates created_at and expires_at through the harness.
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { setPermissions } from '../../../test-harness/permissions/grant';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import {
  adminDb,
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
import { newCustomerId, newSubscriptionId } from '../billing/fixtures/stripe-events';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
const DAY_MS = 24 * 60 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

const hex64 = () => randomBytes(32).toString('hex');
const tokenHash = () => createHash('sha256').update(randomBytes(32)).digest('hex');

type Result = Record<string, unknown>;

async function request(over: {
  email?: string;
  company?: string;
  person?: string;
  hash?: string;
  ip?: string | null;
}): Promise<Result> {
  const { data, error } = await adminDb().rpc('signup_request', {
    p_email: over.email ?? nextEmail(),
    p_company_name: over.company ?? 'Harbor Remodeling',
    p_person_name: over.person ?? 'Dana Reyes',
    p_token_sha256: over.hash ?? tokenHash(),
    p_ip_key_hash: over.ip === undefined ? null : over.ip,
  });
  if (error) throw error;
  return data as Result;
}

async function discard(signupId: string): Promise<boolean> {
  const { data, error } = await adminDb().rpc('signup_discard', { p_signup_id: signupId });
  if (error) throw error;
  return data as boolean;
}

async function status(hash: string): Promise<Result> {
  const { data, error } = await adminDb().rpc('signup_status', { p_token_sha256: hash });
  if (error) throw error;
  return data as Result;
}

async function finish(hash: string, trialEndsAt: string | null = null): Promise<Result> {
  const { data, error } = await adminDb().rpc('finish_company_signup', {
    p_token_sha256: hash,
    p_customer: newCustomerId(),
    p_subscription: newSubscriptionId(),
    p_trial_ends_at: trialEndsAt,
  });
  if (error) throw error;
  return data as Result;
}

// What the before-user-created hook answers for an email: {} lets it in, anything else refuses it.
async function hookAllows(email: string): Promise<boolean> {
  const [row] = await harnessSql()<{ out: Record<string, unknown> }[]>`
    select private.auth_before_user_created(${JSON.stringify({ user: { email } })}::text::jsonb) as out`;
  return Object.keys(row.out).length === 0;
}

// Rows per company in every public table that has a tenant_id column.
async function rowCounts(tenant: string): Promise<Record<string, number>> {
  const sql = harnessSql();
  const tables = await sql<{ name: string }[]>`
    select c.relname::text as name
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
    join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
    where n.nspname = 'public' and c.relkind = 'r'
    order by 1`;
  const out: Record<string, number> = {};
  for (const { name } of tables) {
    const [row] = await sql<{ n: number }[]>`
      select count(*)::int as n from ${sql(`public.${name}`)} where tenant_id = ${tenant}::uuid`;
    out[name] = row.n;
  }
  return out;
}

describe('EZD-1713 sign-up and onboarding (database)', () => {
  const madeTenants: string[] = [];
  const madeUsers: string[] = [];

  const made = (r: Result): Result => {
    if (r.status === 'created' && typeof r.tenantId === 'string') {
      madeTenants.push(r.tenantId);
      madeUsers.push(r.appUserId as string);
    }
    return r;
  };

  afterAll(async () => {
    await cleanupCreated({ tenantIds: madeTenants, authUserIds: [], appUserIds: madeUsers });
    // EZD-2192: only this file's own sign-ups (its run's email prefix); a bare 'ezd006-%' also removed the rows of
    // the other sign-up files running at the same time (signup-three-open.db.test.ts lost its dropped row).
    const mine = nextEmail().replace(/-\d+@example\.com$/, '-%@example.com');
    await harnessSql()`delete from public.company_signup where email like ${mine}`;
    await cleanup();
    await closeHarness();
  });

  describe('the sign-up request (Settled "Abuse limits")', () => {
    it('writes one row whose link lasts 24 hours, and its status is live with the typed names', async () => {
      const email = nextEmail();
      const hash = tokenHash();
      const r = await request({ email, hash, company: '  Harbor Remodeling  ', person: ' Dana Reyes ' });
      expect(r.status).toBe('created');
      const [row] = await harnessSql()<
        { email: string; company_name: string; created_at: Date; expires_at: Date; tenant_id: string | null }[]
      >`select email, company_name, created_at, expires_at, tenant_id
        from public.company_signup where id = ${r.signupId as string}::uuid`;
      expect(row.email).toBe(email);
      expect(row.company_name).toBe('Harbor Remodeling');
      expect(row.tenant_id).toBeNull();
      expect(row.expires_at.getTime() - row.created_at.getTime()).toBe(24 * HOUR_MS);
      expect(await status(hash)).toEqual({
        live: true,
        signupId: r.signupId,
        companyName: 'Harbor Remodeling',
        personName: 'Dana Reyes',
        email,
      });
      // No company and no way in yet: the hook still refuses the email.
      expect(await hookAllows(email)).toBe(false);
    });

    it('EZD-2165: a second request for the email is kept beside the first (up to 3 open sign-ups per email)', async () => {
      const email = nextEmail();
      expect((await request({ email })).status).toBe('created');
      expect((await request({ email: email.toUpperCase() })).status).toBe('created');
      const [n] = await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.company_signup where email = ${email}`;
      expect(n.n).toBe(2);
    });

    it('a sign-up taken back (its email was not sent) is gone: the same email is created again with a live link', async () => {
      const email = nextEmail();
      const lost = tokenHash();
      const first = await request({ email, hash: lost });
      expect(first.status).toBe('created');
      expect(await discard(first.signupId as string)).toBe(true);
      expect((await status(lost)).live).toBe(false);
      const again = tokenHash();
      const second = await request({ email, hash: again });
      expect(second.status).toBe('created');
      expect(second.signupId).not.toBe(first.signupId);
      expect((await status(again)).live).toBe(true);
      // Nothing left to take back the second time for the first row.
      expect(await discard(first.signupId as string)).toBe(false);
    });

    it('a sign-up already used is never taken back: its company stands', async () => {
      const hash = tokenHash();
      const row = await request({ hash });
      made(await finish(hash));
      expect(await discard(row.signupId as string)).toBe(false);
      const [n] = await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.company_signup
        where id = ${row.signupId as string}::uuid and consumed_at is not null`;
      expect(n.n).toBe(1);
    });

    it('allows 3 sign-ups an hour per address: the 4th is throttled, and one more passes an hour later', async () => {
      const ip = hex64();
      for (let i = 0; i < 3; i++) expect((await request({ ip })).status, `sign-up ${i + 1}`).toBe('created');
      expect((await request({ ip })).status).toBe('throttled');
      // Another address is not held back.
      expect((await request({ ip: hex64() })).status).toBe('created');
      await harnessSql()`
        update public.company_signup set created_at = created_at - interval '61 minutes'
        where ip_key_hash = ${ip}`;
      expect((await request({ ip })).status).toBe('created');
    });

    it('after 24 hours the link is dead, nothing is made, and the email may sign up again', async () => {
      const email = nextEmail();
      const hash = tokenHash();
      const r = await request({ email, hash });
      await harnessSql()`
        update public.company_signup set expires_at = now() - interval '1 second'
        where id = ${r.signupId as string}::uuid`;
      expect(await status(hash)).toEqual({ live: false });
      expect(await finish(hash)).toEqual({ status: 'refused' });
      expect(await hookAllows(email)).toBe(false);
      expect((await request({ email })).status).toBe('created');
    });

    it('answers unavailable for an email that can already sign in, and writes nothing', async () => {
      const tenant = await createTenant();
      const member = await createMember({ tenantId: tenant, scope: 'all' });
      expect((await request({ email: member.email })).status).toBe('unavailable');
      const [n] = await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.company_signup where email = ${member.email}`;
      expect(n.n).toBe(0);
    });

    it('refuses a bad email, an empty name and a hash of the wrong shape (22023)', async () => {
      for (const bad of [
        { email: 'not-an-email' },
        { company: '   ' },
        { person: '' },
        { company: 'x'.repeat(101) },
        { hash: 'abc' },
        { ip: 'abc' },
      ]) {
        await expect(request(bad), JSON.stringify(bad)).rejects.toMatchObject({ code: '22023' });
      }
    });
  });

  describe('finishing the link (Settled "Sign-up against the invite-only hook", "Seeding a new company", "Terms")', () => {
    let email = '';
    let hash = '';
    let company: Result;
    let termsAt: Date;
    let finishedAt = 0;

    beforeAll(async () => {
      email = nextEmail();
      hash = tokenHash();
      const r = await request({ email, hash, company: 'Harbor Remodeling', person: 'Dana Reyes' });
      [{ terms_accepted_at: termsAt }] = await harnessSql()<{ terms_accepted_at: Date }[]>`
        select terms_accepted_at from public.company_signup where id = ${r.signupId as string}::uuid`;
      finishedAt = Date.now();
      company = made(await finish(hash));
    });

    it('makes the tenant, the app_user and an active Owner membership on All projects', async () => {
      expect(company.status).toBe('created');
      expect(company.email).toBe(email);
      const [row] = await harnessSql()<
        {
          tenant_name: string;
          billing_exempt: boolean;
          user_name: string;
          user_email: string;
          status: string;
          scope: string;
          preset: string;
        }[]
      >`select t.name as tenant_name, t.billing_exempt, u.name as user_name, u.email as user_email,
          m.status, m.scope, r.preset
        from public.membership m
        join public.tenant t on t.id = m.tenant_id
        join public.app_user u on u.id = m.user_id
        join public.role r on r.id = m.role_id and r.tenant_id = m.tenant_id
        where m.id = ${company.membershipId as string}::uuid`;
      expect(row).toEqual({
        tenant_name: 'Harbor Remodeling',
        billing_exempt: false,
        user_name: 'Dana Reyes',
        user_email: email,
        status: 'active',
        scope: 'all',
        preset: 'owner',
      });
    });

    it('the existing sign-in now lets this email in (the hook is unchanged)', async () => {
      expect(await hookAllows(email)).toBe(true);
    });

    it('copies the terms time to the tenant and starts onboarding at the Company step', async () => {
      const [t] = await harnessSql()<{ terms_accepted_at: Date; onboarding_step: string }[]>`
        select terms_accepted_at, onboarding_step from public.tenant where id = ${company.tenantId as string}::uuid`;
      expect(t.terms_accepted_at.getTime()).toBe(termsAt.getTime());
      expect(t.onboarding_step).toBe('company');
    });

    it('writes the billing account trialing, with the trial ending 14 days from now (Q-0237)', async () => {
      const [b] = await harnessSql()<{ status: string; trial_ends_at: Date; lapsed_at: Date | null }[]>`
        select status, trial_ends_at, lapsed_at from public.billing_account
        where tenant_id = ${company.tenantId as string}::uuid`;
      expect(b.status).toBe('trialing');
      expect(b.lapsed_at).toBeNull();
      const expected = finishedAt + 14 * DAY_MS;
      expect(Math.abs(b.trial_ends_at.getTime() - expected)).toBeLessThan(60_000);
    });

    it('keeps the trial end the caller gives (Stripe\'s own trial end)', async () => {
      const h = tokenHash();
      await request({ hash: h });
      const end = new Date(Date.now() + 14 * DAY_MS + 5 * HOUR_MS);
      end.setMilliseconds(0);
      const r = made(await finish(h, end.toISOString()));
      const [b] = await harnessSql()<{ trial_ends_at: Date }[]>`
        select trial_ends_at from public.billing_account where tenant_id = ${r.tenantId as string}::uuid`;
      expect(b.trial_ends_at.getTime()).toBe(end.getTime());
    });

    it('seeds the company with every per-company seed of supabase/seed.sql, table by table', async () => {
      // A company seeded the way supabase/seed.sql seeds one: a bare tenant, then each seed the file runs.
      const seedSql = readFileSync(path.join(repoRoot, 'supabase', 'seed.sql'), 'utf8');
      const seeds = [...seedSql.matchAll(/select private\.(seed_[a-z_]+)\(id\) from public\.tenant;/g)].map(
        (m) => m[1],
      );
      expect(seeds.length).toBeGreaterThan(0);
      const seeded = await createTenant();
      const sql = harnessSql();
      for (const fn of seeds) await sql`select ${sql(`private.${fn}`)}(${seeded}::uuid)`;

      const want = await rowCounts(seeded);
      const got = await rowCounts(company.tenantId as string);
      // What a signed-up company has beyond its seeds: the owner, the owner's switches, the trial and the
      // sign-up row it came from.
      const OWN = { membership: 1, billing_account: 1, company_signup: 1 } as const;
      for (const [table, n] of Object.entries(OWN)) {
        expect(got[table], table).toBe(n);
        expect(want[table], table).toBe(0);
      }
      expect(got.user_permission, 'the owner has switches').toBeGreaterThan(0);
      const skip = new Set<string>([...Object.keys(OWN), 'user_permission', 'event_log', 'job']);
      const pick = (counts: Record<string, number>) =>
        Object.fromEntries(Object.entries(counts).filter(([t]) => !skip.has(t)));
      expect(pick(got)).toEqual(pick(want));
      // The seeds wrote something, so the comparison is not empty against empty.
      expect(Object.values(pick(want)).reduce((a, b) => a + b, 0)).toBeGreaterThan(0);
    });

    it('a link works once: a second Finish is refused and makes no second company', async () => {
      expect(await status(hash)).toEqual({ live: false });
      expect(await finish(hash)).toEqual({ status: 'refused' });
      const [n] = await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.membership m
        join public.app_user u on u.id = m.user_id where u.email = ${email}`;
      expect(n.n).toBe(1);
      const [s] = await harnessSql()<{ tenant_id: string; consumed_at: Date | null }[]>`
        select tenant_id, consumed_at from public.company_signup where token_sha256 = ${hash}`;
      expect(s.tenant_id).toBe(company.tenantId);
      expect(s.consumed_at).not.toBeNull();
    });

    it('refuses an unknown link and a hash of the wrong shape', async () => {
      expect(await finish(tokenHash())).toEqual({ status: 'refused' });
      expect(await finish('nope')).toEqual({ status: 'refused' });
      expect(await status('nope')).toEqual({ live: false });
    });

    it('refuses a link whose email joined a company after the sign-up was written', async () => {
      const tenant = await createTenant();
      const member = await createMember({ tenantId: tenant, scope: 'all', status: 'deactivated' });
      const h = tokenHash();
      expect((await request({ email: member.email, hash: h })).status).toBe('created');
      await harnessSql()`
        update public.membership set status = 'active' where id = ${member.membershipId}::uuid`;
      expect(await status(h)).toEqual({ live: false });
      expect(await finish(h)).toEqual({ status: 'refused' });
    });
  });

  describe('who may call what', () => {
    let s: Session;

    beforeAll(async () => {
      const tenant = await createTenant();
      const member = await createMember({ tenantId: tenant, scope: 'all' });
      s = await signIn(member.email);
    });

    it('a signed-in member cannot run the sign-up functions or read the sign-up rows', async () => {
      const db = s.serverDb as unknown as SupabaseClient;
      const calls: [string, Record<string, unknown>][] = [
        [
          'signup_request',
          {
            p_email: nextEmail(),
            p_company_name: 'X',
            p_person_name: 'Y',
            p_token_sha256: tokenHash(),
            p_ip_key_hash: null,
          },
        ],
        ['signup_status', { p_token_sha256: tokenHash() }],
        ['signup_discard', { p_signup_id: '00000000-0000-4000-8000-000000000000' }],
        [
          'finish_company_signup',
          {
            p_token_sha256: tokenHash(),
            p_customer: newCustomerId(),
            p_subscription: null,
            p_trial_ends_at: null,
          },
        ],
      ];
      for (const [fn, args] of calls) {
        const { error } = await db.rpc(fn, args);
        expect(error?.code, fn).toBe('42501');
      }
      const { data, error } = await db.from('company_signup').select('id');
      expect(error).toBeNull();
      expect(data).toEqual([]);
    });
  });

  describe('onboarding steps (Settled "Onboarding steps")', () => {
    let a = '';
    let b = '';
    let ownerA: Session;
    let ownerB: Session;
    let plainA: Session;

    const stepOf = async (tenant: string) =>
      (
        await harnessSql()<{ onboarding_step: string | null }[]>`
          select onboarding_step from public.tenant where id = ${tenant}::uuid`
      )[0].onboarding_step;
    const advance = (s: Session, step: string) =>
      (s.serverDb as unknown as SupabaseClient).rpc('onboarding_advance', { p_step: step });

    beforeAll(async () => {
      a = await createTenant();
      b = await createTenant();
      const ma = await createMember({ tenantId: a, scope: 'all' });
      const mb = await createMember({ tenantId: b, scope: 'all' });
      const pa = await createMember({ tenantId: a, scope: 'all' });
      await setPermissions(a, ma.membershipId, ['view_projects', 'settings_company', 'settings_users']);
      await setPermissions(b, mb.membershipId, ['view_projects', 'settings_company', 'settings_users']);
      await setPermissions(a, pa.membershipId, ['view_projects']);
      await harnessSql()`
        update public.tenant set onboarding_step = 'company' where id in (${a}::uuid, ${b}::uuid)`;
      ownerA = await signIn(ma.email);
      ownerB = await signIn(mb.email);
      plainA = await signIn(pa.email);
    });

    it('a company never in onboarding has no step', async () => {
      expect(await stepOf(await createTenant())).toBeNull();
    });

    it('a member without the Company settings switch cannot finish a step', async () => {
      const { error } = await advance(plainA, 'company');
      expect(error?.code).toBe('42501');
      expect(await stepOf(a)).toBe('company');
    });

    it('a step that is not the current one changes nothing; an unknown step is refused', async () => {
      const { data, error } = await advance(ownerA, 'team');
      expect(error).toBeNull();
      expect(data).toEqual({ step: 'company' });
      expect(await stepOf(a)).toBe('company');
      expect((await advance(ownerA, 'billing')).error?.code).toBe('22023');
    });

    it('Company then Invite your team then finished, and only in the member\'s own company', async () => {
      expect((await advance(ownerA, 'company')).data).toEqual({ step: 'team' });
      expect(await stepOf(a)).toBe('team');
      // The owner who leaves here resumes at the first unfinished step: it is stored.
      expect(await stepOf(b)).toBe('company');
      expect((await advance(ownerA, 'team')).data).toEqual({ step: null });
      expect(await stepOf(a)).toBeNull();
      expect(await stepOf(b)).toBe('company');
      // A repeat after the end is safe.
      expect((await advance(ownerA, 'team')).data).toEqual({ step: null });
      // Company B's owner moves only company B.
      expect((await advance(ownerB, 'company')).data).toEqual({ step: 'team' });
      expect(await stepOf(a)).toBeNull();
    });

    it('a member reads only their own company\'s step', async () => {
      const { data, error } = await (ownerA.serverDb as unknown as SupabaseClient)
        .from('tenant')
        .select('id, onboarding_step');
      expect(error).toBeNull();
      expect(data).toEqual([{ id: a, onboarding_step: null }]);
    });
  });

  // Rule 4: one company's sign-up row is invisible and unwritable to another company's member.
  describeTenantIsolation('company_signup', {
    makeRow: (tenantId) => ({
      tenant_id: tenantId,
      email: nextEmail(),
      company_name: 'Harbor Remodeling',
      person_name: 'Dana Reyes',
      token_sha256: tokenHash(),
      consumed_at: new Date().toISOString(),
    }),
    update: { company_name: 'Changed' },
  });
});
