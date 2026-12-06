// EZD-919 (S12 Keep plan, flag to supplier "with a Copy link button"; board S12 "Copy link gives the same note as a
// link"; Q-0700 03 row; 03b rule 11; vault/build/assumptions/EZD-919.md Settled "Copy link"): the supplier note page's
// read. A value that is not a token shape returns null without a database call; otherwise supplier_note with the
// token's hash, through a signed-out client that carries the API gate header (the supplier has no member session).
// Unknown, expired and revoked links, links of another kind and links of a locked company return null. Only the note,
// the company name and the project address leave here. The token never leaves here and nothing in this file logs.
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSessionClient, type SessionCookieJar } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { hashClientToken, isClientToken } from './token';

export type SupplierNoteView = { note: string; company: string; projectAddress: string; sentAt: string };

const SIGNED_OUT_JAR: SessionCookieJar = { getAll: () => [], set: () => {}, isHttps: () => false };

type Rpc = (
  fn: string,
  args: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: { code?: string } | null }>;

export async function loadSupplierNote(
  token: unknown,
  client?: SupabaseClient<Database>,
): Promise<SupplierNoteView | null> {
  if (!isClientToken(token)) return null;
  const db = client ?? createSessionClient(SIGNED_OUT_JAR);
  const call = db.rpc.bind(db) as unknown as Rpc;
  const { data, error } = await call('supplier_note', { p_token_hash: hashClientToken(token) });
  if (error) throw error;
  const row = (data as { note: string; company: string; project_address: string; sent_at: string }[] | null)?.[0];
  if (!row) return null;
  return { note: row.note, company: row.company, projectAddress: row.project_address, sentAt: row.sent_at };
}
