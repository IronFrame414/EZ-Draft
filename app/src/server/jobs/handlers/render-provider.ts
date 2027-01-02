// EZD-1103 Provider adapters (AC-EZD-1103-1 "With the stub provider, each tier sends its configured model id with the
// guide image, mask and instruction and stores the returned image"; AC-EZD-1103-2 "a missing live key fails the job
// with a clear error"; phase-11 EZD-1103; vault/build/assumptions/EZD-1103.md). The render job's image, from the
// tier's model saved in Settings > Render models (render_tier_model, S15f), through server/ai editImage:
// 1. The company's row for the render's tier, mapped to the model registry (lib/render-settings/registry.ts). No row, or
//    a model no longer in the registry, fails the job before anything is sent.
// 2. The guide image (renders/<tenant>/<project>/<render>/guide.png; EZD-1107: else a site photo's display copy) and the mask (render.mask), uploaded before the
//    render was queued. The guide is re-encoded (metadata stripped) before it leaves (Settled "Images sent").
// 3. One editImage call: the model id, the guide, the mask, the instruction and the model's output size.
// 4. Cost: the tier's price per render saved in S15f, for each image (null price: $0).
// Errors are the AI client's codes (ai_key_not_set and the rest, never retried by the render job, maxAttempts 1).
// It sits under server/jobs because only jobs and the assistant import server/ai (EZD-021 T19).
// EZD-3149 (AC-EZD-3149-1, -3; server/renders/ai-switch.ts): with AI client renders off it fails ai_renders_off before
// the tier row, a guide image or a provider key is read (a backstop: the job and generate.ts refuse first).
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { modelOfRow } from '../../../lib/render-settings/registry';
import { editImage } from '../../ai';
import type { AiImage } from '../../ai';
import type { Database } from '../../db/database.types';
import type { RenderImage, RenderImageRequest } from '../../renders/generate';
import { RENDERS_BUCKET, renderFiles } from '../../renders/paths';
import { MEDIA_BUCKET, sitePhotoDisplayPath } from '../../site-photos/paths';
import { readJobSourceFiles } from '../../storage/source-files';
import { JobError } from '../errors';
import { AI_RENDERS_OFF, aiRendersOn } from '../../renders/ai-switch';

export const RENDER_PURPOSE = 'render.generate';

// EZD-1121 (Settled "Quality per tier"; S15f "GPT Image 2 low" for Fast, "high" for Photoreal): the quality a tier
// asks for. Only the OpenAI adapter sends it.
export const TIER_QUALITY = { fast: 'low', standard: 'medium', photoreal: 'high' } as const;

// The starting instruction (S08 Validation "Exact items must hold: room geometry, product look, placement and
// size"; "Model-view renders use the 3D guide image for placement"). Prompt text, not shown to users.
export const RENDER_BASE_INSTRUCTION =
  'Turn the first image into a realistic photograph of this remodel. Keep the room geometry and the look, ' +
  'placement and size of every item exactly as shown.';

// S08 Decision 4: a style preset is sent as a starting instruction. Prompt text, not shown to users.
export const STYLE_INSTRUCTIONS: Record<string, string> = {
  Daylight: 'Lighting: bright natural daylight.',
  Golden: 'Lighting: warm golden-hour sunlight.',
  Airy: 'Lighting: light and airy, soft shadows.',
  Evening: 'Lighting: evening, with the interior lights on.',
};

export function renderInstruction(style: string | null, instructions: string | null): string {
  const parts = [RENDER_BASE_INSTRUCTION];
  if (style) parts.push(STYLE_INSTRUCTIONS[style] ?? `Style: ${style}.`);
  const typed = instructions?.trim();
  if (typed) parts.push(typed);
  return parts.join('\n');
}

type Db = SupabaseClient<Database>;

async function download(
  db: Db,
  path: string,
  missing: string,
  bucket: string = RENDERS_BUCKET,
): Promise<Uint8Array> {
  const { data, error } = await db.storage.from(bucket).download(path);
  if (error || !data) throw new JobError(missing, { retry: false });
  return new Uint8Array(await data.arrayBuffer());
}

// EZD-1107 (S08 Validation "A site-photo render keeps the photo's angle"; S08 Decision 5 "A photo plus text
// instruction renders with no alignment step"; AC-EZD-1107-1): the guide image. One uploaded to the render's folder
// wins (a model view's 3D guide image, uploaded at Generate); a site-photo render with none is guided by the photo
// itself, its display copy (media/<tenant>/<project>/photo/<id>.jpg), aligned or not. The photo must be one of the
// render's project's photo source files.
async function guideImage(req: RenderImageRequest, guidePath: string): Promise<Uint8Array> {
  const db = req.db;
  const own = await db.storage.from(RENDERS_BUCKET).download(guidePath);
  if (!own.error && own.data) return new Uint8Array(await own.data.arrayBuffer());
  if (req.sitePhotoId === null) throw new JobError('render_guide_missing', { retry: false });
  const [photo] = await readJobSourceFiles(db, req, [req.sitePhotoId]);
  if (photo?.kind !== 'photo') throw new JobError('render_guide_missing', { retry: false });
  return download(
    db,
    sitePhotoDisplayPath(req.tenantId, req.projectId, req.sitePhotoId),
    'render_guide_missing',
    MEDIA_BUCKET,
  );
}

