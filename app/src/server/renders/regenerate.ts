// EZD-1113 (S08b Controls "Fix marked area | Runs a targeted regenerate on the masked area with optional instruction.
// Creates a new version. Shows estimated $ cost. | Enabled only when a mask exists.", "Regenerate | Reruns with the same
// settings, or opens settings to tweak. New version. | Render permission."; S08b Validation "Fix marked area requires a
// mask"; S08b Events "render.requested (new) on Fix marked area or Regenerate"; S08 Controls "Rerun with tweak | Copies
// settings into a new setup with an edited instruction"; AC-EZD-1113-2 "Fix, Regenerate and Rerun each create a new
// render with previous_render_id set"; vault/build/assumptions/EZD-1113.md Settled "Fix, Regenerate, Rerun"). A new
// render from a finished one, under the member's session (render RLS keeps the source to the caller's company and
// project scope; public.request_render checks the source tier's Run <tier> renders switch, numbers the new render and,
// from previous_render_id, gives it the source's code):
// - Fix: the source's output as the guide image, the painted mask (uploaded by the browser to the signed upload this
//   answers, at the guide's pixel size), the optional typed instruction, the source's tier, style, angle and inputs.
// - Regenerate: the source's settings as they are: its guide image and mask copied, its instruction kept; queued here.
// - Rerun with tweak: the source's settings for a new Render setup (renderSettings); the setup's Generate then sends
//   previousRenderId (renders/route.ts).
// The guide image and mask are written through server-signed uploads (20261208100000_render_generate_uploads.sql), as
// Generate's are; no new write path.
// EZD-3137 (20261225210000_render_bundle.sql): a copy never takes the source's bundle keys (renderKind, bundle: paths in
// the source's own folder). Regenerate of a bundle render copies its model.glb and materials.json into the new render's
// bundle/ and records them (set_render_bundle) before it is queued, so it is a bundle render again; Fix marked area
// and Rerun with tweak start from the inputs without them (a Rerun's press builds a new bundle).
// EZD-3145 (20261231200000_render_quality.sql): Regenerate's bundle copy is recorded at the source's quality.
// EZD-3138: the copy takes the source's scene.json too (lights, camera, output size), checked against its schema
// (lib/renders/scene-schema.ts) before the copy is made; a source without a valid one cannot be regenerated.
// EZD-3149 (AC-EZD-3149-1; ai-switch.ts): with AI client renders off, Fix marked area (an AI edit of the image) and a
// Regenerate of a non-bundle render are refused ai_renders_off before any row is made, and Rerun with tweak answers no
// settings for a non-bundle render. A bundle render's Regenerate is not an AI render and is not gated.
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import type { Database, Json } from '../db/database.types';
import type { SignedUpload } from '../../lib/storage/upload';
import { createSignedUpload, readObject } from '../storage/objects';
import { isRenderQuality } from '../../lib/renders/quality';
import { aiRendersOn } from './ai-switch';
import { sceneFileValid } from '../../lib/renders/scene-schema';
import { bundleFiles, renderFiles, RENDERS_BUCKET } from './paths';
import {
  queueRender,
  requestRender,
  setRenderBundle,
  setRenderMask,
  type RenderStatus,
  type RenderTier,
} from './renders';

type Client = SupabaseClient<Database>;

export type RegenerateMode = 'fix' | 'regenerate';

/** The typed fix instruction's cap (the Render setup's INSTRUCTION_MAX). */
export const FIX_INSTRUCTION_MAX = 2000;

type SourceRow = {
  id: string;
  tenant_id: string;
  project_id: string;
  tier: RenderTier;
  status: RenderStatus;
  camera_view_id: string | null;
  site_photo_id: string | null;
  style: string | null;
  instructions: string | null;
  inputs: Json;
  visible_object_ids: string[];
  design_option_id: string | null;
  name: string | null;
  output_path: string | null;
  mask: string | null;
  /** EZD-3145: a bundle render's quality level; null on an AI render. */
  quality: string | null;
};

