// EZD-917 (S12 Controls Tool: Tag, Tool: Link, Rendering canvas, Amber "Not in plan" tag; S12 Validation "Tag code must
// match a cabinet code in the library or a typed size (W x H x D)"; S12 Permissions "Tag, link, Read codes: Add markup,
// plus edit lock"; AC-EZD-917-1; vault/build/assumptions/EZD-917.md Settled "Where tags live", "Tag code validation",
// "Linking and status"): the supplier cabinet tags of one supplier file. Reads go through the member's own client (the
// markup select policy); writes go only through add_supplier_tag and link_supplier_tag
// (20261204160000_supplier_tags.sql), which check Add markup, the project scope and the edit lock again.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import { parseCabinetCode } from '../jobs/supplier-pdf/codes';
import { parseTypedSize, type SupplierTag, type TagStatus } from '../../lib/supplier/tags';

type Db = SupabaseClient<Database>;

export type TagWriteCode =
  | 'permission_denied'
  | 'not_found'
  | 'invalid_input'
  | 'stale_lock_epoch'
  | 'box_taken';

type Fail = { ok: false; code: TagWriteCode };

function failOf(error: { code?: string }): Fail | null {
  if (error.code === '42501') return { ok: false, code: 'permission_denied' };
  if (error.code === 'P0002') return { ok: false, code: 'not_found' };
  if (error.code === '22023') return { ok: false, code: 'invalid_input' };
  return null;
}

/**
 * The code to store for what the user typed, or null when it is refused (Settled "Tag code validation"): a code that
 * parses as a cabinet code, a tenant cabinet catalog model, an order line code of the project, or a typed size
 * "W x H x D" with each part above 0. A cabinet code is stored in capitals; a typed size as typed.
 */
export async function acceptedTagCode(
  client: Db,
  projectId: string,
  typed: string,
): Promise<string | null> {
  const text = typed.trim();
  // PostgREST reads * as a wildcard in ilike, and no cabinet code or size holds one.
  if (text.length === 0 || text.length > 64 || text.includes('*')) return null;
  if (parseTypedSize(text) !== null) return text;
  const code = text.toUpperCase();
  if (parseCabinetCode(code) !== null) return code;
  const catalog = await client
    .from('catalog_item')
    .select('model')
    .eq('category', 'cabinets')
    .ilike('model', escapeLike(code))
    .limit(1);
  if (catalog.error) throw catalog.error;
  if (catalog.data.length > 0) return code;
  const lines = await client
    .from('order_line')
    .select('code')
    .eq('project_id', projectId)
    .ilike('code', escapeLike(code))
    .limit(1);
  if (lines.error) throw lines.error;
  if (lines.data.length > 0) return code;
  return null;
}

// An exact, case-ignoring match for ilike: % and _ and the escape itself are literal.
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

const TAG_COLUMNS = 'id, source_file_id, file_view, geometry, code, tag_status, linked_object_id';

type TagRow = {
  id: string;
  source_file_id: string | null;
  file_view: number | null;
  geometry: unknown;
  code: string | null;
  tag_status: string | null;
  linked_object_id: string | null;
};

const TAG_STATUSES: readonly TagStatus[] = ['unlinked', 'linked', 'mismatch', 'not_in_plan'];

function tagOf(r: TagRow): SupplierTag | null {
  const g = (r.geometry ?? {}) as { x?: unknown; y?: unknown };
  const status = r.tag_status as TagStatus;
  if (
    r.code === null ||
    r.file_view === null ||
    typeof g.x !== 'number' ||
    typeof g.y !== 'number' ||
    !TAG_STATUSES.includes(status)
  )
    return null;
  return {
    id: r.id,
    view: r.file_view,
    x: g.x,
    y: g.y,
    code: r.code,
    status,
    boxId: r.linked_object_id,
  };
}

/** Every tag of the supplier file, oldest first. */
export async function listSupplierTags(
  client: Db,
  projectId: string,
  sourceFileId: string,
): Promise<SupplierTag[]> {
  const { data, error } = await client
    .from('markup')
    .select(TAG_COLUMNS)
    .eq('project_id', projectId)
    .eq('kind', 'cabinet_tag')
    .eq('source_file_id', sourceFileId)
    .order('created_at', { ascending: true })
    .order('id', { ascending: true });
  if (error) throw error;
  return (data ?? []).flatMap((r) => {
    const t = tagOf(r as TagRow);
    return t === null ? [] : [t];
  });
}

type RpcResult = { data: unknown; error: { code?: string } | null };
type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<RpcResult>;
const rpc = (client: Db): Rpc => client.rpc.bind(client) as unknown as Rpc;

