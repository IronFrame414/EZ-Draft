// EZD-1101 (phase-11 EZD-1101 "on completion a job writes the 400 px thumbnail and the 1600 px preview"; S08 States
// "Render finished: ... row status Needs review"; vault/build/assumptions/EZD-1101.md Settled "Storage", "Thumbnail
// and preview", "Project delete"): the completion of one render, with the secret-key client. The render job calls it;
// the local worker's /complete (EZD-1104a) runs the same completion.
// 1. The job row and the render, still running under that job, are checked before anything is written (a project
//    delete removes both: nothing is written then).
// 2. The full output, a 1600 px preview and a 400 px thumbnail in the renders bucket, written with upsert.
// 3. running -> needs_review with the three paths, the cost and where it ran (EZD-1104a render.ran_on).
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import { JobError } from '../jobs/errors';
import type { RenderImage } from './generate';
import { RENDERS_BUCKET, renderFiles } from './paths';

export type RenderDone = {
  renderId: string;
  outputPath: string;
  previewPath: string;
  thumbPath: string;
};

export type RenderRef = { tenantId: string; projectId: string; renderId: string; jobId: string };

// EZD-1104a: where the render ran (render.ran_on); a worker render is charged $0.00 by the database.
export type RanOn = 'cloud' | 'worker';

export async function completeRender(
  db: SupabaseClient<Database>,
  ref: RenderRef,
  image: RenderImage,
  opts: { ranOn?: RanOn } = {},
): Promise<RenderDone> {
  const { tenantId, projectId, renderId, jobId } = ref;
  if (!Number.isFinite(image.costUsd) || image.costUsd < 0) {
    throw new JobError('render_cost_invalid', { retry: false });
  }

  const [job, render] = await Promise.all([
    db.from('job').select('id').eq('tenant_id', tenantId).eq('id', jobId).maybeSingle(),
    db
      .from('render')
      .select('id')
      .eq('tenant_id', tenantId)
      .eq('project_id', projectId)
      .eq('id', renderId)
      .eq('job_id', jobId)
      .eq('status', 'running')
      .maybeSingle(),
  ]);
  if (job.error) throw job.error;
  if (render.error) throw render.error;
  if (job.data === null || render.data === null) {
    throw new JobError('render_not_found', { retry: false });
  }

  const { renderCopies } = await import('./copies');
  let copies;
  try {
    copies = await renderCopies(image.bytes);
  } catch {
    throw new JobError('render_image_unreadable', { retry: false });
  }
  const files = renderFiles({ tenantId, projectId, renderId }, image.contentType);
  const storage = db.storage.from(RENDERS_BUCKET);
  for (const [path, bytes, contentType] of [
    [files.full, image.bytes, image.contentType],
    [files.preview, copies.preview.bytes, 'image/jpeg'],
    [files.thumb, copies.thumb.bytes, 'image/jpeg'],
  ] as const) {
    const { error } = await storage.upload(path, bytes, { contentType, upsert: true });
    if (error) throw new JobError('storage_unavailable', { retry: false });
  }

  const finished = await db
    .from('render')
    .update({
      status: 'needs_review',
      output_path: files.full,
      preview_path: files.preview,
      thumb_path: files.thumb,
      cost_usd: image.costUsd,
      ran_on: opts.ranOn ?? 'cloud',
    })
    .eq('tenant_id', tenantId)
    .eq('id', renderId)
    .eq('job_id', jobId)
    .eq('status', 'running')
    .select('id');
  if (finished.error) throw finished.error;
  if ((finished.data ?? []).length !== 1)
    throw new JobError('render_not_pending', { retry: false });

  return { renderId, outputPath: files.full, previewPath: files.preview, thumbPath: files.thumb };
}
