// EZD-1115 (07 model.saved "A background job compares the changed object ids with each approved or client-ready
// render's visible_object_ids and sets Model changed on renders that show a changed object or finish";
// vault/build/assumptions/EZD-1115.md Settled "How the check runs with no work in the save call"): the render_check
// job. The once-a-minute sweep queues one per project (public.sweep_render_checks), payload { projectId }; the run is
// public.run_render_check, one transaction that flags the renders, opens their review items, writes
// render.model_changed and moves each checked render's watermark. A second run finds nothing new; the result names the
// project only, the same on every run.
import { z } from 'zod';
import { createJobsDbClient } from '../db';
import { JobError } from '../errors';
import type { JobHandler } from '../registry';
import { runRenderCheckWith, type RenderCheckResult } from '../../renders/model-change';

export type RenderCheckPayload = { projectId: string };

export const renderCheckHandler: JobHandler<RenderCheckPayload, never, RenderCheckResult> = {
  kind: 'render_check',
  payload: z.strictObject({ projectId: z.uuid() }),
  result: z.object({ projectId: z.uuid() }),
  maxAttempts: 3,
  async run(ctx) {
    const projectId = ctx.job.project_id;
    if (!projectId || projectId !== ctx.payload.projectId)
      throw new JobError('invalid_payload', { retry: false });
    const done = await runRenderCheckWith(createJobsDbClient(), ctx.job.tenant_id, projectId);
    return { done };
  },
};
