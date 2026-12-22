// EZD-307 (S02 Layout, Data shown; Entry points "Continue to review"): read one import for Import review. An import
// is the job Continue to review queued (EZD-302); its import_session rows hold the detected items. Every read goes
// through the caller's client, so RLS decides what is visible: another company's or an unlisted project's job,
// sessions and files are not found. Status: detecting while the job is queued or running (S02 States Loading),
// failed when the job or a session failed (S02 States Error, with the file name), else ready. The mesh is a
// short-lived signed link to the import's Polycam GLB (S02 Show 3D mesh "Only when a GLB was uploaded"); the
// storage policy on sources is the check (EZD-132).
// EZD-308 (S15d High-confidence cutoff "Import items below it go to To check"; Round 24): the view carries the
// company's cutoff, the effective Defaults value of high_confidence_cutoff, or 80 while it is Not set
// (vault/build/assumptions.md EZD-308). The key is company-wide, not a per-project copy.
// EZD-309 (Q-0215 "Detected items are saved until Finish or Cancel, even if the browser closes"; AC-EZD-309-2): the
// view also carries what the reviewer has saved, the decisions and fixes from import_review_item and the mode from
// import_session, so a reload restores them. saveImportReview writes one batch through save_import_review.
// EZD-314 (S02 States Loading "progress with item count so far", Error "Retry"; Validation "Bearing walls detected
// or marked: flagged"): while detecting, detectedCount is the items of the files already read (each file is one
// session, written as it is read); a wall item keeps its bearing flag; retryImport runs retry_import.
// EZD-3152 (decision "Spec Q3. Layout import"; AC-EZD-3152-1..3): a layout session (source kind layout, a plan image
// read by the sketch read) is not a list of detected items to accept: its items and saved corrections (deleted walls
// and openings, typed wall lengths, opening kinds) come back as `layout`, with a short-lived link to the plan image,
// and the page solves the layout from them (lib/imports/layout-review.ts). `items` stays empty for it.
// EZD-3155 (decision "Spec Q3. Layout import"; AC-EZD-3155-1, -2): a failed layout import says why (failedCode): the
// read answered unreadable (sketch_unreadable), the AI provider was busy or did not answer (ai_unavailable: rate
// limit, timeout, provider down; Retry reads it again), or no AI key is set (ai_key_not_set). Its failed file is the
// plan image.
import { z } from 'zod';
import { effectiveValue } from '../../lib/defaults/values';
import {
  DEFAULT_REVIEW_MODE,
  REVIEW_MODES,
  reviewCutoff,
  type Decision,
  type ReviewFile,
  type ReviewItem,
  type ReviewMode,
} from '../../lib/imports/review';
import { parseFix, type ItemFix, type ReviewChange } from '../../lib/imports/review-fix';
import { reviewTolerance } from '../../lib/imports/review-conflicts';
import {
  layoutSummaryScale,
  parseLayoutFix,
  parseLayoutItem,
  type LayoutChange,
  type LayoutCorrection,
  type LayoutItem,
  type LayoutReviewData,
} from '../../lib/imports/layout-review';
import type { Json } from '../db/database.types';
import { loadTenantDefaults } from '../defaults/defaults';
import { signedDownloadUrl, StorageError, type DbClient } from '../storage/objects';
import { readReviewSourceFiles } from '../storage/source-files';

// EZD-1702: a session the import job failed for more DXF entities than the company allows (handlers/import.ts).
function entityLimitOf(error: string | null, summary: unknown): { entities: number; limit: number } | null {
  if (error !== 'too_many_entities' || typeof summary !== 'object' || summary === null) return null;
  const s = summary as { entities?: unknown; limit?: unknown };
  return typeof s.entities === 'number' && typeof s.limit === 'number'
    ? { entities: s.entities, limit: s.limit }
    : null;
}

// EZD-313: finished or cancelled once Finish import or Cancel import has closed the review (import_session.status).
export type ImportReviewStatus = 'detecting' | 'ready' | 'failed' | 'finished' | 'cancelled';

