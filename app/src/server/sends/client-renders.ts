// EZD-1203 (AC-EZD-1203-1 "An approved but not client-ready render does not appear"; S18 Render gallery; Q-0700 03
// row; 03b rule 11; 11 Operations "files are served through short-lived signed links"; vault/build/assumptions/
// EZD-1203.md Settled rows): the signed-out client page's render gallery. Two independent reads start together
// (CLAUDE.md rule 11): resolve_share_link for the status (expired with the company name, unavailable, not found) and
// client_renders for the send's ticked renders that are still client-ready (or their newest client-ready version), in
// code order. Each render's 1600 px preview, 400 px thumb and, from a site photo, the photo's display copy are signed
// for SIGNED_DOWNLOAD_SECONDS through the signed-out client, which the storage policy lets sign only a live client
// link's gallery files (20261209193311_client_renders.sql). A before photo whose display copy cannot be signed (not
// written yet) is left out: that slide shows the render with no slider. Only the fields of ClientRenderView leave here
// (no cost data); the token never leaves here and nothing in this file logs.
// EZD-3146 (2.5D build spec "Image rules"; AC-EZD-3146-3): each render also carries outOfDate, client_renders'
// out_of_date (an object of the project's model saved after the render was requested), and no other new field.
import type { SupabaseClient } from '@supabase/supabase-js';
import {
  byRenderCode,
  type ClientRendersResult,
  type ClientRenderView,
} from '../../components/client/client-page-model';
import { createSessionClient, type SessionCookieJar } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { RENDERS_BUCKET } from '../renders/paths';
import type { StoragePath } from '../jobs/storage-path';
import { resolveShareLink } from '../share-links/share-links';
import { MEDIA_BUCKET } from '../site-photos/paths';
import { SIGNED_DOWNLOAD_SECONDS, StorageError, signedDownloadUrl } from '../storage/objects';
import { hashClientToken, isClientToken } from './token';

type Db = SupabaseClient<Database>;

const SIGNED_OUT_JAR: SessionCookieJar = { getAll: () => [], set: () => {}, isHttps: () => false };

type Row = {
  id: string;
  code: string | null;
  name: string | null;
  preview_path: string;
  thumb_path: string;
  design_option_id: string | null;
  camera_view_id: string | null;
  site_photo_id: string | null;
  before_path: string | null;
  out_of_date: boolean;
};

const sign = (db: Db, bucket: StoragePath['bucket'], path: string) =>
  signedDownloadUrl(db, { bucket, path }, { expiresIn: SIGNED_DOWNLOAD_SECONDS });

// A file the policy will not sign (hidden between the two reads) or that is gone answers null; a storage outage
// throws, so the route answers 500 and the card shows its failed line instead of an empty gallery.
async function signOrMissing(db: Db, path: string): Promise<string | null> {
  try {
    return await sign(db, RENDERS_BUCKET, path);
  } catch (e) {
    if (e instanceof StorageError && e.code === 'object_not_found') return null;
    throw e;
  }
}

async function toView(db: Db, r: Row): Promise<ClientRenderView | null> {
  const [src, thumb, before] = await Promise.all([
    signOrMissing(db, r.preview_path),
    signOrMissing(db, r.thumb_path),
    r.before_path === null ? Promise.resolve(null) : sign(db, MEDIA_BUCKET, r.before_path).catch(() => null),
  ]);
  // A render whose files cannot be signed (hidden between the two reads, or a file gone) is left out.
  if (src === null || thumb === null) return null;
  return {
    id: r.id,
    code: r.code,
    name: r.name,
    src,
    thumb,
    before,
    designOptionId: r.design_option_id,
    cameraViewId: r.camera_view_id,
    sitePhotoId: r.site_photo_id,
    outOfDate: r.out_of_date === true,
  };
}

export async function loadClientRenders(token: unknown, opts: { client?: Db } = {}): Promise<ClientRendersResult> {
  if (!isClientToken(token)) return { status: 'not_found' };
  const db = opts.client ?? createSessionClient(SIGNED_OUT_JAR);
  const [status, read] = await Promise.all([
    resolveShareLink(token, { view: false, client: db }),
    db.rpc('client_renders', { p_token_hash: hashClientToken(token) }),
  ]);
  if (read.error) throw read.error;
  if (status.status === 'expired') return { status: 'expired', company: status.company };
  if (status.status !== 'active') return { status: status.status };
  const row = read.data as { renders?: Row[] } | null;
  // The link turned off between the two reads.
  if (row === null || typeof row !== 'object') return { status: 'not_found' };
  const rows = Array.isArray(row.renders) ? row.renders : [];
  const views = await Promise.all(rows.map((r) => toView(db, r)));
  return { status: 'active', renders: byRenderCode(views.filter((v): v is ClientRenderView => v !== null)) };
}
