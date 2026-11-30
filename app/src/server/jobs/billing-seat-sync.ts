// EZD-1712 (AC-EZD-1712-1; Q-0237, Q-0794; vault/build/assumptions/EZD-1712.md Settled "Over the plan"): the
// company-level job a seat change queues (supabase/migrations/20261129213000_billing_seats.sql). It reads the
// office user count when it runs (never from the payload) and sets the Stripe extra-seat quantity to
// max(0, office - 5), then records the office seats billed. When the quantity Stripe already bills is right it
// calls nothing, so a field or crew member changes nothing. Safe to run twice: the quantity is absolute and the
// Stripe call carries an idempotency key from the job id and the quantity. Billing off, an exempt company or one
// with no subscription: done with nothing sent.
import { z } from 'zod';
import type { SupabaseClient } from '@supabase/supabase-js';
import { PLAN, extraOfficeSeats } from '../../lib/billing/plan';
import { billingConfig } from '../billing/config';
import { stripeBilling, type StripeBilling } from '../billing/stripe';
import type { Database } from '../db/database.types';
import { createJobsDbClient } from './db';
import type { JobHandler } from './registry';

export type BillingSeatSyncResult = { office: number | null; extra: number | null };

export type BillingSeatSyncDeps = {
  db: () => SupabaseClient<Database>;
  /** Null when billing is off. */
  stripe: () => StripeBilling | null;
};

const defaultDeps: BillingSeatSyncDeps = {
  db: createJobsDbClient,
  stripe: () => {
    const config = billingConfig();
    return config === null ? null : stripeBilling(config);
  },
};

const NOTHING: BillingSeatSyncResult = { office: null, extra: null };

const readSchema = z.union([
  z.object({ applies: z.literal(false) }),
  z.object({
    applies: z.literal(true),
    subscription: z.string().nullable(),
    office_seats_billed: z.number().int().nonnegative(),
    office: z.number().int().nonnegative(),
    field: z.number().int().nonnegative(),
  }),
]);

export function createBillingSeatSyncHandler(
  deps: BillingSeatSyncDeps = defaultDeps,
): JobHandler<Record<string, never>, Record<string, never>, BillingSeatSyncResult> {
  return {
    kind: 'billing_seat_sync',
    payload: z.object({}).strict() as never,
    state: z.object({}).strict() as never,
    result: z.object({ office: z.number().int().nullable(), extra: z.number().int().nullable() }),
    maxAttempts: 5,
    async run(ctx) {
      const stripe = deps.stripe();
      if (stripe === null) return { done: NOTHING };
      const db = deps.db();
      const tenant = ctx.job.tenant_id;
      const { data, error } = await db.rpc('billing_seat_sync_read', { p_tenant: tenant });
      if (error) throw error;
      const read = readSchema.parse(data);
      if (!read.applies) return { done: NOTHING };
      const extra = extraOfficeSeats(read.office);
      const result = { office: read.office, extra };
      if (read.subscription === null) return { done: result };
      if (extraOfficeSeats(read.office_seats_billed) === extra) return { done: result };
      await stripe.setExtraSeats({
        subscription: read.subscription,
        quantity: extra,
        idempotencyKey: `billing_seat_sync:${ctx.job.id}:${extra}`,
      });
      const set = await db.rpc('billing_set_office_seats', {
        p_tenant: tenant,
        p_seats: PLAN.includedOfficeUsers + extra,
      });
      if (set.error) throw set.error;
      return { done: result };
    },
  };
}

export const billingSeatSyncHandler = createBillingSeatSyncHandler();
