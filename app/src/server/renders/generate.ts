// EZD-1101: the one place the render job gets its image. EZD-1103 (Provider adapters) fills it in with the tier's
// configured model through server/ai editImage (stub provider in tests); until then a render job fails with
// render_provider_missing, uncharged. Tests replace this module with a stub (CLAUDE.md rule 5).
import { JobError } from '../jobs/errors';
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
};

export type RenderImage = { bytes: Uint8Array; contentType: RenderImageType; costUsd: number };

export const generateRenderImage: (req: RenderImageRequest) => Promise<RenderImage> = async () => {
  throw new JobError('render_provider_missing', { retry: false });
};
