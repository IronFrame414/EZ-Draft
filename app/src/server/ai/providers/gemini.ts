// EZD-021 Step 4 (vault/plans/EZD-021.md): Gemini image editing over plain HTTP (generateContent). The base URL
// is a setting (Q-0076); the client passes it in.
import { AiError } from '../errors';
import type { AiImage, ImageEditRequest } from '../types';
import {
  fromBase64,
  isRecord,
  readJson,
  send,
  toBase64,
  type AdapterContext,
  type ImageAdapterResult,
} from './http';

const MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

// EZD-1103 (Settled "Adapter input"): the fixed texts that name the extra image parts. Prompt text, not shown to
// users.
export const GEMINI_MASK_TEXT =
  'The next image is a mask of the first image: change only the white area and keep the black area as it is.';
export const GEMINI_REFERENCE_TEXT =
  'The next image is a reference for a finish or product to use.';

// Gemini image models take the output size in generationConfig.imageConfig.imageSize ('1K', '2K', '4K').
const IMAGE_SIZE = { '1k': '1K', '2k': '2K', '4k': '4K' } as const;

type Part = { text: string } | { inlineData: { mimeType: string; data: string } };

function requestParts(req: ImageEditRequest): Part[] {
  const inline = (image: AiImage): Part => ({
    inlineData: { mimeType: image.mediaType, data: toBase64(image.data) },
  });
  const parts: Part[] = [{ text: req.instruction }, inline(req.image)];
  if (req.mask) parts.push({ text: GEMINI_MASK_TEXT }, inline(req.mask));
  for (const ref of req.references ?? []) parts.push({ text: GEMINI_REFERENCE_TEXT }, inline(ref));
  return parts;
}

export async function geminiEditImage(
  ctx: AdapterContext,
  baseUrl: string,
  req: ImageEditRequest,
): Promise<ImageAdapterResult> {
  const response = await send(
    ctx,
    'gemini',
    `${baseUrl}/v1beta/models/${req.model}:generateContent`,
    {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-goog-api-key': ctx.apiKey },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: requestParts(req),
          },
        ],
        generationConfig: {
          responseModalities: ['TEXT', 'IMAGE'],
          ...(req.outputSize ? { imageConfig: { imageSize: IMAGE_SIZE[req.outputSize] } } : {}),
        },
      }),
    },
  );
  const body = await readJson(response, 'gemini');
  const bad = () => new AiError('ai_bad_response', { retry: false, provider: 'gemini' });
  if (!isRecord(body) || !Array.isArray(body.candidates)) throw bad();

  const images: AiImage[] = [];
  for (const candidate of body.candidates) {
    const parts =
      isRecord(candidate) && isRecord(candidate.content) ? candidate.content.parts : null;
    if (!Array.isArray(parts)) continue;
    for (const part of parts) {
      // Gemini 3 image models may return interim thought images (not charged); only final parts count.
      if (!isRecord(part) || !isRecord(part.inlineData) || part.thought === true) continue;
      const inline = part.inlineData;
      const mediaType = MEDIA_TYPES.find((t) => t === inline.mimeType);
      if (!mediaType || typeof inline.data !== 'string') throw bad();
      images.push({ mediaType, data: fromBase64(inline.data, 'gemini') });
    }
  }
  const [first, ...extraImages] = images;
  if (!first) throw new AiError('ai_no_output', { retry: false, provider: 'gemini' });

  const meta = isRecord(body.usageMetadata) ? body.usageMetadata : {};
  const count = (v: unknown) => (typeof v === 'number' ? v : null);
  return {
    image: first,
    extraImages,
    usage: {
      inputTokens: count(meta.promptTokenCount),
      outputTokens: count(meta.candidatesTokenCount),
      images: images.length,
    },
    requestId: typeof body.responseId === 'string' ? body.responseId : null,
  };
}
