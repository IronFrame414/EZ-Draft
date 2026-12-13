// EZD-1712 (AC-EZD-1712-1; CLAUDE.md rule 4; Q-0237, Q-0794; vault/build/assumptions/EZD-1712.md Settled "Who is an
// office user", "What counts", "Over the plan", "Test numbers"). Expected values: Q-0237 (5 office users included,
// $10 a month per extra office user) and Q-0794 (an active member holding Create projects, Edit model, Issue permit
// sets, Issue revisions, Send to client or any Settings switch is an office user; everyone else is free, whatever
// the role): 5 office users active, a sixth given Send to client counts 6, the Stripe stub receives extra quantity
// 1 and 6 seats are billed; a member with only check off tasks, photo notes and send field measurements changes
// nothing; a pending invite takes no seat; deactivating frees it (quantity 0, 5 billed).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { SupabaseClient } from '@supabase/supabase-js';
import { expectSafeToRunTwice } from '../../../test-harness/jobs/run-twice';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { TENANT_1_ID } from '../../../test-utils/seed-ids';
import { OFFICE_PERMISSION_KEYS } from '../../lib/billing/plan';
import type { PermissionKey } from '../../lib/permissions/catalog';
import type { Database } from '../db/database.types';
import { createBillingSeatSyncHandler } from '../jobs/billing-seat-sync';
import { newCustomerId, newSubscriptionId } from './fixtures/stripe-events';
import { parseBillingSeats } from './seats';
import { stubStripeBilling, type StubSeatCall } from './stripe';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const DAY_MS = 24 * 60 * 60 * 1000;
const FIELD_ONLY: PermissionKey[] = ['check_off_tasks', 'photo_notes', 'send_field_measurement'];
// Five office users, each by a different office switch.
const OFFICE_SETS: PermissionKey[][] = [
  ['view_projects', 'settings_users', 'see_company_costs'],
  ['view_projects', 'edit_model'],
  ['view_projects', 'create_projects'],
  ['view_projects', 'issue_permit_sets'],
  ['view_projects', 'settings_title_block'],
];

async function startTrial(tenant: string) {
  const { error } = await adminDb().rpc('billing_start_trial', {
    p_tenant: tenant,
    p_customer: newCustomerId(),
    p_subscription: newSubscriptionId(),
    p_trial_ends_at: new Date(Date.now() + 14 * DAY_MS).toISOString(),
  });
  if (error) throw error;
}

const seats = async (s: Session) => {
  const { data, error } = await (s.serverDb as unknown as SupabaseClient).rpc('billing_seats');
  if (error) throw error;
  return data as Record<string, unknown>;
};

const billed = async (tenant: string) =>
  (
    await harnessSql()<{ office_seats_billed: number }[]>`
      select office_seats_billed from public.billing_account where tenant_id = ${tenant}::uuid`
  )[0].office_seats_billed;

const queued = async (tenant: string) =>
  Number(
    (
      await harnessSql()<{ n: string }[]>`
        select count(*)::text as n from public.job
        where tenant_id = ${tenant}::uuid and kind = 'billing_seat_sync' and status = 'queued'`
    )[0].n,
  );

/** Marks the company's queued seat sync jobs done, as the runner would after running one. */
const clearQueued = async (tenant: string) => {
  await harnessSql()`
    update public.job set status = 'done', finished_at = now()
    where tenant_id = ${tenant}::uuid and kind = 'billing_seat_sync' and status = 'queued'`;
};

/** Runs the seat sync for one company with the recording Stripe stub (no live call, CLAUDE.md rule 5). */
async function runSync(tenant: string, calls: StubSeatCall[]) {
  const handler = createBillingSeatSyncHandler({
    db: () => adminDb() as unknown as SupabaseClient<Database>,
    stripe: () => stubStripeBilling(calls),
  });
  const outcome = await handler.run({
    job: {
      id: crypto.randomUUID(),
      tenant_id: tenant,
      project_id: null,
      kind: 'billing_seat_sync',
      attempts: 1,
    } as never,
    payload: {},
    state: null,
    progress: async () => {},
    timeLeft: () => Number.MAX_SAFE_INTEGER,
    sleep: async () => {},
    signal: new AbortController().signal,
  });
  await clearQueued(tenant);
  return outcome;
}

