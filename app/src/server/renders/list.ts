// EZD-1110 (S08 Controls "Renders list row | Canvas, Renders | ... Row shows thumbnail, name, tier, date, status pill
// (Needs review, Approved, Rejected, Client-ready, Model changed, Outdated, Hidden)"; S08 Layout "Renders list for this
// angle (status pills)"; S08 Data shown "Renders for this angle: version, style, tier, date, status"; S08 States "Render
// pending (queued / running): row shows progress and estimated time", "Render failed: row shows error and Retry";
// vault/build/assumptions/EZD-1110.md). The Renders list of one angle, read with the caller's session (RLS keeps it to
// the caller's company and project scope). No cost: the list carries no money field.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import { SIGNED_DOWNLOAD_SECONDS, StorageError } from '../storage/objects';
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
  /** The failure's code (failed rows only). */
  errorText: string | null;
  createdAt: string;
  /** The job's progress, 0–100, while pending or running; null otherwise. */
  progress: number | null;
  /** A 900 s signed link to the 400 px thumbnail; null before the render finished. */
  thumbUrl: string | null;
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
  error_text: string | null;
  created_at: string;
  job_id: string | null;
  thumb_path: string | null;
};

export async function listRenders(
  client: Client,
  projectId: string,
  angle: RenderListAngle,
): Promise<RenderList> {
  let q = client
    .from('render')
    .select(
      'id, render_no, name, style, tier, status, model_changed, error_text, created_at, job_id, thumb_path',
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
  const [jobs, signed] = await Promise.all([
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
  ]);
  if (jobs.error) throw jobs.error;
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
      errorText: r.status === 'failed' ? r.error_text : null,
      createdAt: r.created_at,
      progress:
        r.status === 'pending' || r.status === 'running'
          ? r.job_id === null
            ? 0
            : (progress.get(r.job_id) ?? 0)
          : null,
      thumbUrl: r.thumb_path === null ? null : (urls.get(r.thumb_path) ?? null),
    })),
    nextRenderNo: (last.data?.render_no ?? 0) + 1,
  };
}