async function asPng(bytes: Uint8Array, unreadable: string): Promise<AiImage> {
  try {
    const out = await sharp(bytes).rotate().png().toBuffer();
    return { mediaType: 'image/png', data: new Uint8Array(out) };
  } catch {
    throw new JobError(unreadable, { retry: false });
  }
}

export async function generateWithProvider(req: RenderImageRequest): Promise<RenderImage> {
  if (!aiRendersOn()) throw new JobError(AI_RENDERS_OFF, { retry: false });
  const db = req.db;
  const tierRow = await db
    .from('render_tier_model')
    .select('provider, model_id, output_size, cost_usd_per_render')
    .eq('tenant_id', req.tenantId)
    .eq('tier', req.tier)
    .maybeSingle();
  if (tierRow.error) throw tierRow.error;
  if (tierRow.data === null) throw new JobError('render_tier_model_missing', { retry: false });
  const model = modelOfRow(tierRow.data);
  if (model === null) throw new JobError('render_model_unknown', { retry: false });
  const price = tierRow.data.cost_usd_per_render;
  const costUsd = price === null || price === undefined ? 0 : Number(price);

  const files = renderFiles(req, 'image/png');
  const guide = await asPng(await guideImage(req, files.guide), 'render_guide_unreadable');
  const mask = req.mask
    ? await asPng(await download(db, req.mask, 'render_mask_missing'), 'render_mask_unreadable')
    : undefined;

  const result = await editImage(
    { job: req.job, signal: req.signal, timeLeft: req.timeLeft, sleep: req.sleep },
    {
      purpose: RENDER_PURPOSE,
      provider: model.provider,
      model: model.modelId,
      instruction: renderInstruction(req.style, req.instructions),
      image: guide,
      ...(mask ? { mask } : {}),
      outputSize: model.outputSize,
      quality: TIER_QUALITY[req.tier],
    },
  );
  return {
    bytes: result.image.data,
    contentType: result.image.mediaType,
    costUsd,
    extraImages: result.extraImages.map((image) => ({
      bytes: image.data,
      contentType: image.mediaType,
      costUsd,
    })),
  };
}

// Settled "Image count 1–4": extra images a provider returns become their own render rows at the tier price. Each is
// a copy of the finished render's request (same inputs, model version and job; the next render_no; no mask, which
// lives in the first row's folder), with its files written first under its own id, then inserted as Needs review.
// Called after completeRender, so the first image is stored once whatever happens here.
const EXTRA_COLUMNS =
  'tenant_id, project_id, model_version_id, camera_view_id, site_photo_id, tier, style, instructions, inputs, ' +
  'visible_object_ids, previous_render_id, design_option_id, name, created_by, job_id';

const MAX_NUMBER_TRIES = 5;

export async function storeExtraRenders(
  db: Db,
  ref: { tenantId: string; projectId: string; renderId: string; jobId: string },
  extras: NonNullable<RenderImage['extraImages']>,
): Promise<string[]> {
  if (extras.length === 0) return [];
  const read = await db
    .from('render')
    .select(EXTRA_COLUMNS)
    .eq('tenant_id', ref.tenantId)
    .eq('project_id', ref.projectId)
    .eq('id', ref.renderId)
    .eq('job_id', ref.jobId)
    .maybeSingle();
  if (read.error) throw read.error;
  if (read.data === null) throw new JobError('render_not_found', { retry: false });
  const base = read.data as unknown as Record<string, unknown>;

  const { renderCopies } = await import('../../renders/copies');
  const storage = db.storage.from(RENDERS_BUCKET);
  const ids: string[] = [];
  for (const extra of extras) {
    const id = crypto.randomUUID();
    const files = renderFiles(
      { tenantId: ref.tenantId, projectId: ref.projectId, renderId: id },
      extra.contentType,
    );
    let copies;
    try {
      copies = await renderCopies(extra.bytes);
    } catch {
      throw new JobError('render_image_unreadable', { retry: false });
    }
    for (const [path, bytes, contentType] of [
      [files.full, extra.bytes, extra.contentType],
      [files.preview, copies.preview.bytes, 'image/jpeg'],
      [files.thumb, copies.thumb.bytes, 'image/jpeg'],
    ] as const) {
      const { error } = await storage.upload(path, bytes, { contentType, upsert: true });
      if (error) throw new JobError('storage_unavailable', { retry: false });
    }

    let inserted = false;
    for (let attempt = 0; attempt < MAX_NUMBER_TRIES && !inserted; attempt += 1) {
      const last = await db
        .from('render')
        .select('render_no')
        .eq('project_id', ref.projectId)
        .order('render_no', { ascending: false })
        .limit(1)
        .maybeSingle();
      if (last.error) throw last.error;
      const row = {
        ...base,
        id,
        render_no: (last.data?.render_no ?? 0) + 1,
        status: 'needs_review',
        output_path: files.full,
        preview_path: files.preview,
        thumb_path: files.thumb,
        cost_usd: extra.costUsd,
      } as unknown as Database['public']['Tables']['render']['Insert'];
      const insert = await db.from('render').insert(row);
      if (!insert.error) inserted = true;
      else if (insert.error.code !== '23505') throw insert.error;
    }
    if (!inserted) throw new JobError('render_number_busy', { retry: false });
    ids.push(id);
  }
  return ids;
}
