// EZD-2101 (security audit 2026-12-11 N1, external audit X14; AC-EZD-2101-1, AC-EZD-2101-3;
// vault/build/assumptions/EZD-2101.md): the client link routes' per-address count, apart from the error tunnel's
// (tunnel-throttle.ts keeps Q-0276's 60). The eight /api/c/<token> routes, the client page (GET /c/<token>) and
// /api/share-links/resolve each take one slot per call: 600 per address per rolling hour (client_link_take). The
// address is EZD-033's clientIp; its key is throttleKey('ip', 'client-link:<address>'), a prefix the tunnel's key
// (throttleKey('ip', '<address>')) never has, so no address reaches the database and the two counts never share a
// key. On Vercel an address that cannot be read is the shared 'unknown' key and is counted like any other. Unlike
// the tunnel the count fails closed: a database error throws, and the route answers its 500.
import type { SupabaseClient } from '@supabase/supabase-js';
import { clientIp, throttleKey } from '../auth/throttle';
import type { Database } from '../db/database.types';
import { alertStoreClient } from './report';

/** Client link calls per address per rolling hour (the database function holds the same number). */
export const CLIENT_LINK_LIMIT = 600;

/** The address key of a client link request, or null when the request has no address (local, tests). */
export function clientLinkKey(
  headers: Headers,
  env: Record<string, string | undefined> = process.env,
): string | null {
  const ip = clientIp(headers, env);
  return ip === null ? null : throttleKey('ip', `client-link:${ip}`);
}

// Takes `events` slots for the key. Throws on any database error.
export async function clientLinkTake(
  client: SupabaseClient<Database>,
  ipKey: string,
  events: number,
): Promise<boolean> {
  const { data, error } = await client.rpc('client_link_take', { p_ip_key: ipKey, p_events: events });
  if (error || typeof data !== 'boolean') {
    throw new Error('client_link_throttle_unavailable', { cause: error ?? undefined });
  }
  return data;
}

/** True when the call may pass. No address means no count. Throws when the count cannot be taken (fail closed). */
export async function clientLinkAllows(
  headers: Headers,
  env: Record<string, string | undefined> = process.env,
): Promise<boolean> {
  const ipKey = clientLinkKey(headers, env);
  if (ipKey === null) return true;
  return clientLinkTake(alertStoreClient(), ipKey, 1);
}
