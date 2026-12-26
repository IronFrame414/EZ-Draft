// EZD-3135b (2.5D build spec "Selections and materials": the client's selection fills the slot, and "what the client
// approves matches what was modeled"; AC-EZD-3135b-1, AC-EZD-3135b-3; vault/build/assumptions/EZD-3135b.md): the
// signed-out client page's surfaces, read and approved through the link.
//   - loadClientSurfaces: two independent reads start together (CLAUDE.md rule 11): resolve_share_link for the
//     status (expired with the company name, unavailable, not found) and client_surfaces for the send's frozen
//     surfaces with this send's approval time of each. Each image is signed for SIGNED_DOWNLOAD_SECONDS through the
//     signed-out client, which the storage policy lets sign only a frozen surface image of a live client link
//     (20261225120000_client_surfaces.sql); one that cannot be signed is null. Only the fields of ClientSurface leave
//     here: no selection id, no price, cost or supplier field.
//   - approveClientSurface: approve_surface (anon, EZD-3135a) for one frozen surface; the row names the frozen
//     selection, never one the caller sends.
// The token never leaves here and nothing in this file logs.
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  toClientSurfaces,
  type ClientSurface,
  type ClientSurfacesResult,
} from '../../components/client/client-page-model';
import { createSessionClient, type SessionCookieJar } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { resolveShareLink } from '../share-links/share-links';
import { MEDIA_BUCKET } from '../site-photos/paths';
import { SIGNED_DOWNLOAD_SECONDS, StorageError, signedDownloadUrl } from '../storage/objects';
import { hashClientToken, isClientToken } from './token';

type Db = SupabaseClient<Database>;

const SIGNED_OUT_JAR: SessionCookieJar = { getAll: () => [], set: () => {}, isHttps: () => false };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// A file the policy will not sign or that is gone answers null; a storage outage throws, so the route answers 500.
async function signOrMissing(db: Db, path: string | null): Promise<string | null> {
  if (path === null) return null;
  try {
    return await signedDownloadUrl(db, { bucket: MEDIA_BUCKET, path }, { expiresIn: SIGNED_DOWNLOAD_SECONDS });
  } catch (e) {
    if (e instanceof StorageError && e.code === 'object_not_found') return null;
    throw e;
  }
}

export async function loadClientSurfaces(token: unknown, opts: { client?: Db } = {}): Promise<ClientSurfacesResult> {
  if (!isClientToken(token)) return { status: 'not_found' };
  const db = opts.client ?? createSessionClient(SIGNED_OUT_JAR);
  const [status, read] = await Promise.all([
    resolveShareLink(token, { view: false, client: db }),
    db.rpc('client_surfaces', { p_token_hash: hashClientToken(token) }),
  ]);
  if (read.error) throw read.error;
  if (status.status === 'expired') return { status: 'expired', company: status.company };
  if (status.status !== 'active') return { status: status.status };
  const row = read.data as { surfaces?: unknown } | null;
  // The link turned off between the two reads.
  if (row === null || typeof row !== 'object') return { status: 'not_found' };
  const raw = Array.isArray(row.surfaces) ? (row.surfaces as Record<string, unknown>[]) : [];
  const signed = await Promise.all(
    raw.map(async (r): Promise<ClientSurface | null> => {
      const [s] = toClientSurfaces([{ ...r, thumb: null }]);
      if (s === undefined) return null;
      const path = typeof r.thumbPath === 'string' ? r.thumbPath : null;
      return { ...s, thumb: await signOrMissing(db, path) };
    }),
  );
  return { status: 'active', surfaces: signed.filter((s): s is ClientSurface => s !== null) };
}

export type ApproveClientSurfaceResult =
  | { status: 'approved'; objectId: string; slotKey: string; approvedAt: string }
  | { status: 'not_found' }
  | { status: 'invalid' };

export async function approveClientSurface(
  token: unknown,
  objectId: string,
  slotKey: string,
  opts: { client?: Db } = {},
): Promise<ApproveClientSurfaceResult> {
  if (!isClientToken(token)) return { status: 'not_found' };
  if (!UUID.test(objectId) || slotKey.length < 1 || slotKey.length > 200) return { status: 'invalid' };
  const db = opts.client ?? createSessionClient(SIGNED_OUT_JAR);
  const { data, error } = await db.rpc('approve_surface', {
    p_token_hash: hashClientToken(token),
    p_object: objectId,
    p_slot: slotKey,
  });
  if (error) throw error;
  const r = (data ?? {}) as Record<string, unknown>;
  if (r.status === 'approved') {
    return {
      status: 'approved',
      objectId: String(r.objectId),
      slotKey: String(r.slotKey),
      approvedAt: String(r.approvedAt),
    };
  }
  return { status: r.status === 'invalid' ? 'invalid' : 'not_found' };
}