export type ImportReviewView = {
  jobId: string;
  projectId: string;
  projectName: string;
  status: ImportReviewStatus;
  files: ReviewFile[];
  failedFile: string | null;
  items: ReviewItem[];
  meshUrl: string | null;
  /** The high-confidence cutoff (%) for this review: at or above it is high confidence. */
  cutoff: number;
  /** EZD-310: the typed-vs-scan tolerance (in), Defaults measurement_tolerance or 1/2" while Not set (Round 24 #30). */
  tolerance: number;
  /** Saved decisions by item id (EZD-309). */
  decisions: Record<string, Decision>;
  /** Saved fixes by item id (EZD-309). */
  fixes: Record<string, ItemFix>;
  /** The saved review mode (import_session.mode). */
  mode: ReviewMode;
  /** EZD-314 (S02 States Loading "progress with item count so far"): items found by the files already read. */
  detectedCount: number;
  /** EZD-1702: the failed file had more DXF entities than the company allows (its count and the limit). */
  entityLimit?: { entities: number; limit: number };
  /** EZD-3152: the layout read from a plan image, with its saved corrections (a layout import only). */
  layout?: LayoutReviewData;
  /** EZD-3155: why a layout import failed (a failed layout import only). */
  failedCode?: LayoutFailedCode;
};

export type LayoutFailedCode = 'sketch_unreadable' | 'ai_unavailable' | 'ai_key_not_set';

// EZD-3155: the job or session error codes a layout import shows its own state for (server/ai/errors.ts).
const AI_UNAVAILABLE = new Set(['ai_rate_limited', 'ai_provider_timeout', 'ai_provider_unavailable']);
function layoutFailedCode(error: string | null): LayoutFailedCode | null {
  if (error === 'sketch_unreadable' || error === 'ai_key_not_set') return error;
  return error !== null && AI_UNAVAILABLE.has(error) ? 'ai_unavailable' : null;
}

const pt = z.object({ x: z.number(), y: z.number() });
const confidence = z.number().min(0).max(100);
const side = z.enum(['north', 'east', 'south', 'west']);
const viewCheck = z.enum(['agrees', 'differs', 'missing']);
const itemSchema = z.discriminatedUnion('type', [
  z.object({
    id: z.string(),
    type: z.literal('wall'),
    number: z.number().int(),
    side: z.enum(['north', 'east', 'south', 'west']),
    confidence,
    geometry: z.object({ start: pt, end: pt }),
    thickness: z.number().nullable(),
    // EZD-314: a wall the import read as bearing keeps its flag (S02 Validation); absent is not bearing.
    bearing: z.boolean().optional(),
  }),
  z.object({
    id: z.string(),
    type: z.literal('opening'),
    kind: z.enum(['door', 'window']),
    number: z.number().int(),
    confidence,
    hostWallId: z.string().nullable(),
    width: z.number(),
    center: pt,
  }),
  z.object({
    id: z.string(),
    type: z.literal('room'),
    number: z.number().int(),
    confidence,
    boundary: z.array(pt),
    closed: z.boolean(),
    areaSqIn: z.number(),
    // EZD-1418: a field measure room keeps the name it was given on the phone.
    name: z.string().min(1).max(40).optional(),
  }),
  // EZD-312: a ceiling slope read for a room (lib/imports/review.ts ReviewCeilingSlope).
  z.object({
    id: z.string(),
    type: z.literal('ceiling_slope'),
    number: z.number().int(),
    confidence,
    roomId: z.string().nullable(),
    lowSide: side,
    highSide: side,
    run: z.number().nonnegative(),
    lowHeight: z.number().positive(),
    highHeight: z.number().positive(),
    pitchPer12: z.number().nonnegative(),
  }),
  // EZD-915: a cabinet read from a supplier PDF (lib/imports/review.ts ReviewCabinet).
  z.object({
    id: z.string(),
    type: z.literal('cabinet'),
    number: z.number().int(),
    confidence,
    code: z.string(),
    boxType: z.enum(['base', 'drawer_base', 'sink_base', 'wall']),
    width: z.number().positive(),
    depth: z.number().positive(),
    height: z.number().positive(),
    center: pt,
    outline: z.object({ min: pt, max: pt }).nullable(),
    run: z.number().int().positive(),
    check: z.object({
      plan: viewCheck,
      elevation: viewCheck,
      planSize: z.object({ long: z.number(), short: z.number() }).nullable(),
      elevationSize: z.object({ width: z.number(), height: z.number() }).nullable(),
    }),
  }),
  // EZD-916: a line read from a supplier order report (lib/imports/review.ts ReviewOrderLine).
  z.object({
    id: z.string(),
    type: z.literal('order_line'),
    number: z.number().int(),
    confidence,
    lineNo: z.number().int().positive(),
    code: z.string().min(1),
    width: z.number().positive().nullable(),
    face: z.string().nullable(),
    finish: z.string().nullable(),
  }),
]);

