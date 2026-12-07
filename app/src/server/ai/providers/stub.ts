// EZD-1103 (S15f "Stub image (test only)"; vault/build/assumptions/EZD-1103.md): the render registry's stub image
// model. It runs like a real adapter (one JSON POST through the adapter's fetch, answer parsed), but the client always
// gives it the recorded fetch (never the network, in either AI mode) and refuses it in production
// (ai_stub_not_allowed). The address is a reserved .invalid name, so nothing could ever answer it for real.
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

export const STUB_IMAGE_BASE_URL = 'https://stub-image.invalid';

const MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;

const wire = (image: AiImage) => ({ mediaType: image.mediaType, data: toBase64(image.data) });

export async function stubEditImage(
  ctx: AdapterContext,
  req: ImageEditRequest,
): Promise<ImageAdapterResult> {
  const response = await send(ctx, 'stub', `${STUB_IMAGE_BASE_URL}/v1/models/${req.model}:edit`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${ctx.apiKey}` },
    body: JSON.stringify({
      instruction: req.instruction,
      image: wire(req.image),
      ...(req.mask ? { mask: wire(req.mask) } : {}),
      ...(req.references?.length ? { references: req.references.map(wire) } : {}),
      ...(req.outputSize ? { outputSize: req.outputSize } : {}),
    }),
  });
  const body = await readJson(response, 'stub');
  const bad = () => new AiError('ai_bad_response', { retry: false, provider: 'stub' });
  if (!isRecord(body) || !Array.isArray(body.images)) throw bad();
  const images: AiImage[] = body.images.map((raw: unknown) => {
    if (!isRecord(raw) || typeof raw.data !== 'string') throw bad();
    const mediaType = MEDIA_TYPES.find((t) => t === raw.mediaType);
    if (!mediaType) throw bad();
    return { mediaType, data: fromBase64(raw.data, 'stub') };
  });
  const [first, ...extraImages] = images;
  if (!first) throw new AiError('ai_no_output', { retry: false, provider: 'stub' });
  return {
    image: first,
    extraImages,
    usage: { inputTokens: null, outputTokens: null, images: images.length },
    requestId: typeof body.requestId === 'string' ? body.requestId : null,
  };
}
