// EZD-1712 (AC-EZD-1712-1; Q-0237, Q-0794; vault/build/assumptions/EZD-1712.md Settled): the seats meter's read and
// the start of a seat sync. The counts come from public.billing_seats (the signed-in member's company only); null
// when billing is off, the company is not billed (Worth Properties, billing exempt) or the read failed, so no meter
// shows. A member write that can change the count starts the job runner after the response (the database trigger
// has queued billing_seat_sync; the minute sweep runs it otherwise).
import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { SeatCounts } from '../../lib/billing/plan';
import { createSessionClient } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { reportError } from '../errors/report';
import { kickJobRunner } from '../jobs/kick';
import { billingEnabled } from './config';

const count = (v: unknown): number | null =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 ? v : null;

export function parseBillingSeats(raw: unknown): SeatCounts | null {
  const o = (raw ?? {}) as Record<string, unknown>;
  if (o.applies !== true) return null;
  const office = count(o.office);
  const field = count(o.field);
  if (office === null || field === null) return null;
  return { office, field };
}

export async function loadSeatCounts(client: SupabaseClient<Database>): Promise<SeatCounts | null> {
  const { data, error } = await client.rpc('billing_seats');
  if (error) throw error;
  return parseBillingSeats(data);
}

/** The meter's counts for the signed-in company, or null (no meter). */
export async function getSeatCounts(): Promise<SeatCounts | null> {
  if (!billingEnabled()) return null;
  try {
    return await loadSeatCounts(createSessionClient());
  } catch {
    // Code only, never the caught message (ARCH Errors and logging).
    await reportError(new Error('billing_seats_load_failed'), {
      source: 'function',
      location: 'billing.seats',
    });
    return null;
  }
}

/** After a member write: run the queued seat sync now rather than at the next sweep. Never fails the write. */
export function kickSeatSync(): void {
  if (!billingEnabled()) return;
  try {
    kickJobRunner();
  } catch {
    // Outside a request (tests) there is nothing to run after; the sweep runs the job.
  }
}