const payloadSchema = z.object({
  sourceFileIds: z.array(z.string()).default([]),
  meshFileIds: z.array(z.string()).optional(),
  // EZD-1418: an import of rooms sent from the phone names the send (supabase/migrations/…_field_measure_import.sql).
  fieldMeasureChangeId: z.string().optional(),
});

/** EZD-1418: the one "file" of a field measure import, the rooms sent from the phone (it has no source file). */
export const FIELD_MEASURE_FILE: ReviewFile = { name: 'Field measure', kind: 'field_measure' };

/**
 * EZD-916 (Q-0323 "EZD-132 keeps See company costs on supplier files and order reports"): whether the import read an
 * order report (a source file of kind order_report named in the job), through the caller's client. Its review items
 * are the cost file's own content, so the review read and save need See company costs then. False when the job is
 * not an import of this project or RLS hides it.
 */
export async function importReadsOrderReport(
  client: DbClient,
  projectId: string,
  jobId: string,
): Promise<boolean> {
  const job = await client
    .from('job')
    .select('payload')
    .eq('id', jobId)
    .eq('project_id', projectId)
    .eq('kind', 'import')
    .maybeSingle();
  if (job.error) throw job.error;
  const payload = payloadSchema.safeParse(job.data?.payload);
  if (!payload.success || payload.data.sourceFileIds.length === 0) return false;
  const files = await readReviewSourceFiles(client, projectId, payload.data.sourceFileIds);
  return [...files.values()].some((f) => f.kind === 'order_report');
}

