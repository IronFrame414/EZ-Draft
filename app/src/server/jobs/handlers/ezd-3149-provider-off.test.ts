// EZD-3149 (AC-EZD-3149-1 "a render job for a non-bundle render fails without calling any provider or stub adapter";
// AC-EZD-3149-3 "no provider key is read while it is off"; server/renders/ai-switch.ts). The image step's two doors,
// server/renders/generate.ts and render-provider.ts, with AI client renders off: each fails ai_renders_off before the
// tier row, the guide image, the AI client or a provider key is touched. With it on (as every other render test
// runs) the same call goes on to read the tier row.
import { afterEach, describe, expect, it, vi } from 'vitest';

const ai = vi.hoisted(() => ({ editImage: vi.fn(), getProviderKey: vi.fn(), getAiMode: vi.fn() }));
vi.mock('../../ai', async (actual) => ({
  ...(await actual<typeof import('../../ai')>()),
  editImage: ai.editImage,
}));
vi.mock('../../ai/config', async (actual) => ({
  ...(await actual<typeof import('../../ai/config')>()),
  getProviderKey: ai.getProviderKey,
  getAiMode: ai.getAiMode,
}));

import type { RenderImageRequest } from '../../renders/generate';
import { generateRenderImage } from '../../renders/generate';
import { JobError } from '../errors';
import { generateWithProvider } from './render-provider';

function request() {
  const from = vi.fn(() => {
    throw new Error('tier row read');
  });
  const download = vi.fn();
  const db = { from, storage: { from: () => ({ download }) } };
  const req = {
    tenantId: '66666666-6666-4666-8666-666666666666',
    projectId: '11111111-1111-4111-8111-111111111111',
    renderId: '77777777-7777-4777-8777-777777777777',
    jobId: '88888888-8888-4888-8888-888888888888',
    tier: 'standard',
    modelVersionId: '99999999-9999-4999-8999-999999999999',
    cameraViewId: null,
    sitePhotoId: null,
    style: null,
    instructions: null,
    mask: null,
    inputs: {},
    signal: new AbortController().signal,
    job: {} as RenderImageRequest['job'],
    db: db as unknown as RenderImageRequest['db'],
    timeLeft: () => 60000,
    sleep: async () => {},
  } satisfies RenderImageRequest;
  return { req, from, download };
}

async function refusal(p: Promise<unknown>): Promise<JobError> {
  const e = await p.then(
    () => null,
    (x: unknown) => x,
  );
  expect(e).toBeInstanceOf(JobError);
  return e as JobError;
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
});

describe('EZD-3149 the render image step with AI client renders off', () => {
  for (const value of [undefined, '', 'true', 'ON']) {
    it(`AC-EZD-3149-1, -3 generate.ts refuses (AI_CLIENT_RENDERS ${JSON.stringify(value)}) and reads nothing`, async () => {
      if (value === undefined) vi.stubEnv('AI_CLIENT_RENDERS', undefined);
      else vi.stubEnv('AI_CLIENT_RENDERS', value);
      const { req, from, download } = request();
      const e = await refusal(generateRenderImage(req));
      expect(e.code).toBe('ai_renders_off');
      expect(e.retry).toBe(false);
      expect(from).not.toHaveBeenCalled();
      expect(download).not.toHaveBeenCalled();
      expect(ai.editImage).not.toHaveBeenCalled();
      expect(ai.getProviderKey).not.toHaveBeenCalled();
      expect(ai.getAiMode).not.toHaveBeenCalled();
    });
  }

  it('AC-EZD-3149-1, -3 render-provider.ts refuses too (the backstop) and reads no key', async () => {
    vi.stubEnv('AI_CLIENT_RENDERS', 'off');
    const { req, from, download } = request();
    const e = await refusal(generateWithProvider(req));
    expect(e.code).toBe('ai_renders_off');
    expect(from).not.toHaveBeenCalled();
    expect(download).not.toHaveBeenCalled();
    expect(ai.editImage).not.toHaveBeenCalled();
    expect(ai.getProviderKey).not.toHaveBeenCalled();
  });

  it('with the switch on the same call goes on to the tier row (the path is kept)', async () => {
    vi.stubEnv('AI_CLIENT_RENDERS', 'on');
    const { req, from } = request();
    await expect(generateWithProvider(req)).rejects.toThrow('tier row read');
    expect(from).toHaveBeenCalledWith('render_tier_model');
  });
});
