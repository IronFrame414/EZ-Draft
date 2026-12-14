// EZD-1210 (S18 Signature card "Verify email input + Verify"; R24 #32; 03b rule 11; AC-EZD-1210-1;
// vault/build/assumptions/EZD-1210.md Settled "Email check", "Verified state"): the signed-out client's email check
// before signing. Only verify_client_email decides: it trims and lower-cases both sides, compares them with the
// project's customer email, counts wrong tries (five per hour per send and address key, EZD-2101) and writes
// client.verified once per send. The answer only unlocks the page; Approve (EZD-1211) checks the email again on the server. The token and the typed
// email never leave here and nothing in this file logs.
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSessionClient, type SessionCookieJar } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { hashClientToken, isClientToken } from './token';

type Db = SupabaseClient<Database>;

const SIGNED_OUT_JAR: SessionCookieJar = { getAll: () => [], set: () => {}, isHttps: () => false };

/** The longest email address the check accepts (RFC 5321 path limit). */
export const MAX_EMAIL = 320;

export type VerifyResult =
  | { status: 'verified'; maskedEmail: string; name: string }
  | { status: 'mismatch' }
  | { status: 'throttled' }
  | { status: 'not_found' };

export async function verifyClientEmail(
  token: unknown,
  email: string,
  opts: { client?: Db; ipKey?: string | null } = {},
): Promise<VerifyResult> {
  if (!isClientToken(token)) return { status: 'not_found' };
  const db = opts.client ?? createSessionClient(SIGNED_OUT_JAR);
  const { data, error } = await db.rpc('verify_client_email', {
    p_token_hash: hashClientToken(token),
    // JavaScript trim also drops newlines, tabs and no-break spaces a pasted email may carry (Postgres btrim
    // drops spaces only).
    p_email: email.trim(),
    // EZD-2101: the caller's address key (client-link-throttle.ts); wrong tries are counted per send and per key.
    // A null key is the count of calls with no address (the generated type has no null).
    p_ip_key: (opts.ipKey ?? null) as string,
  });
  if (error) throw error;
  const r = (data ?? {}) as Record<string, unknown>;
  if (r.status === 'verified' && typeof r.maskedEmail === 'string') {
    return { status: 'verified', maskedEmail: r.maskedEmail, name: typeof r.name === 'string' ? r.name : '' };
  }
  if (r.status === 'mismatch' || r.status === 'throttled') return { status: r.status };
  return { status: 'not_found' };
}