/** Null when the job is not an import of this project or RLS hides it. */
export async function readImportReview(
  client: DbClient,
  projectId: string,
  jobId: string,
): Promise<ImportReviewView | null> {
  const job = await client
    .from('job')
    .select('id, project_id, kind, status, payload, error')
    .eq('id', jobId)
    .eq('project_id', projectId)
    .eq('kind', 'import')
    .maybeSingle();
  if (job.error) throw job.error;
  if (!job.data) return null;

  const project = await client.from('project').select('id, name').eq('id', projectId).maybeSingle();
  if (project.error) throw project.error;
  if (!project.data) return null;

  const payload = payloadSchema.safeParse(job.data.payload);
  const scanIds = payload.success ? payload.data.sourceFileIds : [];
  const meshIds = payload.success ? (payload.data.meshFileIds ?? []) : [];
  const ids = [...scanIds, ...meshIds];
  const files = await readReviewSourceFiles(client, projectId, ids);
  const ordered = ids
    .map((id) => files.get(id.toLowerCase()))
    .filter((f): f is NonNullable<typeof f> => f !== undefined);

  const stored = await loadTenantDefaults(client);
  const base = {
    jobId: job.data.id,
    projectId,
    projectName: project.data.name,
    cutoff: reviewCutoff(effectiveValue('high_confidence_cutoff', stored)),
    tolerance: reviewTolerance(effectiveValue('measurement_tolerance', stored)),
    files:
      payload.success && payload.data.fieldMeasureChangeId !== undefined
        ? [FIELD_MEASURE_FILE]
        : ordered.map((f) => ({ name: f.name, kind: f.kind })),
    decisions: {},
    fixes: {},
    mode: DEFAULT_REVIEW_MODE,
    detectedCount: 0,
  };
  const firstScan = ordered.find((f) => f.kind === 'polycam_dxf')?.name ?? null;
  // EZD-3155: a layout import (a plan image read for a layout) names its plan image when it fails.
  const planImage = ordered.find((f) => f.kind === 'plan_image')?.name ?? null;

  if (job.data.status === 'queued' || job.data.status === 'running') {
    // EZD-314: the job writes one session per file as it reads it, so the files read so far give the count.
    const done = await client
      .from('import_session')
      .select('items')
      .eq('job_id', jobId)
      .eq('project_id', projectId)
      .eq('status', 'ready');
    if (done.error) throw done.error;
    const detectedCount = done.data.reduce(
      (n, s) => n + (Array.isArray(s.items) ? s.items.length : 0),
      0,
    );
    return {
      ...base,
      status: 'detecting',
      failedFile: null,
      items: [],
      meshUrl: null,
      detectedCount,
    };
  }
  if (job.data.status === 'failed') {
    const code = planImage === null ? null : layoutFailedCode(job.data.error);
    return {
      ...base,
      status: 'failed',
      failedFile: firstScan ?? planImage,
      items: [],
      meshUrl: null,
      ...(code ? { failedCode: code } : {}),
    };
  }

  const sessions = await client
    .from('import_session')
    .select('id, source_file_id, source_kind, status, items, mode, created_at, error, summary')
    .eq('job_id', jobId)
    .eq('project_id', projectId)
    .order('created_at', { ascending: true });
  if (sessions.error) throw sessions.error;
  const closed = sessions.data.find((s) => s.status === 'finished' || s.status === 'cancelled');
  if (closed) {
    const status = closed.status === 'finished' ? 'finished' : 'cancelled';
    return { ...base, status, failedFile: null, items: [], meshUrl: null };
  }
  const failed = sessions.data.find((s) => s.status === 'failed');
  if (failed) {
    const name =
      (failed.source_file_id === null ? undefined : files.get(failed.source_file_id.toLowerCase()))?.name ??
      firstScan;
    const entityLimit = entityLimitOf(failed.error, failed.summary);
    const code = failed.source_kind === 'layout' ? layoutFailedCode(failed.error) : null;
    return {
      ...base,
      status: 'failed',
      failedFile: name,
      items: [],
      meshUrl: null,
      ...(entityLimit ? { entityLimit } : {}),
      ...(code ? { failedCode: code } : {}),
    };
  }
  if (sessions.data.some((s) => s.status === 'detecting')) {
    const detectedCount = sessions.data
      .filter((s) => s.status === 'ready')
      .reduce((n, s) => n + (Array.isArray(s.items) ? s.items.length : 0), 0);
    return {
      ...base,
      status: 'detecting',
      failedFile: null,
      items: [],
      meshUrl: null,
      detectedCount,
    };
  }

  const items: ReviewItem[] = [];
  const layoutList: LayoutItem[] = [];
  let layoutFile: string | null = null;
  let layoutIpp: number | null = null;
  for (const s of sessions.data) {
    const list = Array.isArray(s.items) ? s.items : [];
    if (s.source_kind === 'layout') {
      if (layoutFile === null) layoutIpp = layoutSummaryScale(s.summary);
      layoutFile ??= s.source_file_id;
      for (const raw of list) {
        const parsed = parseLayoutItem(raw);
        if (parsed) layoutList.push(parsed);
      }
      continue;
    }
    for (const raw of list) {
      const parsed = itemSchema.safeParse(raw);
      if (parsed.success) items.push(parsed.data);
    }
  }

  const saved = await client
    .from('import_review_item')
    .select('item_id, decision, fix')
    .eq('job_id', jobId)
    .eq('project_id', projectId);
  if (saved.error) throw saved.error;
  const byId = new Map(items.map((i) => [i.id, i] as const));
  const layoutById = new Map(layoutList.map((i) => [i.id, i] as const));
  const decisions: Record<string, Decision> = {};
  const fixes: Record<string, ItemFix> = {};
  const corrections: Record<string, LayoutCorrection> = {};
  for (const row of saved.data) {
    const layoutItem = layoutById.get(row.item_id);
    if (layoutItem) {
      const fix = row.fix === null ? null : parseLayoutFix(layoutItem, row.fix);
      const deleted = row.decision === 'rejected';
      if (deleted || fix) corrections[layoutItem.id] = { deleted, fix };
      continue;
    }
    const item = byId.get(row.item_id);
    if (!item) continue;
    if (row.decision === 'accepted' || row.decision === 'rejected')
      decisions[item.id] = row.decision;
    const fix = row.fix === null ? null : parseFix(item, row.fix);
    if (fix) fixes[item.id] = fix;
  }
  const storedMode = sessions.data[0]?.mode;
  const mode = REVIEW_MODES.find((m) => m === storedMode) ?? DEFAULT_REVIEW_MODE;

  let meshUrl: string | null = null;
  const mesh = ordered.find((f) => f.kind === 'polycam_glb' && f.uploaded);
  if (mesh) {
    try {
      meshUrl = await signedDownloadUrl(client, { bucket: 'sources', path: mesh.storagePath });
    } catch (e) {
      // A missing or refused object only hides Show 3D mesh; the review itself still opens.
      if (!(e instanceof StorageError)) throw e;
    }
  }
  let layout: LayoutReviewData | undefined;
  if (layoutFile !== null) {
    const image = files.get(layoutFile.toLowerCase());
    let imageUrl: string | null = null;
    if (image?.uploaded) {
      try {
        imageUrl = await signedDownloadUrl(client, { bucket: 'sources', path: image.storagePath });
      } catch (e) {
        // A missing or refused image only hides the picture; the walls are still drawn and listed.
        if (!(e instanceof StorageError)) throw e;
      }
    }
    // EZD-3154: a layout read as drawn to scale is solved with its scale and the company's tolerance.
    const scale = layoutIpp === null ? null : { inchesPerPixel: layoutIpp, toleranceIn: base.tolerance };
    layout = { items: layoutList, corrections, imageUrl, ...(scale ? { scale } : {}) };
  }
  return {
    ...base,
    status: 'ready',
    failedFile: null,
    items,
    meshUrl,
    decisions,
    fixes,
    mode,
    ...(layout ? { layout } : {}),
  };
}

