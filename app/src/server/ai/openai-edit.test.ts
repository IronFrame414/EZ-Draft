// EZD-1121 Second provider adapter (AC-EZD-1121-1 "With the stub provider the adapter sends its model id with the
// guide image, mask and instruction and stores the returned image"; vault/build/assumptions/EZD-1121.md Settled
// rows). The OpenAI adapter on its recording (AI_MODE=stub, app/vitest.config.mts; the net guard fails any live call).
// Expected values come from OpenAI's images edit reference (read 2026-12-06): images as repeated `image[]` parts, the
// guide first; `mask` the guide's size with the area to change transparent; sizes 1024x1024, 1536x1024, 1024x1536;
// and from the committed fixture mask (6x4, left three columns painted white, right three black).
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAiTestContext } from '../../../test-harness/ai/context';
import { AiError } from './errors';
import { editImage } from './index';
import { STUB_PNG } from './test-harness/recordings/image';
import { clearStubRecordings, lastStubRequests } from './test-harness/stub';
import type { AiImage, ImageEditRequest } from './types';

const FIXTURE_MASK = new Uint8Array(
  readFileSync(new URL('../jobs/handlers/render-provider-openai.mask.png', import.meta.url)),
);

async function png(width: number, height: number, rgb: [number, number, number]): Promise<AiImage> {
  const [r, g, b] = rgb;
  const out = await sharp({ create: { width, height, channels: 3, background: { r, g, b } } })
    .png()
    .toBuffer();
  return { mediaType: 'image/png', data: new Uint8Array(out) };
}

const req = (over: Partial<ImageEditRequest> & { image: AiImage }): ImageEditRequest => ({
  purpose: 'test.image_edit',
  provider: 'openai',
  model: 'gpt-image-2.6-sunburst',
  instruction: 'Paint the walls white',
  ...over,
});

const bytes = async (v: FormDataEntryValue) => new Uint8Array(await (v as File).arrayBuffer());

async function aiError(promise: Promise<unknown>): Promise<AiError> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(AiError);
    return error as AiError;
  }
  throw new Error('expected an AiError');
}

describe('EZD-1121 OpenAI image edits', () => {
  beforeEach(() => clearStubRecordings());
  afterEach(() => {
    vi.unstubAllEnvs();
    clearStubRecordings();
  });

  it('AC-EZD-1121-1 sends the model id, the guide then the references, the mask as an alpha mask, n, quality and size', async () => {
    const guide = await png(6, 4, [10, 120, 200]);
    const ref = await png(2, 2, [1, 2, 3]);
    const result = await editImage(
      makeAiTestContext(),
      req({
        image: guide,
        references: [ref],
        mask: { mediaType: 'image/png', data: FIXTURE_MASK },
        outputSize: '1k',
        quality: 'medium',
      }),
    );
    const requests = lastStubRequests('openai');
    expect(requests).toHaveLength(1);
    expect(requests[0]!.url).toBe('https://api.openai.com/v1/images/edits');
    const form = requests[0]!.formData as FormData;
    expect(form.get('model')).toBe('gpt-image-2.6-sunburst');
    expect(form.get('prompt')).toBe('Paint the walls white');
    expect(form.get('n')).toBe('1');
    expect(form.get('quality')).toBe('medium');
    // 6:4 is nearest 1536x1024.
    expect(form.get('size')).toBe('1536x1024');
    const images = form.getAll('image[]');
    expect(images).toHaveLength(2);
    expect(await bytes(images[0]!)).toEqual(guide.data);
    expect(await bytes(images[1]!)).toEqual(ref.data);

    const mask = sharp(await bytes(form.get('mask')!));
    const { data, info } = await mask.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([6, 4]);
    const alpha = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3];
    expect(alpha(0, 0)).toBe(0); // painted: the area to change
    expect(alpha(5, 0)).toBe(255); // not painted: kept

    expect(result).toMatchObject({
      image: { mediaType: 'image/png', data: STUB_PNG },
      provider: 'openai',
      modelId: 'gpt-image-2.6-sunburst',
      mode: 'stub',
    });
  });

  it('a mask of another size is stretched to the guide size; a tall or square guide gets the matching size', async () => {
    const smallMask = await png(3, 2, [255, 255, 255]);
    await editImage(
      makeAiTestContext(),
      req({ image: await png(4, 6, [0, 0, 0]), mask: smallMask, outputSize: '1k' }),
    );
    const tall = lastStubRequests('openai')[0]!.formData as FormData;
    await editImage(
      makeAiTestContext(),
      req({ image: await png(5, 5, [0, 0, 0]), outputSize: '1k' }),
    );
    const square = lastStubRequests('openai')[0]!.formData as FormData;
    expect(tall!.get('size')).toBe('1024x1536');
    const meta = await sharp(await bytes(tall!.get('mask')!)).metadata();
    expect([meta.width, meta.height]).toEqual([4, 6]);
    expect(square!.get('size')).toBe('1024x1024');
    expect(square!.get('mask')).toBeNull();
  });

  it('without a mask, references, size or quality only the image, model, prompt and n are sent', async () => {
    await editImage(makeAiTestContext(), req({ image: await png(6, 4, [0, 0, 0]) }));
    const form = lastStubRequests('openai')[0]!.formData as FormData;
    expect([...new Set(form.keys())].sort()).toEqual(['image[]', 'model', 'n', 'prompt']);
  });

  it('an unreadable guide with a mask, or an unknown quality, is ai_invalid_request before anything is sent', async () => {
    const broken: AiImage = { mediaType: 'image/png', data: new Uint8Array([1, 2, 3, 4]) };
    const first = await aiError(
      editImage(makeAiTestContext(), req({ image: broken, mask: broken, outputSize: '1k' })),
    );
    expect(first.code).toBe('ai_invalid_request');
    expect(first.retry).toBe(false);
    const second = await aiError(
      editImage(
        makeAiTestContext(),
        req({ image: await png(6, 4, [0, 0, 0]), quality: 'ultra' as unknown as 'high' }),
      ),
    );
    expect(second.code).toBe('ai_invalid_request');
    expect(lastStubRequests('openai')).toEqual([]);
  });

  it('a missing live OpenAI key fails with ai_key_not_set, no retry, and nothing is sent', async () => {
    vi.stubEnv('AI_MODE', 'live');
    vi.stubEnv('OPENAI_API_KEY', '');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const error = await aiError(
      editImage(makeAiTestContext(), req({ image: await png(6, 4, [0, 0, 0]), outputSize: '1k' })),
    );
    expect(error.code).toBe('ai_key_not_set');
    expect(error.retry).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
    fetchSpy.mockRestore();
  });
});