const SOURCE_COLUMNS =
  'id, tenant_id, project_id, tier, status, camera_view_id, site_photo_id, style, instructions, inputs, ' +
  'visible_object_ids, design_option_id, name, output_path, mask, quality';

/** A render with an image to start from: finished (not pending, running or failed) and with its output stored. */
export function canStartFrom(r: { status: RenderStatus; output_path: string | null }): boolean {
  return (
    r.output_path !== null && r.status !== 'pending' && r.status !== 'running' && r.status !== 'failed'
  );
}

async function readSource(
  client: Client,
  projectId: string,
  renderId: string,
): Promise<SourceRow | null> {
  const { data, error } = await client
    .from('render')
    .select(SOURCE_COLUMNS)
    .eq('project_id', projectId)
    .eq('id', renderId)
    .maybeSingle();
  if (error) {
    if (error.code === '22P02') return null;
    throw error;
  }
  return data as unknown as SourceRow | null;
}

type Refusal =
  | 'permission_denied'
  | 'render_not_found'
  | 'render_not_finished'
  | 'invalid_input'
  | 'render_already_queued'
  | 'render_mask_missing'
  // EZD-1714: the caller's beforeQueue refused the new render (a credit refusal); it is not queued.
  | 'render_not_queued'
  // EZD-3149: AI client renders are off.
  | 'ai_renders_off';

export type StartFixResult =
  | {
      ok: true;
      renderId: string;
      renderNo: number;
      maskUpload: SignedUpload;
      /** The guide image's pixel size: the mask is drawn at it. */
      frame: { width: number; height: number };
    }
  | { ok: false; code: Refusal };

export type RegenerateResult =
  | {
      ok: true;
      renderId: string;
      renderNo: number;
      jobId: string;
      tier: RenderTier;
      tenantId: string;
      /** EZD-1118: the new render's design option (the source's), which render.requested names. */
      designOptionId: string | null;
    }
  | { ok: false; code: Refusal };

// Bytes the server holds written to the new render's folder through a signed upload (the only write path the renders
// bucket has for a member; 20261208100000_render_generate_uploads.sql).
async function writeInput(
  client: Client,
  path: string,
  bytes: Uint8Array,
  contentType = 'image/png',
): Promise<void> {
  const signed = await createSignedUpload(client, { bucket: RENDERS_BUCKET, path });
  const { error } = await client.storage
    .from(RENDERS_BUCKET)
    .uploadToSignedUrl(path, signed.token, bytes, { contentType, upsert: false });
  if (error) throw error;
}

// EZD-3137: the source's inputs less its bundle keys.
function ownInputs(src: SourceRow): Record<string, unknown> {
  const all =
    src.inputs !== null && typeof src.inputs === 'object' && !Array.isArray(src.inputs)
      ? (src.inputs as Record<string, unknown>)
      : {};
  return Object.fromEntries(Object.entries(all).filter(([k]) => k !== 'renderKind' && k !== 'bundle'));
}

const isBundle = (src: SourceRow): boolean =>
  src.inputs !== null &&
  typeof src.inputs === 'object' &&
  !Array.isArray(src.inputs) &&
  (src.inputs as Record<string, unknown>).renderKind === 'bundle';

async function newRender(
  client: Client,
  src: SourceRow,
  instructions: string | null,
): Promise<{ ok: true; renderId: string; renderNo: number } | { ok: false; code: Refusal }> {
  const inputs = ownInputs(src);
  const made = await requestRender(client, {
    projectId: src.project_id,
    tier: src.tier,
    cameraViewId: src.camera_view_id,
    sitePhotoId: src.site_photo_id,
    style: src.style,
    instructions,
    inputs,
    visibleObjectIds: src.visible_object_ids ?? [],
    designOptionId: src.design_option_id,
    previousRenderId: src.id,
    name: src.name,
    queue: false,
  });
  if (!made.ok) {
    if (made.code === 'permission_denied' || made.code === 'invalid_input')
      return { ok: false, code: made.code };
    return { ok: false, code: 'render_not_found' };
  }
  return { ok: true, renderId: made.renderId, renderNo: made.renderNo };
}

