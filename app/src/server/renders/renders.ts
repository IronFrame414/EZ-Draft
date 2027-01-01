// EZD-1101 (AC-EZD-1101-1; 03c render; S08 States, Permissions "Generate with Fast tier: Run fast renders" and the
// other tiers, Decision 10 "Running renders does not need the edit lock"; vault/build/assumptions/EZD-1101.md Settled
// rows; 20261206220000_render.sql): request and retry a render with the member's session client. The database
// checks the gate, project scope and the tier's switch, takes the checkpoint, numbers the render and queues its job in
// one transaction; this module starts the runner after it. Generate (EZD-1109) and Retry (EZD-1110) call it.
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '../db/database.types';
import { kickJobRunner } from '../jobs/kick';
import { outputMatchesQuality, type RenderQuality } from '../../lib/renders/quality';
import { parseSceneFile } from '../../lib/renders/scene-schema';
import { readObject } from '../storage/objects';
import { bundleFiles, RENDERS_BUCKET } from './paths';

type Client = SupabaseClient<Database>;

export const RENDER_TIERS = ['fast', 'standard', 'photoreal'] as const;
export type RenderTier = (typeof RENDER_TIERS)[number];

// 03c render status; stored with underscores (needs_review, client_ready).
export const RENDER_STATUSES = [
  'pending',
  'running',
  'failed',
  'needs_review',
  'approved',
  'rejected',
  'client_ready',
  'outdated',
  'hidden',
] as const;
export type RenderStatus = (typeof RENDER_STATUSES)[number];

export type RenderRequest = {
  projectId: string;
  tier: RenderTier;
  cameraViewId?: string | null;
  sitePhotoId?: string | null;
  style?: string | null;
  instructions?: string | null;
  inputs?: Record<string, unknown>;
  visibleObjectIds?: string[];
  designOptionId?: string | null;
  previousRenderId?: string | null;
  name?: string | null;
  // false: the row is made pending with no job, so its guide image and mask can be uploaded first; queueRender then
  // queues it (Settled "Storage"). Default true.
  queue?: boolean;
};

export type RequestRenderResult =
  | { ok: true; renderId: string; jobId: string | null; renderNo: number; modelVersionId: string }
  | {
      ok: false;
      code:
        | 'permission_denied'
        | 'invalid_input'
        | 'project_not_found'
        | 'camera_view_not_found'
        | 'render_not_found'
        | 'design_option_not_found';
    };

export type RetryRenderResult =
  | { ok: true; renderId: string; jobId: string }
  | {
      ok: false;
      code:
        | 'permission_denied'
        | 'render_not_found'
        | 'render_not_failed'
        // EZD-1714: the credit refusals (a trialing company; a render that would now be an extra).
        | 'render_trial'
        | 'render_extra_confirm';
    };

export type QueueRenderResult =
  | { ok: true; renderId: string; jobId: string }
  | { ok: false; code: 'permission_denied' | 'render_not_found' | 'render_already_queued' };

const NOT_FOUND = [
  'project_not_found',
  'camera_view_not_found',
  'render_not_found',
  'design_option_not_found',
] as const;

function asRecord(data: Json | null): Record<string, unknown> {
  if (data === null || typeof data !== 'object' || Array.isArray(data))
    throw new Error('render_rpc_no_answer');
  return data as Record<string, unknown>;
}

export async function requestRender(
  client: Client,
  req: RenderRequest,
): Promise<RequestRenderResult> {
  const { data, error } = await client.rpc('request_render', {
    p_project: req.projectId,
    p_tier: req.tier,
    p_camera_view: (req.cameraViewId ?? null) as string,
    p_site_photo: (req.sitePhotoId ?? null) as string,
    p_style: (req.style ?? null) as string,
    p_instructions: (req.instructions ?? null) as string,
    p_inputs: (req.inputs ?? {}) as Json,
    p_visible_object_ids: req.visibleObjectIds ?? [],
    p_design_option: (req.designOptionId ?? null) as string,
    p_previous_render: (req.previousRenderId ?? null) as string,
    p_name: (req.name ?? null) as string,
    p_queue: req.queue ?? true,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === '22023' || error.code === '22P02')
      return { ok: false, code: 'invalid_input' };
    if (error.code === 'P0002') {
      const code = NOT_FOUND.find((c) => c === error.message) ?? 'project_not_found';
      return { ok: false, code };
    }
    throw error;
  }
  const row = asRecord(data);
  const jobId = typeof row.job_id === 'string' ? row.job_id : null;
  if (jobId !== null) kickJobRunner();
  return {
    ok: true,
    renderId: String(row.render_id),
    jobId,
    renderNo: Number(row.render_no),
    modelVersionId: String(row.model_version_id),
  };
}

// EZD-1103 (Settled "Image count 1–4"): Generate with an image count of N makes N renders, each its own row (the next
// render_no), job and cost; EZD-1109 adds the count control. Each request takes its own checkpoint. The first refusal
// stops the rest and is answered with the renders already made.
export const MAX_RENDER_COUNT = 4;

export type RequestRendersResult =
  | { ok: true; renders: Extract<RequestRenderResult, { ok: true }>[] }
  | (Extract<RequestRenderResult, { ok: false }> & {
      renders: Extract<RequestRenderResult, { ok: true }>[];
    });

export async function requestRenders(
  client: Client,
  req: RenderRequest,
  count: number,
): Promise<RequestRendersResult> {
  if (!Number.isInteger(count) || count < 1 || count > MAX_RENDER_COUNT) {
    return { ok: false, code: 'invalid_input', renders: [] };
  }
  const renders: Extract<RequestRenderResult, { ok: true }>[] = [];
  for (let i = 0; i < count; i += 1) {
    const r = await requestRender(client, req);
    if (!r.ok) return { ...r, renders };
    renders.push(r);
  }
  return { ok: true, renders };
}