describe('EZD-1712 seats meter (database)', () => {
  let a = '';
  let b = '';
  let sA: Session;
  let sB: Session;
  let sixth = '';
  const calls: StubSeatCall[] = [];

  beforeAll(async () => {
    a = await createTenant();
    b = await createTenant();
    await startTrial(a);
    await startTrial(b);
    let first = '';
    for (const keys of OFFICE_SETS) {
      const m = await createMember({ tenantId: a, scope: 'all' });
      await setPermissions(a, m.membershipId, keys);
      if (first === '') first = m.email;
    }
    sA = await signIn(first);
    const mb = await createMember({ tenantId: b, scope: 'all' });
    await setPermissions(b, mb.membershipId, ['view_projects', 'settings_users']);
    sB = await signIn(mb.email);
    await clearQueued(a);
    await clearQueued(b);
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('S1 the database office switches are the Q-0794 list', async () => {
    const [row] = await harnessSql()<{ keys: string[] }[]>`select private.office_permission_keys() as keys`;
    expect([...row.keys].sort()).toEqual([...OFFICE_PERMISSION_KEYS].sort());
    expect([...OFFICE_PERMISSION_KEYS].sort()).toEqual(
      [
        'create_projects',
        'edit_model',
        'issue_permit_sets',
        'issue_revisions',
        'send_to_client',
        'settings_company',
        'settings_users',
        'settings_title_block',
        'settings_sheet_presets',
        'settings_defaults',
        'settings_catalog',
        'settings_render_models',
        'settings_code_edition',
        'settings_libraries',
        'settings_system_status',
      ].sort(),
    );
  });

  it('S2 five office users: 5 of 5, nothing extra sent to Stripe', async () => {
    expect(parseBillingSeats(await seats(sA))).toEqual({ office: 5, field: 0 });
    const out = await runSync(a, calls);
    expect(out).toEqual({ done: { office: 5, extra: 0 } });
    expect(calls).toEqual([]);
    expect(await billed(a)).toBe(5);
  });

  it('S3 AC-EZD-1712-1: a sixth member given Send to client makes 6 of 5, and the stub gets extra quantity 1', async () => {
    // The sixth member starts with field switches only: still 5 office users.
    const m = await createMember({ tenantId: a, scope: 'all' });
    sixth = m.membershipId;
    await setPermissions(a, sixth, ['view_projects', ...FIELD_ONLY]);
    expect(parseBillingSeats(await seats(sA))).toEqual({ office: 5, field: 1 });
    await runSync(a, calls);
    expect(calls).toEqual([]);

    await setPermissions(a, sixth, ['view_projects', ...FIELD_ONLY, 'send_to_client']);
    expect(await queued(a)).toBe(1);
    expect(parseBillingSeats(await seats(sA))).toEqual({ office: 6, field: 0 });
    const out = await runSync(a, calls);
    expect(out).toEqual({ done: { office: 6, extra: 1 } });
    expect(calls.map((c) => c.quantity)).toEqual([1]);
    expect(await billed(a)).toBe(6);
  });

  it('S4 AC-EZD-1712-1: a member with only field switches changes nothing, whatever the role', async () => {
    const before = calls.length;
    const m = await createMember({ tenantId: a, scope: 'all' });
    await harnessSql()`
      update public.membership set role_id = (
        select r.id from public.role r where r.tenant_id = ${a}::uuid and r.preset = 'designer')
      where id = ${m.membershipId}::uuid`;
    await setPermissions(a, m.membershipId, FIELD_ONLY);
    expect(parseBillingSeats(await seats(sA))).toEqual({ office: 6, field: 1 });
    const out = await runSync(a, calls);
    expect(out).toEqual({ done: { office: 6, extra: 1 } });
    expect(calls.length).toBe(before);
    expect(await billed(a)).toBe(6);
    // A change to a field switch alone queues nothing.
    await setPermissions(a, m.membershipId, ['check_off_tasks']);
    expect(await queued(a)).toBe(0);
  });

  it('S5 a pending invite takes no seat; deactivating frees one', async () => {
    const invited = await createMember({ tenantId: a, scope: 'all', status: 'invited' });
    await setPermissions(a, invited.membershipId, ['view_projects', 'edit_model']);
    expect(parseBillingSeats(await seats(sA))).toEqual({ office: 6, field: 1 });
    expect(await queued(a)).toBe(0);

    await harnessSql()`update public.membership set status = 'deactivated' where id = ${sixth}::uuid`;
    expect(await queued(a)).toBe(1);
    expect(parseBillingSeats(await seats(sA))).toEqual({ office: 5, field: 1 });
    const before = calls.length;
    const out = await runSync(a, calls);
    expect(out).toEqual({ done: { office: 5, extra: 0 } });
    expect(calls.slice(before).map((c) => c.quantity)).toEqual([0]);
    expect(await billed(a)).toBe(5);

    await harnessSql()`update public.membership set status = 'active' where id = ${sixth}::uuid`;
    expect(await queued(a)).toBe(1);
    await runSync(a, calls);
    expect(calls.slice(before).map((c) => c.quantity)).toEqual([0, 1]);
    expect(await billed(a)).toBe(6);
  });

  it('S6 one queued seat sync per company at a time', async () => {
    const m = await createMember({ tenantId: a, scope: 'all' });
    await setPermissions(a, m.membershipId, ['view_projects', 'edit_model']);
    await setPermissions(a, m.membershipId, ['view_projects', 'create_projects']);
    expect(await queued(a)).toBe(1);
    expect(await runSync(a, calls)).toEqual({ done: { office: 7, extra: 2 } });
    expect(await billed(a)).toBe(7);
  });

  it('S7 rule 4: each company reads only its own counts; the job functions are service role only', async () => {
    expect(parseBillingSeats(await seats(sB))).toEqual({ office: 1, field: 0 });
    for (const s of [sA, sB]) {
      const db = s.serverDb as unknown as SupabaseClient;
      const read = await db.rpc('billing_seat_sync_read', { p_tenant: a });
      expect(read.error).not.toBeNull();
      const write = await db.rpc('billing_set_office_seats', { p_tenant: b, p_seats: 50 });
      expect(write.error).not.toBeNull();
    }
    expect(await billed(b)).toBe(5);
    expect(await billed(a)).toBe(7);
  });

  it('S8 an unbilled company and Worth Properties: no meter and no seat sync queued', async () => {
    const c = await createTenant();
    const m = await createMember({ tenantId: c, scope: 'all' });
    await setPermissions(c, m.membershipId, ['view_projects', 'settings_users', 'edit_model']);
    const sC = await signIn(m.email);
    expect(await seats(sC)).toEqual({ applies: false });
    expect(await queued(c)).toBe(0);
    const [t1] = await harnessSql()<{ applies: boolean }[]>`
      select private.billing_applies(${TENANT_1_ID}::uuid) as applies`;
    expect(t1.applies).toBe(false);
    const calls1: StubSeatCall[] = [];
    expect(await runSync(TENANT_1_ID, calls1)).toEqual({ done: { office: null, extra: null } });
    expect(calls1).toEqual([]);
  });

  describe('S9 the job is safe to run twice', () => {
    afterEach(() => {
      vi.unstubAllEnvs();
    });

    it('S9 billing_seat_sync run twice gives the same result', async () => {
      vi.stubEnv('STRIPE_MODE', 'stub');
      vi.stubEnv('STRIPE_WEBHOOK_SECRET', 'whsec_test_seats');
      await harnessSql()`update public.billing_account set office_seats_billed = 5 where tenant_id = ${a}::uuid`;
      await expectSafeToRunTwice('billing_seat_sync', { payload: {}, job: { tenant_id: a } });
      expect(await billed(a)).toBe(7);
    });
  });
});