/**
 * Fix marked area, step 1: the new render, pending with no job, with the source's output as its guide image and a
 * signed upload for its mask. Step 2 is queueFix.
 */
export async function startFix(
  client: Client,
  o: { projectId: string; sourceId: string; instructions: string | null },
): Promise<StartFixResult> {
  if (!aiRendersOn()) return { ok: false, code: 'ai_renders_off' };
  const src = await readSource(client, o.projectId, o.sourceId);
  if (src === null) return { ok: false, code: 'render_not_found' };
  if (!canStartFrom(src) || src.output_path === null) return { ok: false, code: 'render_not_finished' };
  const output = await readObject(client, { bucket: RENDERS_BUCKET, path: src.output_path });
  if (output === null) return { ok: false, code: 'render_not_finished' };
  // Converted before the new row is made, so an unreadable image leaves no pending row behind.
  const { data: png, info } = await sharp(output).rotate().png().toBuffer({ resolveWithObject: true });
  const typed = o.instructions?.trim() ?? '';
  const made = await newRender(client, src, typed === '' ? null : typed);
  if (!made.ok) return made;
  const files = renderFiles(
    { tenantId: src.tenant_id, projectId: src.project_id, renderId: made.renderId },
    'image/png',
  );
  await writeInput(client, files.guide, new Uint8Array(png));
  const maskUpload = await createSignedUpload(client, { bucket: RENDERS_BUCKET, path: files.mask });
  return {
    ok: true,
    renderId: made.renderId,
    renderNo: made.renderNo,
    maskUpload,
    frame: { width: info.width, height: info.height },
  };
}

/**
 * Fix marked area, step 2: the new render (one made by startFix from this source) gets its uploaded mask and is
 * queued. A fix with no mask uploaded is refused (S08b Validation "Fix marked area requires a mask").
 */
export async function queueFix(
  client: Client,
  o: { projectId: string; sourceId: string; renderId: string },
): Promise<RegenerateResult> {
  if (!aiRendersOn()) return { ok: false, code: 'ai_renders_off' };
  const { data, error } = await client
    .from('render')
    .select('id, tenant_id, tier, previous_render_id, design_option_id')
    .eq('project_id', o.projectId)
    .eq('id', o.renderId)
    .maybeSingle();
  if (error) throw error;
  if (data === null || data.previous_render_id !== o.sourceId)
    return { ok: false, code: 'render_not_found' };
  const m = await setRenderMask(client, o.renderId);
  if (!m.ok) return { ok: false, code: m.code };
  const q = await queueRender(client, o.renderId);
  if (!q.ok) return { ok: false, code: q.code };
  const no = await client.from('render').select('render_no').eq('id', o.renderId).maybeSingle();
  if (no.error) throw no.error;
  return {
    ok: true,
    renderId: q.renderId,
    jobId: q.jobId,
    renderNo: no.data?.render_no ?? 0,
    tier: data.tier as RenderTier,
    tenantId: data.tenant_id,
    designOptionId: data.design_option_id ?? null,
  };
}

/**
 * Regenerate: a new render with the source's settings, guide image and mask, queued. EZD-1714: Redo is the same copy;
 * its `beforeQueue` decides the new render's credits and answers false to leave it unqueued.
 */
