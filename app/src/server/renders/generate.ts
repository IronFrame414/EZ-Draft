// EZD-1101: the one place the render job gets its image. EZD-1103 (Provider adapters) fills it in: the tier's
// configured model through server/ai editImage (jobs/handlers/render-provider.ts, under server/jobs because only jobs
// import server/ai). Tests replace this module with a stub (CLAUDE.md rule 5) or run it on the AI stub recordings.
// EZD-3149 (ai-switch.ts): with AI client renders off it fails ai_renders_off and the provider module is not loaded.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '../db/database.types';
import type { JobContext } from '../jobs/registry';
import { JobError } from '../jobs/errors';
import { AI_RENDERS_OFF, aiRendersOn } from './ai-switch';
import type { RenderImageType } from './paths';

export type RenderImageRequest = {
  tenantId: string;
  projectId: string;
  renderId: string;
  jobId: string;
  tier: 'fast' | 'standard' | 'photoreal';
  modelVersionId: string;
  cameraViewId: string | null;
  sitePhotoId: string | null;
  style: string | null;
  instructions: string | null;
  mask: string | null;
  inputs: Record<string, unknown>;
  signal: AbortSignal;
  // EZD-1103: the rest of the job context the AI client takes (its time budget and sleep).
  job: JobContext<unknown, unknown>['job'];
  // The job's secret-key client (made in jobs/handlers/render.ts), for the tier row, the guide image and the mask.
  db: SupabaseClient<Database>;
  timeLeft(): number;
  sleep(ms: number): Promise<void>;
};

export type RenderImage = {
  bytes: Uint8Array;
  contentType: RenderImageType;
  costUsd: number;
  // EZD-1103 (Settled "Image count 1–4"): further images in the same answer; each becomes its own render row at the
  // tier price.
  extraImages?: { bytes: Uint8Array; contentType: RenderImageType; costUsd: number }[];
};

export const generateRenderImage = async (req: RenderImageRequest): Promise<RenderImage> => {
  if (!aiRendersOn()) throw new JobError(AI_RENDERS_OFF, { retry: false });
  const { generateWithProvider } = await import('../jobs/handlers/render-provider');
  return generateWithProvider(req);
};
