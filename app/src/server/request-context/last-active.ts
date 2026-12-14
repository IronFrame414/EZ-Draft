// EZD-2156 (AC-EZD-2156-3): the member's last_active_at no longer costs every request a database call. The
// touch runs after the response is sent (Next.js after()) and at most once per membership per
// LAST_ACTIVE_INTERVAL_MS on this server instance; public.touch_last_active() keeps its own 15-minute rule
// (Q-0695, 03-data-model row 34), so two instances never write more often than that either. Nothing here can
// fail or slow the request: a throttled call does no work, and any failure only skips the touch.
import type { SupabaseClient } from '@supabase/supabase-js';
import { after } from 'next/server';
import { createTokenClient } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { reportError } from '../errors/report';

const TOUCH_FAILED = 'last_active_touch_failed';

// EZD-104 (Q-0695, 03-data-model row 34): moves the caller's own last_active_at. Never rejects.
export async function touchLastActive(client: SupabaseClient<Database>): Promise<void> {
  let failed: boolean;
  try {
    const { error } = await client.rpc('touch_last_active');
    // 42501: an ended session or no gate; nothing to move.
    failed = error ? error.code !== '42501' : false;
  } catch {
    failed = true;
  }
  if (!failed) return;
  try {
    await reportError(new Error(TOUCH_FAILED), {
      source: 'function',
      location: 'permissions.last_active',
      alert: false,
    });
  } catch {
    // Never fails the request (Q-0695, 03-data-model row 34).
  }
}

// 15 minutes = 15 x 60 x 1,000 ms: the interval public.touch_last_active() already holds (Q-0695).
export const LAST_ACTIVE_INTERVAL_MS = 900_000;
// The most memberships remembered; past it the memory is emptied (the database rule still holds the interval).
const MAX_REMEMBERED = 10_000;

const lastScheduled = new Map<string, number>();

export function lastActiveDue(membershipId: string, nowMs: number): boolean {
  const last = lastScheduled.get(membershipId);
  return last === undefined || nowMs - last >= LAST_ACTIVE_INTERVAL_MS;
}

export async function noteLastActive(
  client: SupabaseClient<Database>,
  membershipId: string,
  nowMs: number = Date.now(),
): Promise<void> {
  if (!lastActiveDue(membershipId, nowMs)) return;
  if (lastScheduled.size >= MAX_REMEMBERED) lastScheduled.clear();
  lastScheduled.set(membershipId, nowMs);
  try {
    // A cookie read, no network call: getClaims has just verified this same session.
    const { data } = await client.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) throw new Error('no_access_token');
    // The callback of after() may not read the request's cookies (a Server Component render has ended by
    // then), so the touch goes out on a client that holds only the token read here.
    const touchClient = createTokenClient(accessToken);
    after(() => touchLastActive(touchClient));
  } catch {
    // No token, or no request to run after (a script or a test): not touched, so the next request may try.
    lastScheduled.delete(membershipId);
  }
}

// Tests only: forget every membership.
export function resetLastActiveMemory(): void {
  lastScheduled.clear();
}