export async function regenerate(
  client: Client,
  o: { projectId: string; sourceId: string; beforeQueue?: (renderId: string) => Promise<boolean> },
): Promise<RegenerateResult> {
  const src = await readSource(client, o.projectId, o.sourceId);
  if (src === null) return { ok: false, code: 'render_not_found' };
  if (!isBundle(src) && !aiRendersOn()) return { ok: false, code: 'ai_renders_off' };
  if (!canStartFrom(src)) return { ok: false, code: 'render_not_finished' };
  const srcFiles = renderFiles(
    { tenantId: src.tenant_id, projectId: src.project_id, renderId: src.id },
    'image/png',
  );
  // Read before the new row is made, so a storage failure leaves no pending row behind.
  const srcBundle = bundleFiles({ tenantId: src.tenant_id, projectId: src.project_id, renderId: src.id });
  const bundle = isBundle(src);
  const [guide, mask, gltf, materials, scene] = await Promise.all([
    readObject(client, { bucket: RENDERS_BUCKET, path: srcFiles.guide }),
    src.mask === null ? Promise.resolve(null) : readObject(client, { bucket: RENDERS_BUCKET, path: src.mask }),
    bundle ? readObject(client, { bucket: RENDERS_BUCKET, path: srcBundle.gltf }) : Promise.resolve(null),
    bundle ? readObject(client, { bucket: RENDERS_BUCKET, path: srcBundle.materials }) : Promise.resolve(null),
    bundle ? readObject(client, { bucket: RENDERS_BUCKET, path: srcBundle.scene }) : Promise.resolve(null),
  ]);
  if (bundle && (gltf === null || materials === null || !sceneFileValid(scene)))
    return { ok: false, code: 'render_not_finished' };
  const made = await newRender(client, src, src.instructions);
  if (!made.ok) return made;
  const files = renderFiles(
    { tenantId: src.tenant_id, projectId: src.project_id, renderId: made.renderId },
    'image/png',
  );
  // A site-photo render with no guide of its own is guided by the photo again (render-provider.ts guideImage).
  if (guide !== null) await writeInput(client, files.guide, guide);
  if (mask !== null) {
    await writeInput(client, files.mask, mask);
    const m = await setRenderMask(client, made.renderId);
    if (!m.ok) return { ok: false, code: m.code };
  }
  if (gltf !== null && materials !== null && scene !== null) {
    const to = bundleFiles({ tenantId: src.tenant_id, projectId: src.project_id, renderId: made.renderId });
    await writeInput(client, to.gltf, gltf, 'model/gltf-binary');
    await writeInput(client, to.materials, materials, 'application/json');
    await writeInput(client, to.scene, scene, 'application/json');
    // EZD-3145: at the source's quality level (its scene.json is copied as it is, so it is that level's size).
    const b = await setRenderBundle(client, made.renderId, isRenderQuality(src.quality) ? src.quality : null);
    if (!b.ok)
      return {
        ok: false,
        code:
          b.code === 'render_bundle_missing' || b.code === 'render_quality_missing'
            ? 'render_not_finished'
            : b.code,
      };
  }
  if (o.beforeQueue !== undefined && !(await o.beforeQueue(made.renderId))) {
    return { ok: false, code: 'render_not_queued' };
  }
  const q = await queueRender(client, made.renderId);
  if (!q.ok) return { ok: false, code: q.code };
  return {
    ok: true,
    renderId: q.renderId,
    jobId: q.jobId,
    renderNo: made.renderNo,
    tier: src.tier,
    tenantId: src.tenant_id,
    designOptionId: src.design_option_id,
  };
}

/** The settings Rerun with tweak copies into a new Render setup (S08 Controls "Rerun with tweak"). */
export type RerunSettings = {
  renderId: string;
  tier: RenderTier;
  cameraViewId: string | null;
  sitePhotoId: string | null;
  style: string | null;
  instructions: string | null;
  inputs: Record<string, unknown>;
  /** A 900 s link to the source's guide image (an unsaved camera's still), or null without one. */
  guideUrl: string | null;
};

export async function renderSettings(
  client: Client,
  o: { projectId: string; sourceId: string },
): Promise<RerunSettings | null> {
  const src = await readSource(client, o.projectId, o.sourceId);
  if (src === null) return null;
  if (!isBundle(src) && !aiRendersOn()) return null;
  const files = renderFiles(
    { tenantId: src.tenant_id, projectId: src.project_id, renderId: src.id },
    'image/png',
  );
  const signed = await client.storage.from(RENDERS_BUCKET).createSignedUrls([files.guide], 900);
  const guideUrl = signed.error ? null : (signed.data?.[0]?.signedUrl ?? null);
  const inputs = ownInputs(src);
  return {
    renderId: src.id,
    tier: src.tier,
    cameraViewId: src.camera_view_id,
    sitePhotoId: src.site_photo_id,
    style: src.style,
    instructions: src.instructions,
    inputs,
    guideUrl: guideUrl || null,
  };
}
