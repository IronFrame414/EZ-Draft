// EZD-920 (S12 Controls "Suggested catalog matches"; Decisions 5 "With no tag selected, the inspector shows Suggested
// finishes: AI-matched catalog items (door style, color, counter, hardware), each with Confirm or Skip"; Q-0785;
// AC-EZD-920-1 "Skipped suggestions are not saved"; vault/build/assumptions/EZD-920.md Settled rows): the server side
// of Suggested finishes, all under the member's session (RLS and the definer function check again).
// - startFinishSuggestions enqueues one ai_read job (purpose supplier.suggest_finishes) with the rendering and the
//   catalog candidates: Cabinets once per line and finish, Countertops and Hardware; the company's items and this
//   project's own, not deleted or discontinued; no prices. Each category keeps at most 30, and candidates are dropped
//   from the largest category until the payload fits the job limit (16,384 bytes).
// - finishesState reads the file's latest job and its confirmed finishes: per kind, the confirmed rows first, then the
//   suggestions still to decide (an item the catalog no longer has is left out).
// - confirmFinish saves one confirmed finish (confirm_supplier_finish). Skip has no server side: nothing is saved.
// - applyFinish (Confirm and apply) sets the item on the model in one save_objects call under the lock, then confirms
//   with applied_at.
import type { SupabaseClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { Database } from '../db/database.types';
import { enqueueJob } from '../jobs/enqueue';
import { MAX_PAYLOAD_BYTES } from '../jobs/payload-limit';
import {
  SUGGEST_FINISHES_MAX_CANDIDATES,
  SUGGEST_FINISHES_PURPOSE,
  SUGGEST_FINISHES_TEXT_MAX,
  suggestFinishesOutputSchema,
  type CandidateCategory,
  type FinishCandidate,
} from '../jobs/ai-purposes/suggest-finishes';
import { saveObjects } from '../model/model';
import { readSupplierImageFile } from '../storage/source-files';
import { readPlanObjects } from '../supplier-tags/plan';
import {
  emptyKinds,
  FINISH_KINDS,
  type FinishItem,
  type FinishKind,
  type FinishesByKind,
  type FinishesState,
} from '../../lib/supplier/finishes';
import { finishApplyFor } from './apply';

type Db = SupabaseClient<Database>;
type Rpc = (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { code?: string } | null }>;
const rpc = (client: Db): Rpc => client.rpc.bind(client) as unknown as Rpc;

/** Headroom under the job payload limit for the purpose name, file id and storage path. */
const PAYLOAD_BUDGET = MAX_PAYLOAD_BYTES - 1024;
const CATALOG_READ_MAX = 2000;

const clip = (v: string | null): string | null => {
  const s = v?.trim() ?? '';
  return s === '' ? null : s.slice(0, SUGGEST_FINISHES_TEXT_MAX);
};

type CatalogRow = {
  id: string;
  category: string;
  name: string;
  brand: string | null;
  finish: string | null;
  line: string | null;
};

/**
 * The candidates sent to the read (pure): Cabinets once per line and finish (case ignored; the first item in the
 * catalog order stands for the pair), Countertops and Hardware as they are; at most 30 per category; then, while the
 * items take more than `budget` bytes, the last candidate of the largest category is dropped.
 */
export function finishCandidates(rows: readonly CatalogRow[], budget = PAYLOAD_BUDGET): FinishCandidate[] {
  const by: Record<CandidateCategory, FinishCandidate[]> = { cabinets: [], countertops: [], hardware: [] };
  const pairs = new Set<string>();
  for (const r of rows) {
    if (r.category !== 'cabinets' && r.category !== 'countertops' && r.category !== 'hardware') continue;
    const name = clip(r.name);
    if (name === null) continue;
    const c: FinishCandidate = {
      id: r.id,
      category: r.category,
      name,
      brand: clip(r.brand),
      finish: clip(r.finish),
      line: clip(r.line),
    };
    if (r.category === 'cabinets') {
      const key = `${(c.line ?? '').toLowerCase()}\u0000${(c.finish ?? '').toLowerCase()}`;
      if (pairs.has(key)) continue;
      pairs.add(key);
    }
    if (by[r.category].length < SUGGEST_FINISHES_MAX_CANDIDATES) by[r.category].push(c);
  }
  const all = () => [...by.cabinets, ...by.countertops, ...by.hardware];
  const size = () => new TextEncoder().encode(JSON.stringify(all())).byteLength;
  while (size() > budget) {
    const largest = (Object.keys(by) as CandidateCategory[]).reduce((a, b) => (by[b].length > by[a].length ? b : a));
    by[largest].pop();
  }
  return all();
}

async function readCandidates(client: Db, projectId: string): Promise<FinishCandidate[]> {
  const { data, error } = await client
    .from('catalog_item')
    .select('id, category, name, brand, finish, line')
    .in('category', ['cabinets', 'countertops', 'hardware'])
    .is('deleted_at', null)
    .is('discontinued_at', null)
    .or(`project_id.is.null,project_id.eq.${projectId}`)
    .order('category')
    .order('line', { nullsFirst: false })
    .order('finish', { nullsFirst: false })
    .order('name')
    .order('id')
    .limit(CATALOG_READ_MAX);
  if (error) throw error;
  return finishCandidates(data);
}

export type StartedFinishes = { ok: true; jobId: string } | { ok: false; code: 'not_found' };

/** Starts the read of a finished supplier image of the project (404 for anything else). */
export async function startFinishSuggestions(
  client: Db,
  projectId: string,
  sourceFileId: string,
  options: { kick?: () => void } = {},
): Promise<StartedFinishes> {
  const f = await readSupplierImageFile(client, projectId, sourceFileId);
  if (f === null) return { ok: false, code: 'not_found' };
  const items = await readCandidates(client, projectId);
  const payload = {
    purpose: SUGGEST_FINISHES_PURPOSE,
    input: { sourceFileId: f.id, image: { bucket: 'sources', path: f.storagePath }, items },
  };
  const { id } = await enqueueJob(client, { kind: 'ai_read', projectId, payload }, options);
  return { ok: true, jobId: id };
}

async function readItems(client: Db, ids: readonly string[]): Promise<Map<string, FinishItem>> {
  if (ids.length === 0) return new Map();
  const { data, error } = await client
    .from('catalog_item')
    .select('id, name, brand, finish, line')
    .in('id', [...new Set(ids)])
    .is('deleted_at', null);
  if (error) throw error;
  return new Map(data.map((r) => [r.id, { id: r.id, name: r.name, brand: r.brand, finish: r.finish, line: r.line }]));
}

/** The Suggested finishes of one supplier file: its latest read and the finishes confirmed for it. */
export async function finishesState(client: Db, projectId: string, sourceFileId: string): Promise<FinishesState> {
  if (!z.uuid().safeParse(sourceFileId).success) return { status: 'none', kinds: emptyKinds() };
  const [job, confirmed] = await Promise.all([
    client
      .from('job')
      .select('id, status, result')
      .eq('project_id', projectId)
      .eq('kind', 'ai_read')
      .eq('payload->>purpose', SUGGEST_FINISHES_PURPOSE)
      .eq('payload->input->>sourceFileId', sourceFileId)
      .order('created_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle(),
    client
      .from('supplier_finish')
      .select('kind, catalog_item_id, applied_at')
      .eq('project_id', projectId)
      .eq('source_file_id', sourceFileId)
      .order('confirmed_at')
      .order('id'),
  ]);
  if (job.error) throw job.error;
  if (confirmed.error) throw confirmed.error;
  const j = job.data;
  const out =
    j?.status === 'done'
      ? suggestFinishesOutputSchema.safeParse((j.result as { output?: unknown } | null)?.output)
      : null;
  const suggested = out?.success ? out.data : null;
  const items = await readItems(client, [
    ...confirmed.data.map((c) => c.catalog_item_id),
    ...(suggested === null ? [] : FINISH_KINDS.flatMap((k) => suggested[k].map((s) => s.itemId))),
  ]);
  const kinds: FinishesByKind = emptyKinds();
  for (const kind of FINISH_KINDS) {
    const shown = new Set<string>();
    const confidence = new Map((suggested?.[kind] ?? []).map((s) => [s.itemId, s.confidence]));
    for (const c of confirmed.data) {
      const item = items.get(c.catalog_item_id);
      if (c.kind !== kind || item === undefined) continue;
      shown.add(item.id);
      kinds[kind].push({ item, confidence: confidence.get(item.id) ?? null, confirmed: true, appliedAt: c.applied_at });
    }
    for (const s of suggested?.[kind] ?? []) {
      const item = items.get(s.itemId);
      if (item === undefined || shown.has(item.id)) continue;
      kinds[kind].push({ item, confidence: s.confidence, confirmed: false, appliedAt: null });
    }
  }
  if (j === null) return { status: 'none', kinds };
  if (j.status === 'failed' || (j.status === 'done' && suggested === null)) {
    return { status: 'failed', jobId: j.id, kinds };
  }
  if (j.status !== 'done') return { status: 'running', jobId: j.id, kinds };
  return { status: 'done', jobId: j.id, kinds };
}

export type ConfirmCode = 'stale_lock_epoch' | 'permission_denied' | 'not_found' | 'invalid_input';
export type Confirmed = { ok: true; appliedAt: string | null } | { ok: false; code: ConfirmCode };

/** Confirm: saves the suggested item as a finish of the job's supplier file (no model change). */
export async function confirmFinish(
  client: Db,
  input: { projectId: string; jobId: string; kind: FinishKind; itemId: string; lockEpoch: number; applied?: boolean },
): Promise<Confirmed> {
  const { data, error } = await rpc(client)('confirm_supplier_finish', {
    p_project: input.projectId,
    p_job: input.jobId,
    p_kind: input.kind,
    p_item: input.itemId,
    p_applied: input.applied === true,
    p_lock_epoch: input.lockEpoch,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === 'P0002') return { ok: false, code: 'not_found' };
    if (error.code === '22023') return { ok: false, code: 'invalid_input' };
    throw error;
  }
  const r = data as { status?: string; applied_at?: string | null };
  if (r.status === 'stale_lock_epoch') return { ok: false, code: 'stale_lock_epoch' };
  if (r.status !== 'ok') throw new Error('confirm_supplier_finish_unexpected_result');
  return { ok: true, appliedAt: r.applied_at ?? null };
}

export type ApplyCode = ConfirmCode | 'save_conflict' | 'nothing_to_apply';
export type Applied = { ok: true; cabinets: number; appliedAt: string | null } | { ok: false; code: ApplyCode };

/**
 * The job's supplier file, when the job is a finished Suggested finishes read of the project the session can see and
 * it suggested `itemId` for `kind` (confirm_supplier_finish checks the same again).
 */
async function suggestedFile(
  client: Db,
  input: { projectId: string; jobId: string; kind: FinishKind; itemId: string },
): Promise<string | null> {
  const { data, error } = await client
    .from('job')
    .select('payload, result')
    .eq('id', input.jobId)
    .eq('project_id', input.projectId)
    .eq('kind', 'ai_read')
    .eq('status', 'done')
    .eq('payload->>purpose', SUGGEST_FINISHES_PURPOSE)
    .maybeSingle();
  if (error) throw error;
  if (data === null) return null;
  const out = suggestFinishesOutputSchema.safeParse((data.result as { output?: unknown } | null)?.output);
  if (!out.success || !out.data[input.kind].some((s) => s.itemId === input.itemId)) return null;
  const file = (data.payload as { input?: { sourceFileId?: unknown } } | null)?.input?.sourceFileId;
  return typeof file === 'string' ? file : null;
}

/**
 * Confirm and apply (Q-0785): the item on every cabinet linked to a tag of the job's rendering (door style, colour) or
 * on the countertop pieces over them (counter), saved in one save_objects call under the lock, then confirmed with
 * applied_at. The suggestion is checked before the model is read; a refused save writes nothing. Nothing linked to
 * apply it to answers nothing_to_apply and saves nothing.
 */
export async function applyFinish(
  client: Db,
  input: { projectId: string; jobId: string; kind: FinishKind; itemId: string; lockEpoch: number; appUserId: string },
): Promise<Applied> {
  if (input.kind === 'hardware') return { ok: false, code: 'invalid_input' };
  const fileId = await suggestedFile(client, input);
  if (fileId === null) return { ok: false, code: 'not_found' };
  const tags = await client
    .from('markup')
    .select('linked_object_id')
    .eq('project_id', input.projectId)
    .eq('kind', 'cabinet_tag')
    .eq('source_file_id', fileId)
    .not('linked_object_id', 'is', null);
  if (tags.error) throw tags.error;
  const linkedIds = tags.data.map((t) => t.linked_object_id).filter((id): id is string => id !== null);
  if (linkedIds.length === 0) return { ok: false, code: 'nothing_to_apply' };
  const objects = await readPlanObjects(client, input.projectId);
  const built = finishApplyFor({ objects, seqs: new Map(), linkedIds, kind: input.kind, itemId: input.itemId });
  if (built.cabinets === 0) return { ok: false, code: 'nothing_to_apply' };
  // save_objects checks Edit model and the lock before anything is written; the confirm after it checks them again
  // (with the suggestion, file and item), so a refused Confirm and apply saves nothing.
  if (built.changes.length > 0) {
    const seqRead = await client
      .from('model_object')
      .select('object_id, updated_seq')
      .eq('project_id', input.projectId)
      .in(
        'object_id',
        built.changes.map((c) => c.id),
      );
    if (seqRead.error) throw seqRead.error;
    const seqs = new Map(seqRead.data.map((r) => [r.object_id.toLowerCase(), r.updated_seq]));
    const changes = built.changes.map((c) => ({ ...c, baseSeq: seqs.get(c.id.toLowerCase()) ?? 0 }));
    const saved = await saveObjects(client, input.projectId, { lockEpoch: input.lockEpoch, changes }, input.appUserId);
    if (!saved.ok) {
      if (saved.code === 'permission_denied') return { ok: false, code: 'permission_denied' };
      if (saved.code === 'project_not_found') return { ok: false, code: 'not_found' };
      if (saved.code === 'stale_lock_epoch') return { ok: false, code: 'stale_lock_epoch' };
      if (saved.code === 'save_conflict') return { ok: false, code: 'save_conflict' };
      return { ok: false, code: 'invalid_input' };
    }
  }
  const r = await confirmFinish(client, { ...input, applied: true });
  return r.ok ? { ok: true, cabinets: built.cabinets, appliedAt: r.appliedAt } : r;
}
