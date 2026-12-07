// EZD-1103 Provider adapters (AC-EZD-1103-1, AC-EZD-1103-2; vault/build/assumptions/EZD-1103.md Settled "Adapter
// input": editImage takes an optional mask and reference images, the Gemini adapter sends them as extra inline image
// parts with fixed text naming the mask; Settled "Image count 1–4": extra images in an answer come back too). The stub
// image model of the render registry (S15f "Stub image (test only)") runs on its recording in either mode and never
// in production. Stub mode from app/vitest.config.mts; the net guard fails any live call.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAiTestContext } from '../../../test-harness/ai/context';
import { AiError } from './errors';
import { editImage } from './index';
import { GEMINI_MASK_TEXT, GEMINI_REFERENCE_TEXT } from './providers/gemini';
import type { RecordedRequest, Recording } from './test-harness/recorded-fetch';
import { STUB_PNG, STUB_PNG_B64 } from './test-harness/recordings/image';
import { clearStubRecordings, lastStubRequests, setStubRecording } from './test-harness/stub';
import type { AiImage, ImageEditRequest } from './types';

// Distinct bytes per image, so each part can be found in the request by its base64.
const img = (byte: number, mediaType: AiImage['mediaType'] = 'image/png'): AiImage => ({
  mediaType,
  data: new Uint8Array([byte, byte, byte, byte]),
});
const b64 = (i: AiImage) => Buffer.from(i.data).toString('base64');
const GUIDE = img(1);
const MASK = img(2);
const REF = img(3, 'image/jpeg');

const req = (over: Partial<ImageEditRequest>): ImageEditRequest => ({
  purpose: 'test.image_edit',
  provider: 'gemini',
  model: 'gemini-test-model',
  instruction: 'Paint the walls white',
  image: GUIDE,
  ...over,
});

const body = (r: RecordedRequest) => JSON.parse(r.bodyText ?? 'null');

async function aiError(promise: Promise<unknown>): Promise<AiError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AiError);
    return error as AiError;
  }
  throw new Error('expected an AiError');
}

describe('EZD-1103 image edits with a mask', () => {
  beforeEach(() => clearStubRecordings());
  afterEach(() => {
    vi.unstubAllEnvs();
    clearStubRecordings();
  });

  it('AC-EZD-1103-1 Gemini sends the model id, the image, the mask with its text, references and the output size', async () => {
    const result = await editImage(
      makeAiTestContext(),
      req({ mask: MASK, references: [REF], outputSize: '2k' }),
    );
    const [request] = lastStubRequests('gemini');
    expect(request!.url).toBe(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-test-model:generateContent',
    );
    const sent = body(request!);
    expect(sent.contents[0].parts).toEqual([
      { text: 'Paint the walls white' },
      { inlineData: { mimeType: 'image/png', data: b64(GUIDE) } },
      { text: GEMINI_MASK_TEXT },
      { inlineData: { mimeType: 'image/png', data: b64(MASK) } },
      { text: GEMINI_REFERENCE_TEXT },
      { inlineData: { mimeType: 'image/jpeg', data: b64(REF) } },
    ]);
    expect(sent.generationConfig.imageConfig).toEqual({ imageSize: '2K' });
    expect(result.image).toEqual({ mediaType: 'image/png', data: STUB_PNG });
    expect(result.extraImages).toEqual([]);
  });

  it('AC-EZD-1103-1 without a mask Gemini sends only the instruction and the image, and no size', async () => {
    await editImage(makeAiTestContext(), req({}));
    const sent = body(lastStubRequests('gemini')[0]!);
    expect(sent.contents[0].parts).toHaveLength(2);
    expect(sent.generationConfig.imageConfig).toBeUndefined();
  });

  it('Settled "Image count": every final image in a Gemini answer comes back, the first as the image; thought images are skipped', async () => {
    const second = Buffer.from([9, 9, 9]).toString('base64');
    setStubRecording('gemini', 'test.image_edit', {
      provider: 'gemini',
      purpose: 'test.image_edit',
      source: 'synthetic',
      exchanges: [
        {
          match: {
            method: 'POST',
            url: 'https://generativelanguage.googleapis.com/v1beta/models/*',
          },
          response: {
            status: 200,
            json: {
              candidates: [
                {
                  content: {
                    parts: [
                      { text: 'two images' },
                      {
                        thought: true,
                        inlineData: {
                          mimeType: 'image/png',
                          data: Buffer.from([7]).toString('base64'),
                        },
                      },
                      { inlineData: { mimeType: 'image/png', data: STUB_PNG_B64 } },
                      { inlineData: { mimeType: 'image/jpeg', data: second } },
                    ],
                  },
                },
              ],
            },
          },
        },
      ],
    } satisfies Recording);
    const result = await editImage(makeAiTestContext(), req({}));
    expect(result.image.data).toEqual(STUB_PNG);
    expect(result.extraImages).toEqual([
      { mediaType: 'image/jpeg', data: new Uint8Array([9, 9, 9]) },
    ]);
    expect(result.usage.images).toBe(2);
  });

  it('AC-EZD-1103-1 the stub image model sends its model id, image, mask and instruction and answers its image', async () => {
    const result = await editImage(
      makeAiTestContext(),
      req({ provider: 'stub', model: 'stub-image', mask: MASK, outputSize: '1k' }),
    );
    const requests = lastStubRequests('stub');
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe('https://stub-image.invalid/v1/models/stub-image:edit');
    expect(body(requests[0]!)).toEqual({
      instruction: 'Paint the walls white',
      image: { mediaType: 'image/png', data: b64(GUIDE) },
      mask: { mediaType: 'image/png', data: b64(MASK) },
      outputSize: '1k',
    });
    expect(result).toMatchObject({
      image: { mediaType: 'image/png', data: STUB_PNG },
      extraImages: [],
      provider: 'stub',
      modelId: 'stub-image',
      mode: 'stub',
    });
  });

  it('the stub image model runs on its recording in live mode too, and is refused in production', async () => {
    vi.stubEnv('AI_MODE', 'live');
    const result = await editImage(
      makeAiTestContext(),
      req({ provider: 'stub', model: 'stub-image' }),
    );
    expect(result.mode).toBe('stub');

    vi.stubEnv('VERCEL_ENV', 'production');
    const error = await aiError(
      editImage(makeAiTestContext(), req({ provider: 'stub', model: 'stub-image' })),
    );
    expect(error.code).toBe('ai_stub_not_allowed');
    expect(error.retry).toBe(false);
  });

  it('AC-EZD-1103-2 a missing live Gemini key fails with ai_key_not_set, no retry, and nothing is sent', async () => {
    vi.stubEnv('AI_MODE', 'live');
    vi.stubEnv('GEMINI_API_KEY', '');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const error = await aiError(editImage(makeAiTestContext(), req({ mask: MASK })));
    expect(error.code).toBe('ai_key_not_set');
    expect(error.message).toBe('AI key not set');
    expect(error.retry).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });

  it('a bad mask, too many references or an unknown size is ai_invalid_request before anything is sent', async () => {
    for (const bad of [
      { mask: { mediaType: 'image/gif', data: new Uint8Array([1]) } },
      { references: [REF, REF, REF, REF, REF] },
      { outputSize: '8k' },
    ]) {
      const error = await aiError(
        editImage(makeAiTestContext(), req(bad as unknown as Partial<ImageEditRequest>)),
      );
      expect(error.code).toBe('ai_invalid_request');
    }
    expect(lastStubRequests('gemini')).toEqual([]);
  });
});