/**
 * The edit lock epoch the viewer may write markup under, read with read_edit_lock (EZD-125): the viewer holds the lock,
 * or nobody ever has (epoch 0), the rule markup_holds_lock applies. Null when someone else holds it or the read fails.
 */
export async function writableLockEpoch(
  client: Db,
  projectId: string,
  appUserId: string,
): Promise<number | null> {
  const { data, error } = await rpc(client)('read_edit_lock', { p_project: projectId });
  if (error || data === null || typeof data !== 'object') return null;
  const r = data as { lock_epoch?: unknown; holder_app_user_id?: unknown };
  const epoch = Number(r.lock_epoch);
  if (!Number.isSafeInteger(epoch) || epoch < 0) return null;
  const holder = typeof r.holder_app_user_id === 'string' ? r.holder_app_user_id : null;
  if (holder !== null ? holder.toLowerCase() === appUserId.toLowerCase() : epoch === 0) return epoch;
  return null;
}

export async function addSupplierTag(
  client: Db,
  input: {
    projectId: string;
    sourceFileId: string;
    view: number;
    x: number;
    y: number;
    code: string;
    lockEpoch: number | null;
  },
): Promise<{ ok: true; id: string; status: TagStatus } | Fail> {
  const { data, error } = await rpc(client)('add_supplier_tag', {
    p_project: input.projectId,
    p_source_file: input.sourceFileId,
    p_view: input.view,
    p_geometry: { x: input.x, y: input.y },
    p_code: input.code,
    p_lock_epoch: input.lockEpoch,
  });
  if (error) {
    const f = failOf(error);
    if (f) return f;
    throw error;
  }
  const r = data as { status?: string; id?: string; tag_status?: string };
  if (r.status === 'stale_lock_epoch') return { ok: false, code: 'stale_lock_epoch' };
  if (r.status !== 'ok' || typeof r.id !== 'string') throw new Error('add_supplier_tag_unexpected_result');
  return { ok: true, id: r.id, status: r.tag_status as TagStatus };
}

export async function linkSupplierTag(
  client: Db,
  input: { projectId: string; tagId: string; boxId: string; lockEpoch: number | null },
): Promise<{ ok: true; status: TagStatus; sourceFileId: string; tenantId: string } | Fail> {
  const { data, error } = await rpc(client)('link_supplier_tag', {
    p_project: input.projectId,
    p_tag: input.tagId,
    p_box: input.boxId,
    p_lock_epoch: input.lockEpoch,
  });
  if (error) {
    const f = failOf(error);
    if (f) return f;
    throw error;
  }
  const r = data as { status?: string; tag_status?: string; source_file_id?: string; tenant_id?: string };
  if (r.status === 'stale_lock_epoch') return { ok: false, code: 'stale_lock_epoch' };
  if (r.status === 'box_taken') return { ok: false, code: 'box_taken' };
  if (r.status !== 'ok' || typeof r.source_file_id !== 'string' || typeof r.tenant_id !== 'string')
    throw new Error('link_supplier_tag_unexpected_result');
  return { ok: true, status: r.tag_status as TagStatus, sourceFileId: r.source_file_id, tenantId: r.tenant_id };
}

/**
 * Takes the project's edit lock for the Supplier markup screen with acquire_edit_lock (EZD-125; it needs Edit model),
 * as the editor's open does. The epoch when the caller now holds it; null when another person holds it or the caller
 * may not take it.
 */
export async function acquireTagLock(client: Db, projectId: string, ip: string | null): Promise<number | null> {
  const { data, error } = await rpc(client)('acquire_edit_lock', {
    p_project: projectId,
    p_device_id: null,
    p_ip: ip,
  });
  if (error) {
    if (failOf(error)) return null;
    throw error;
  }
  const r = (data ?? {}) as { status?: unknown; lock_epoch?: unknown };
  const epoch = Number(r.lock_epoch);
  return r.status === 'acquired' && Number.isSafeInteger(epoch) && epoch >= 0 ? epoch : null;
}

/** Gives the lock back when the screen goes away (reason closed), if the caller still holds it at that epoch. */
export async function releaseTagLock(
  client: Db,
  projectId: string,
  lockEpoch: number,
  ip: string | null,
): Promise<boolean> {
  const { data, error } = await rpc(client)('release_edit_lock', {
    p_project: projectId,
    p_reason: 'closed',
    p_lock_epoch: lockEpoch,
    p_ip: ip,
  });
  if (error) {
    if (failOf(error)) return false;
    throw error;
  }
  return ((data ?? {}) as { status?: unknown }).status === 'released';
}
