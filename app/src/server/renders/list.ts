// EZD-1110 (S08 Controls "Renders list row | Canvas, Renders | ... Row shows thumbnail, name, tier, date, status pill
// (Needs review, Approved, Rejected, Client-ready, Model changed, Outdated, Hidden)"; S08 Layout "Renders list for this
// angle (status pills)"; S08 Data shown "Renders for this angle: version, style, tier, date, status"; S08 States "Render
// pending (queued / running): row shows progress and estimated time", "Render failed: row shows error and Retry";
// vault/build/assumptions/EZD-1110.md). The Renders list of one angle, read with the caller's session (RLS keeps it to
// the caller's company and project scope). No cost: the list carries no money field.
// EZD-1714 (Q-0372 "after an extra render a Redo button (free once)"): freeRedo is true on a finished extra render
// whose one free Redo is not taken yet (no render with it as redo_of made as the free redo).
// EZD-3143 (2.5D build spec "Flow of one render" steps 3 to 6): bundle is true on a bundle render (inputs renderKind
// 'bundle'), whose row reads Queued, Rendering, Done or Failed with the message for its error code.
// EZD-3145 (AC-EZD-3145-2): a bundle render's row carries its quality level (render.quality), shown in place of the
// tier.
// EZD-3146 (2.5D build spec "Image rules": "A render from an older version is marked Out of date"; AC-EZD-3146-1 to -3):
// outOfDate is true when an object of the project's model was saved after the render was requested, worked out in
// this read's own query (the computed field public.render_out_of_date, 20270101090000_render_out_of_date.sql); no job
// and no member's choice sets or clears it.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import { SIGNED_DOWNLOAD_SECONDS, StorageError } from '../storage/objects';
import { isRenderQuality, type RenderQuality } from '../../lib/renders/quality';
import { RENDERS_BUCKET } from './paths';
import type { RenderStatus, RenderTier } from './renders';

type Client = SupabaseClient<Database>;

/** Which angle's renders: a saved view, a site photo, or an unsaved model camera (neither); all with none. */
export type RenderListAngle =
  | { kind: 'view'; cameraViewId: string }
  | { kind: 'photo'; sitePhotoId: string }
  | { kind: 'camera' }
  | { kind: 'all' };

export type RenderListRow = {
  id: string;
  renderNo: number;
  name: string | null;
  style: string | null;
  tier: RenderTier;
  status: RenderStatus;
  modelChanged: boolean;
  /** EZD-3146: an object of the project's model was saved after the render was requested ("Out of date"). */
  outOfDate?: boolean;
  /** The failure's code (failed rows only). */
  errorText: string | null;
  createdAt: string;
  /** The job's progress, 0–100, while pending or running; null otherwise. */
  progress: number | null;
  /** A 900 s signed link to the 400 px thumbnail; null before the render finished. */
  thumbUrl: string | null;
  /** EZD-1714: a finished extra render with its free Redo still open (absent: no). */
  freeRedo?: boolean;
  /** EZD-3143: a bundle render (rendered by the worker in Blender; absent: no). */
  bundle?: boolean;
  /** EZD-3145: a bundle render's quality level (absent: not a bundle render). */
  quality?: RenderQuality;
};

export type RenderList = { renders: RenderListRow[]; nextRenderNo: number };

/** The newest renders shown in the list. */
export const RENDER_LIST_LIMIT = 50;

type Row = {
  id: string;
  render_no: number;
  name: string | null;
  style: string | null;
  tier: RenderTier;
  status: RenderStatus;
  model_changed: boolean;
  out_of_date: boolean;
  error_text: string | null;
  created_at: string;
  job_id: string | null;
  thumb_path: string | null;
  credit_kind: string | null;
  render_kind: string | null;
  quality: string | null;
};

export async function listRenders(
  client: Client,
  projectId: string,
  angle: RenderListAngle,
): Promise<RenderList> {
  let q = client
    .from('render')
    .select(
      'id, render_no, name, style, tier, status, model_changed, error_text, created_at, job_id, thumb_path, ' +
        'credit_kind, render_kind:inputs->>renderKind, quality, out_of_date:render_out_of_date',
    )
    .eq('project_id', projectId);
  if (angle.kind === 'view') q = q.eq('camera_view_id', angle.cameraViewId);
  else if (angle.kind === 'photo') q = q.eq('site_photo_id', angle.sitePhotoId);
  else if (angle.kind === 'camera') q = q.is('camera_view_id', null).is('site_photo_id', null);
  const [list, last] = await Promise.all([
    q.order('render_no', { ascending: false }).limit(RENDER_LIST_LIMIT),
    client
      .from('render')
      .select('render_no')
      .eq('project_id', projectId)
      .order('render_no', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ]);
  if (list.error) throw list.error;
  if (last.error) throw last.error;
  const rows = (list.data ?? []) as unknown as Row[];

  const running = rows.filter(
    (r) => (r.status === 'pending' || r.status === 'running') && r.job_id !== null,
  );
  const thumbs = rows.flatMap((r) => (r.thumb_path === null ? [] : [r.thumb_path]));
  const extras = rows
    .filter((r) => r.credit_kind === 'extra' && r.thumb_path !== null)
    .map((r) => r.id);
  const [jobs, signed, redone] = await Promise.all([
    running.length === 0
      ? Promise.resolve({ data: [] as { id: string; progress: number }[], error: null })
      : client
          .from('job')
          .select('id, progress')
          .in(
            'id',
            running.map((r) => r.job_id!),
          ),
    thumbs.length === 0
      ? Promise.resolve({ data: [] as { path: string | null; signedUrl: string }[], error: null })
      : client.storage.from(RENDERS_BUCKET).createSignedUrls(thumbs, SIGNED_DOWNLOAD_SECONDS),
    extras.length === 0
      ? Promise.resolve({ data: [] as { redo_of: string | null }[], error: null })
      : client
          .from('render')
          .select('redo_of')
          .eq('credit_kind', 'free_redo')
          .in('redo_of', extras),
  ]);
  if (jobs.error) throw jobs.error;
  if (redone.error) throw redone.error;
  const taken = new Set((redone.data ?? []).map((r) => r.redo_of));
  if (signed.error) throw new StorageError('storage_unavailable', { cause: signed.error });
  const progress = new Map((jobs.data ?? []).map((j) => [j.id, j.progress]));
  const urls = new Map<string, string>();
  for (const s of signed.data ?? []) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);

  return {
    renders: rows.map((r) => ({
      id: r.id,
      renderNo: r.render_no,
      name: r.name,
      style: r.style,
      tier: r.tier,
      status: r.status,
      modelChanged: r.model_changed,
      outOfDate: r.out_of_date === true,
      errorText: r.status === 'failed' ? r.error_text : null,
      createdAt: r.created_at,
      progress:
        r.status === 'pending' || r.status === 'running'
          ? r.job_id === null
            ? 0
            : (progress.get(r.job_id) ?? 0)
          : null,
      thumbUrl: r.thumb_path === null ? null : (urls.get(r.thumb_path) ?? null),
      ...(extras.includes(r.id) && !taken.has(r.id) ? { freeRedo: true } : {}),
      ...(r.render_kind === 'bundle' ? { bundle: true } : {}),
      ...(r.render_kind === 'bundle' && isRenderQuality(r.quality) ? { quality: r.quality } : {}),
    })),
    nextRenderNo: (last.data?.render_no ?? 0) + 1,
  };
}