export async function retryRender(client: Client, renderId: string): Promise<RetryRenderResult> {
  const { data, error } = await client.rpc('retry_render', { p_render: renderId });
  if (error) {
    // EZD-1714 (AC-EZD-1714-2, -4): Retry queues the render again, so the database decides its credits again. A
    // trialing company cannot render; a render that would now be an extra is refused (Retry has no confirm).
    if (error.code === 'P0001' && error.message === 'render_trial')
      return { ok: false, code: 'render_trial' };
    if (error.code === 'P0001' && error.message === 'render_extra_confirm')
      return { ok: false, code: 'render_extra_confirm' };
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === '22023') return { ok: false, code: 'render_not_failed' };
    if (error.code === 'P0002' || error.code === '22P02')
      return { ok: false, code: 'render_not_found' };
    throw error;
  }
  const row = asRecord(data);
  kickJobRunner();
  return { ok: true, renderId: String(row.render_id), jobId: String(row.job_id) };
}

export async function queueRender(client: Client, renderId: string): Promise<QueueRenderResult> {
  const { data, error } = await client.rpc('queue_render', { p_render: renderId });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === '22023') return { ok: false, code: 'render_already_queued' };
    if (error.code === 'P0002' || error.code === '22P02')
      return { ok: false, code: 'render_not_found' };
    throw error;
  }
  const row = asRecord(data);
  kickJobRunner();
  return { ok: true, renderId: String(row.render_id), jobId: String(row.job_id) };
}

// EZD-1109 (20261208100000_render_generate_uploads.sql): point a pending, unqueued render the caller requested at its
// uploaded mask.png, before queueRender.
export type SetRenderMaskResult =
  | { ok: true; renderId: string; mask: string }
  | {
      ok: false;
      code:
        'permission_denied' | 'render_not_found' | 'render_already_queued' | 'render_mask_missing';
    };

export async function setRenderMask(
  client: Client,
  renderId: string,
): Promise<SetRenderMaskResult> {
  const { data, error } = await client.rpc('set_render_mask', { p_render: renderId });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === '22023') return { ok: false, code: 'render_already_queued' };
    if (error.code === 'P0002' && error.message === 'render_mask_missing')
      return { ok: false, code: 'render_mask_missing' };
    if (error.code === 'P0002' || error.code === '22P02')
      return { ok: false, code: 'render_not_found' };
    throw error;
  }
  const row = asRecord(data);
  return { ok: true, renderId: String(row.render_id), mask: String(row.mask) };
}

// EZD-3137 (20261225210000_render_bundle.sql): record on a pending, unqueued render the caller requested that it is a
// bundle render and where its uploaded model.glb and materials.json are, before queueRender. Refused while either file
// is missing, so a bundle render is never queued before both are uploaded.
// EZD-3138 (20261226120000_render_bundle_scene.sql): and its scene.json, the third file; all three are needed.
// EZD-3145 (20261231200000_render_quality.sql): and the render's quality level (lib/renders/quality.ts), written with
// the bundle; a render without one is refused render_quality_missing.
export type SetRenderBundleResult =
  | { ok: true; renderId: string; gltf: string; materials: string; scene: string; quality: RenderQuality }
  | {
      ok: false;
      code:
        | 'permission_denied'
        | 'render_not_found'
        | 'render_already_queued'
        | 'render_bundle_missing'
        | 'render_quality_missing'
        | 'invalid_input';
    };

export async function setRenderBundle(
  client: Client,
  renderId: string,
  quality: RenderQuality | null,
): Promise<SetRenderBundleResult> {
  const { data, error } = await client.rpc('set_render_bundle', {
    p_render: renderId,
    // A null is sent as it is so the database refuses it (render_quality_missing).
    p_quality: quality as string,
  });
  if (error) {
    if (error.code === '42501') return { ok: false, code: 'permission_denied' };
    if (error.code === '22023' && error.message === 'render_quality_missing')
      return { ok: false, code: 'render_quality_missing' };
    if (error.code === '22023' && error.message === 'invalid_input')
      return { ok: false, code: 'invalid_input' };
    if (error.code === '22023') return { ok: false, code: 'render_already_queued' };
    if (error.code === 'P0002' && error.message === 'render_bundle_missing')
      return { ok: false, code: 'render_bundle_missing' };
    if (error.code === 'P0002' || error.code === '22P02')
      return { ok: false, code: 'render_not_found' };
    throw error;
  }
  const row = asRecord(data);
  return {
    ok: true,
    renderId: String(row.render_id),
    gltf: String(row.gltf),
    materials: String(row.materials),
    scene: String(row.scene),
    quality: row.quality as RenderQuality,
  };
}

// EZD-3138 (ticket "The server checks scene.json against a schema before the job is queued"; AC-EZD-3138-3): whether
// a bundle render's uploaded scene.json is there and valid (lib/renders/scene-schema.ts), read under the caller's
// session (storage_renders_select: their own company's folder, a project in their scope).
// EZD-3145 (AC-EZD-3145-1): with `quality`, the file's output must also be that level's width and sample count
// (lib/renders/quality.ts outputMatchesQuality).
export async function renderSceneValid(
  client: Client,
  r: { tenantId: string; projectId: string; renderId: string },
  quality?: RenderQuality,
): Promise<boolean> {
  const bytes = await readObject(client, {
    bucket: RENDERS_BUCKET,
    path: bundleFiles(r).scene,
  });
  const scene = parseSceneFile(bytes);
  if (scene === null) return false;
  return quality === undefined || outputMatchesQuality(scene.output, quality);
}
