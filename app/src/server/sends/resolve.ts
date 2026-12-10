// EZD-111 (vault/plans/EZD-111.md P111 S6, D-Resolver; 03b rule 11; Q-0700 03 row; 09p Token #2-#4): the client
// link's lookup for the client page (EZD-1202) and the Share panel (EZD-1201). A value that is not a token shape
// returns null without a database call; otherwise resolve_sent_package with the token's hash, through a
// signed-out client that carries the API gate header (the client page has no member session). Unknown,
// expired and revoked links, and links of a deleted project, return null.
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSessionClient, type SessionCookieJar } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { hashClientToken, isClientToken } from './token';

export type ResolvedSentPackage = {
  sentPackageId: string;
  tenantId: string;
  projectId: string;
  modelVersionId: string;
  kind: 'client' | 'permit' | 'co' | 'supplier';
  expiresAt: string;
};

const SIGNED_OUT_JAR: SessionCookieJar = { getAll: () => [], set: () => {}, isHttps: () => false };

export async function resolveClientLink(
  token: unknown,
  client?: SupabaseClient<Database>,
): Promise<ResolvedSentPackage | null> {
  if (!isClientToken(token)) return null;
  const db = client ?? createSessionClient(SIGNED_OUT_JAR);
  const { data, error } = await db.rpc('resolve_sent_package', {
    p_token_hash: hashClientToken(token),
  });
  if (error) throw error;
  const row = data?.[0];
  if (!row) return null;
  return {
    sentPackageId: row.sent_package_id,
    tenantId: row.tenant_id,
    projectId: row.project_id,
    modelVersionId: row.model_version_id,
    kind: row.kind as ResolvedSentPackage['kind'],
    expiresAt: row.expires_at,
  };
}

// EZD-1213 (vault/build/assumptions/EZD-1213.md Settled "What the link is", "Where the render-only link lives"): a
// render-only link, tried after the send links. resolve_render_link answers live with the labelled image's path,
// expired (also once revoked or the render is no longer client-ready) with the company name, unavailable for a locked
// company's link (Q-0795), or null (unknown, malformed). The image is read through the same signed-out client; the storage policy lets
// it read only a live link's labelled image of a client-ready render.
const RENDER_IMAGE_TYPE: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

export type RenderLinkStatus =
  | { status: 'live'; path: string; company: string }
  | { status: 'expired'; company: string }
  | { status: 'unavailable' }
  | { status: 'not_found' };

export async function resolveRenderLink(
  token: unknown,
  client?: SupabaseClient<Database>,
): Promise<RenderLinkStatus> {
  if (!isClientToken(token)) return { status: 'not_found' };
  const db = client ?? createSessionClient(SIGNED_OUT_JAR);
  const { data, error } = await db.rpc('resolve_render_link', { p_token_hash: hashClientToken(token) });
  if (error) throw error;
  const r = data as { status?: unknown; company?: unknown; path?: unknown } | null;
  if (r === null || typeof r !== 'object') return { status: 'not_found' };
  const company = typeof r.company === 'string' ? r.company : '';
  if (r.status === 'expired') return { status: 'expired', company };
  if (r.status === 'unavailable') return { status: 'unavailable' };
  if (r.status === 'live' && typeof r.path === 'string') return { status: 'live', path: r.path, company };
  return { status: 'not_found' };
}

export type RenderLinkImage =
  | { status: 'live'; bytes: Uint8Array; contentType: string }
  | { status: 'expired'; company: string }
  | { status: 'unavailable' }
  | { status: 'not_found' };

export async function readRenderLinkImage(
  token: unknown,
  client?: SupabaseClient<Database>,
): Promise<RenderLinkImage> {
  if (!isClientToken(token)) return { status: 'not_found' };
  const db = client ?? createSessionClient(SIGNED_OUT_JAR);
  const r = await resolveRenderLink(token, db);
  if (r.status !== 'live') return r;
  const { data, error } = await db.storage.from('renders').download(r.path);
  if (error) {
    // Hidden or expired between the two reads (the policy then finds no object), or the file is gone; any other
    // answer is an outage.
    const e = error as { statusCode?: unknown; status?: unknown };
    const code = Number(e.statusCode ?? e.status);
    if (code === 400 || code === 403 || code === 404) return { status: 'not_found' };
    throw error;
  }
  const ext = r.path.slice(r.path.lastIndexOf('.') + 1);
  return {
    status: 'live',
    bytes: new Uint8Array(await data.arrayBuffer()),
    contentType: RENDER_IMAGE_TYPE[ext] ?? 'application/octet-stream',
  };
}
