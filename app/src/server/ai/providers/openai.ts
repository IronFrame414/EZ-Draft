// EZD-021 Step 4 (vault/plans/EZD-021.md): OpenAI image edits over plain HTTP (multipart form). Fixed address
// (Q-0076 covers only Gemini and Flux).
// EZD-1121 Second provider adapter (R26 R21; vault/build/assumptions/EZD-1121.md Settled rows): the render tiers'
// OpenAI models. Per OpenAI's images edit reference (developers.openai.com/api/reference/resources/images/methods/edit,
// read 2026-12-06): input images go as repeated `image[]` parts (the mask applies to the first one, the guide), the
// mask as `mask` (same size as the image, with an alpha channel; transparent = the area to change, per Settled
// "Mask conversion"), `n`, `quality`
// (low, medium, high) and `size` (1024x1024, 1536x1024, 1024x1536). The interface's mask is white = change
// (types.ts), so it is turned into an alpha mask here; the other adapters get it as stored.
import sharp from 'sharp';
import { FIXED_BASE_URLS } from '../config';
import { AiError } from '../errors';
import type { AiImage, ImageEditRequest } from '../types';
import {
  fromBase64,
  isRecord,
  readJson,
  send,
  type AdapterContext,
  type ImageAdapterResult,
} from './http';

const EXTENSIONS: Record<AiImage['mediaType'], string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
};

// The fixed sizes every GPT Image model takes, as width and height.
export const OPENAI_SIZES = [
  [1024, 1024],
  [1536, 1024],
  [1024, 1536],
] as const;

const invalid = () => new AiError('ai_invalid_request', { retry: false, provider: 'openai' });

async function dimensions(image: AiImage): Promise<{ width: number; height: number }> {
  try {
    const meta = await sharp(image.data).metadata();
    const turned = (meta.orientation ?? 1) >= 5;
    const width = turned ? meta.height : meta.width;
    const height = turned ? meta.width : meta.height;
    if (!width || !height) throw invalid();
    return { width, height };
  } catch {
    throw invalid();
  }
}

/** The supported size whose aspect is nearest the guide image's (compared on a log scale, so 2:1 and 1:2 are even). */
export function nearestOpenAiSize(width: number, height: number): string {
  const aspect = Math.log(width / height);
  let best: readonly [number, number] = OPENAI_SIZES[0];
  for (const size of OPENAI_SIZES) {
    if (
      Math.abs(Math.log(size[0] / size[1]) - aspect) <
      Math.abs(Math.log(best[0] / best[1]) - aspect)
    )
      best = size;
  }
  return `${best[0]}x${best[1]}`;
}

/**
 * The painted mask (white = change; a transparent background counts as unpainted) as OpenAI's alpha mask: the guide's
 * size, transparent where painted, opaque black elsewhere.
 */
export async function openAiMask(
  mask: AiImage,
  size: { width: number; height: number },
): Promise<Uint8Array> {
  try {
    const grey = await sharp(mask.data)
      .rotate()
      .flatten({ background: { r: 0, g: 0, b: 0 } })
      .resize(size.width, size.height, { fit: 'fill' })
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
    const { width, height } = grey.info;
    const channels = grey.info.channels;
    const rgba = Buffer.alloc(width * height * 4);
    for (let i = 0; i < width * height; i += 1) {
      rgba[i * 4 + 3] = 255 - grey.data[i * channels]!;
    }
    const out = await sharp(rgba, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer();
    return new Uint8Array(out);
  } catch {
    throw invalid();
  }
}

const file = (image: AiImage) => new Blob([new Uint8Array(image.data)], { type: image.mediaType });

export async function openaiEditImage(
  ctx: AdapterContext,
  req: ImageEditRequest,
): Promise<ImageAdapterResult> {
  const size = req.mask || req.outputSize ? await dimensions(req.image) : null;
  const form = new FormData();
  form.append('model', req.model);
  form.append('prompt', req.instruction);
  form.append('image[]', file(req.image), `input.${EXTENSIONS[req.image.mediaType]}`);
  (req.references ?? []).forEach((ref, i) =>
    form.append('image[]', file(ref), `reference-${i + 1}.${EXTENSIONS[ref.mediaType]}`),
  );
  if (req.mask && size) {
    const mask = await openAiMask(req.mask, size);
    form.append('mask', new Blob([new Uint8Array(mask)], { type: 'image/png' }), 'mask.png');
  }
  form.append('n', '1');
  if (req.quality) form.append('quality', req.quality);
  if (req.outputSize && size) form.append('size', nearestOpenAiSize(size.width, size.height));

  const response = await send(ctx, 'openai', `${FIXED_BASE_URLS.openai}/v1/images/edits`, {
    method: 'POST',
    headers: { authorization: `Bearer ${ctx.apiKey}` },
    body: form,
  });
  const body = await readJson(response, 'openai');
  const bad = () => new AiError('ai_bad_response', { retry: false, provider: 'openai' });
  if (!isRecord(body) || !Array.isArray(body.data)) throw bad();
  const first = body.data[0];
  if (!isRecord(first) || typeof first.b64_json !== 'string') throw bad();

  const usage = isRecord(body.usage) ? body.usage : {};
  const count = (v: unknown) => (typeof v === 'number' ? v : null);
  return {
    image: { mediaType: 'image/png', data: fromBase64(first.b64_json, 'openai') },
    usage: {
      inputTokens: count(usage.input_tokens),
      outputTokens: count(usage.output_tokens),
      images: 1,
    },
    requestId: response.headers.get('x-request-id'),
  };
}
