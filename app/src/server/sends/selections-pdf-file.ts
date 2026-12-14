// EZD-1212 (S18 States "Approved: selections PDF available"; vault/build/assumptions/EZD-1212.md Settled "Who
// downloads, and the Q-0209 box", "How and when the PDF is made"): the signed download link of a send's Selections
// PDF, for the signed-out client and for a member.
//
// Client: client_selections_pdf (anon, keyed by the token's hash, the same live-link filters as the page) answers the
// send only when it is approved; only then is the one fixed file exports/<tenant>/<project>/selections/<send>.pdf
// signed, with the secret key (docs/architecture.md Server-only data access, EZD-1212 exception; no anon storage
// policy), for 900 s; the saved name comes from the function's answer. Member: project_selections_pdf (authenticated, project scope) answers the project's newest
// approved send and the member's own session signs the file (storage_exports_selections_select). Either way, while
// the job has not written the file yet the answer is `preparing`. The token never leaves here and nothing here logs.
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSessionClient, type SessionCookieJar } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { selectionsFileName, selectionsPdfPath } from '../jobs/handlers/selections-pdf';
import { createJobsDbClient } from '../jobs/db';
import { SIGNED_DOWNLOAD_SECONDS } from '../storage/objects';
import { hashClientToken, isClientToken } from './token';

type Db = SupabaseClient<Database>;

const SIGNED_OUT_JAR: SessionCookieJar = { getAll: () => [], set: () => {}, isHttps: () => false };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type SelectionsPdfLink =
  | { status: 'ready'; url: string; name: string; sentPackageId: string }
  | { status: 'preparing' }
  | { status: 'not_found' }
  | { status: 'sell_prices_required' };

// The signed link, or preparing while the file does not exist yet. `name` is the name the browser saves it under.
async function sign(storage: Db, path: string, name: string, sentPackageId: string): Promise<SelectionsPdfLink> {
  const { data, error } = await storage.storage
    .from('exports')
    .createSignedUrl(path, SIGNED_DOWNLOAD_SECONDS, { download: name });
  if (error || !data?.signedUrl) {
    const status = Number((error as { statusCode?: unknown; status?: unknown } | null)?.statusCode ?? NaN);
    const msg = String((error as { message?: unknown } | null)?.message ?? '');
    if (status === 400 || status === 404 || /not.?found/i.test(msg)) return { status: 'preparing' };
    throw error ?? new Error('storage_unavailable');
  }
  return { status: 'ready', url: data.signedUrl, name, sentPackageId };
}

// The saved name from the function's parts: "{project} Selections Version N.pdf" (or "Rev N").
function fileName(r: Record<string, unknown>): string {
  const project = typeof r.projectName === 'string' && r.projectName.trim() !== '' ? r.projectName : 'Project';
  const label =
    typeof r.revNo === 'number' ? `Rev ${r.revNo}` : `Version ${typeof r.versionNo === 'number' ? r.versionNo : 0}`;
  return selectionsFileName(project, label);
}

/** The client's link to the Selections PDF of the approved send behind `token`. */
export async function clientSelectionsPdfLink(
  token: unknown,
  opts: { client?: Db; storage?: Db } = {},
): Promise<SelectionsPdfLink> {
  if (!isClientToken(token)) return { status: 'not_found' };
  const db = opts.client ?? createSessionClient(SIGNED_OUT_JAR);
  const { data, error } = await db.rpc('client_selections_pdf', { p_token_hash: hashClientToken(token) });
  if (error) throw error;
  const r = (data ?? null) as Record<string, unknown> | null;
  if (r === null || typeof r !== 'object') return { status: 'not_found' };
  const { tenantId, projectId, sentPackageId } = r;
  if (typeof tenantId !== 'string' || typeof projectId !== 'string' || typeof sentPackageId !== 'string') {
    return { status: 'not_found' };
  }
  if (![tenantId, projectId, sentPackageId].every((id) => UUID.test(id))) return { status: 'not_found' };
  const storage = opts.storage ?? createJobsDbClient();
  return sign(storage, selectionsPdfPath(tenantId, projectId, sentPackageId), fileName(r), sentPackageId);
}

/**
 * A member's link to the Selections PDF of the project's newest approved client send; not_found when the project is
 * out of reach or has no approved send. The caller checks Send to client. EZD-2147 (Q-0933): a send with the
 * allowance summary needs See sell prices as well (`seeSellPrices`); without it the answer is sell_prices_required and
 * nothing is signed (the storage policy refuses it too).
 */
export async function projectSelectionsPdfLink(
  db: Db,
  tenantId: string,
  projectId: string,
  opts: { seeSellPrices: boolean },
): Promise<SelectionsPdfLink> {
  const r = await newestApprovedSend(db, projectId);
  if (r === null) return { status: 'not_found' };
  if (r.row.allowanceSummary !== false && !opts.seeSellPrices) return { status: 'sell_prices_required' };
  return sign(db, selectionsPdfPath(tenantId, projectId, r.sendId), fileName(r.row), r.sendId.toLowerCase());
}

// The project's newest approved client send as project_selections_pdf answers it; null when the project is out of
// reach or has no approved send.
async function newestApprovedSend(
  db: Db,
  projectId: string,
): Promise<{ row: Record<string, unknown>; sendId: string } | null> {
  const { data, error } = await db.rpc('project_selections_pdf', { p_project: projectId });
  if (error) throw error;
  const r = (data ?? null) as Record<string, unknown> | null;
  if (r === null || typeof r !== 'object') return null;
  const sendId = r.sentPackageId;
  if (typeof sendId !== 'string' || !UUID.test(sendId)) return null;
  return { row: r, sendId };
}

/**
 * EZD-2147 (AC-EZD-2147-2): whether the member is refused the project's Selections PDF for want of See sell prices
 * (the newest approved send has the allowance summary and `seeSellPrices` is false). False when there is no approved
 * send or the project is out of reach: nothing is refused for this reason. The Export menu asks before it lists the
 * item, to show it disabled with the reason. The caller checks Send to client.
 */
export async function projectSelectionsPdfNeedsSellPrices(
  db: Db,
  projectId: string,
  opts: { seeSellPrices: boolean },
): Promise<boolean> {
  if (opts.seeSellPrices) return false;
  const r = await newestApprovedSend(db, projectId);
  return r !== null && r.row.allowanceSummary !== false;
}
