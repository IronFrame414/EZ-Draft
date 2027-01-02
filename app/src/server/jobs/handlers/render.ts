// EZD-1101 (AC-EZD-1101-1 "A queued render moves through statuses and stores its inputs"; phase-11 EZD-1101 "on
// completion a job writes the 400 px thumbnail and the 1600 px preview", "failed renders not charged"; S08 States;
// vault/build/assumptions/EZD-1101.md Settled "Status flow", "Storage", "Thumbnail and preview", "Project delete").
// The render job, payload { renderId }, queued by public.request_render or public.retry_render.
//
// With the secret key, so every query is filtered by the job's tenant and project. The run:
// 1. The render row, which must still point at this job (a retried row has a newer job). A row that already
//    finished under this job answers its files again (safe to run twice: no second provider call).
// 2. pending -> running.
// 3. The image from the provider (server/renders/generate.ts; EZD-1103: the tier's model through server/ai).
// 4. server/renders/complete.ts: if the job row and the running render still exist (a project delete removes both),
//    the full output, a 1600 px preview and a 400 px thumbnail (JPEG, long edge, never enlarged) in the renders bucket
//    at <tenant>/<project>/<render>/full.<ext>, 1600.jpg and 400.jpg, written with upsert; then running ->
//    needs_review with the paths and the cost.
// EZD-3137 (2.5D build spec "Flow of one render": the render worker builds a bundle render in Blender; audit decision
// 3: the AI path stays off for it): a bundle render (inputs.renderKind 'bundle') is never sent to an AI provider. The
// cloud has no Blender runner, so a bundle render this job reaches fails with render_bundle_no_runner before it starts,
// uncharged (EZD-3139 hands it to the worker, EZD-3144 keeps it waiting for one).
// EZD-3144 (20261231120000_render_bundle_wait.sql): job_claim no longer hands this job a bundle render's job at all,
// so that refusal is only a backstop.
// One try (maxAttempts 1): a provider call costs money, so it is never repeated by the runner. Any failure fails the
// job, and the job_render_failed trigger fails the render, uncharged; Retry queues a new job.
// EZD-3143: a bundle render's job has two tries (max_attempts 2, set in private.render_enqueue), counted by the
// worker's claims and failures (render_worker_fail, 20261226150000_render_worker_retry.sql); an AI render keeps one.
// EZD-3149 (AC-EZD-3149-1, -3; server/renders/ai-switch.ts): with AI client renders off, a non-bundle render fails
// ai_renders_off before it is started: no provider, stub adapter or key is touched and nothing is charged.
import { z } from 'zod';
import { AI_RENDERS_OFF, aiRendersOn } from '../../renders/ai-switch';
import { generateRenderImage } from '../../renders/generate';
import { completeRender, type RenderDone } from '../../renders/complete';
import { createJobsDbClient } from '../db';
import { storeExtraRenders } from './render-provider';
import { JobError } from '../errors';
import type { JobHandler } from '../registry';

export type RenderPayload = { renderId: string };

export type RenderJobResult = RenderDone;

const COLUMNS =
  'id, status, job_id, tier, model_version_id, camera_view_id, site_photo_id, style, instructions, mask, inputs, ' +
  'output_path, preview_path, thumb_path';

type RenderRow = {
  id: string;
  status: string;
  job_id: string | null;
  tier: 'fast' | 'standard' | 'photoreal';
  model_version_id: string;
  camera_view_id: string | null;
  site_photo_id: string | null;
  style: string | null;
  instructions: string | null;
  mask: string | null;
  inputs: Record<string, unknown>;
  output_path: string | null;
  preview_path: string | null;
  thumb_path: string | null;
};

/** EZD-3137: whether a render's inputs mark it a bundle render (public.set_render_bundle). */
export function isBundleRender(inputs: unknown): boolean {
  return (
    typeof inputs === 'object' &&
    inputs !== null &&
    (inputs as { renderKind?: unknown }).renderKind === 'bundle'
  );
}

export const renderHandler: JobHandler<RenderPayload, never, RenderJobResult> = {
  kind: 'render',
  payload: z.strictObject({ renderId: z.uuid() }),
  result: z.object({
    renderId: z.uuid(),
    outputPath: z.string(),
    previewPath: z.string(),
    thumbPath: z.string(),
  }),
  maxAttempts: 1,
  async run(ctx) {
    const projectId = ctx.job.project_id;
    if (!projectId) throw new JobError('invalid_payload', { retry: false });
    const tenantId = ctx.job.tenant_id;
    const renderId = ctx.payload.renderId;
    const db = createJobsDbClient();

    const read = await db
      .from('render')
      .select(COLUMNS)
      .eq('tenant_id', tenantId)
      .eq('project_id', projectId)
      .eq('id', renderId)
      .maybeSingle();
    if (read.error) throw read.error;
    const row = read.data as unknown as RenderRow | null;
    if (row === null) throw new JobError('render_not_found', { retry: false });
    if (row.job_id !== ctx.job.id) throw new JobError('render_job_replaced', { retry: false });
    if (row.status === 'needs_review' && row.output_path && row.preview_path && row.thumb_path) {
      return {
        done: {
          renderId,
          outputPath: row.output_path,
          previewPath: row.preview_path,
          thumbPath: row.thumb_path,
        },
      };
    }
    if (row.status !== 'pending' && row.status !== 'running') {
      throw new JobError('render_not_pending', { retry: false });
    }
    if (isBundleRender(row.inputs)) throw new JobError('render_bundle_no_runner', { retry: false });
    if (!aiRendersOn()) throw new JobError(AI_RENDERS_OFF, { retry: false });

    if (row.status === 'pending') {
      const started = await db
        .from('render')
        .update({ status: 'running' })
        .eq('tenant_id', tenantId)
        .eq('id', renderId)
        .eq('job_id', ctx.job.id)
        .eq('status', 'pending');
      if (started.error) throw started.error;
    }
    await ctx.progress(10);

    const image = await generateRenderImage({
      tenantId,
      projectId,
      renderId,
      jobId: ctx.job.id,
      tier: row.tier,
      modelVersionId: row.model_version_id,
      cameraViewId: row.camera_view_id,
      sitePhotoId: row.site_photo_id,
      style: row.style,
      instructions: row.instructions,
      mask: row.mask,
      inputs: row.inputs,
      signal: ctx.signal,
      job: ctx.job,
      db,
      timeLeft: () => ctx.timeLeft(),
      sleep: (ms) => ctx.sleep(ms),
    });
    await ctx.progress(70);

    const ref = { tenantId, projectId, renderId, jobId: ctx.job.id };
    const done = await completeRender(db, ref, image);
    // EZD-1103: extra images in the answer become their own Needs review rows at the tier price.
    await storeExtraRenders(db, ref, image.extraImages ?? []);
    return { done };
  },
};