export type SaveReviewResult = 'saved' | 'locked' | 'closed';

/** Thrown for the refusals of save_import_review the route answers with 403, 404 or 400. */
export class ReviewSaveError extends Error {
  constructor(readonly code: 'permission_denied' | 'not_found' | 'invalid_input') {
    super(code);
    this.name = 'ReviewSaveError';
  }
}

/**
 * One batch of review changes (EZD-309), through the caller's session client: save_import_review checks Edit
 * model, project scope, the import and its items, and the edit lock (supabase/migrations/…_import_review_item).
 */
export async function saveImportReview(
  client: DbClient,
  projectId: string,
  jobId: string,
  batch: {
    mode: ReviewMode | null;
    // EZD-3152: a layout import's corrections carry their own fixes.
    changes: readonly {
      item_id: string;
      decision: Decision | null;
      fix: ReviewChange['fix'] | LayoutChange['fix'];
    }[];
  },
): Promise<SaveReviewResult> {
  const { data, error } = await client.rpc('save_import_review', {
    p_project: projectId,
    p_job: jobId,
    // The generated argument type is `string`; a null mode is the SQL null the function expects.
    p_mode: batch.mode as string,
    p_changes: batch.changes as unknown as Json,
  });
  if (error) {
    if (error.code === '42501') throw new ReviewSaveError('permission_denied');
    if (error.code === 'P0002') throw new ReviewSaveError('not_found');
    if (error.code === '22023') throw new ReviewSaveError('invalid_input');
    throw error;
  }
  const status = (data as { status?: unknown } | null)?.status;
  if (status === 'saved' || status === 'locked' || status === 'closed') return status;
  throw new Error('save_import_review: unexpected answer');
}

export type RetryImportResult = 'queued' | 'busy' | 'not_failed' | 'locked' | 'closed';

/**
 * EZD-314 (S02 States Error "Retry"): puts a failed import back on the queue, through the caller's session client:
 * retry_import checks Edit model, project scope, the import and the edit lock (supabase/migrations/…_retry_import).
 * The caller starts the runner when the answer is queued.
 */
export async function retryImport(
  client: DbClient,
  projectId: string,
  jobId: string,
): Promise<RetryImportResult> {
  const { data, error } = await client.rpc('retry_import', { p_project: projectId, p_job: jobId });
  if (error) {
    if (error.code === '42501') throw new ReviewSaveError('permission_denied');
    if (error.code === 'P0002') throw new ReviewSaveError('not_found');
    throw error;
  }
  const status = (data as { status?: unknown } | null)?.status;
  if (
    status === 'queued' ||
    status === 'busy' ||
    status === 'not_failed' ||
    status === 'locked' ||
    status === 'closed'
  )
    return status;
  throw new Error('retry_import: unexpected answer');
}
