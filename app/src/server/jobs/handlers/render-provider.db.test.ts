// EZD-1103 Provider adapters (AC-EZD-1103-1 "With the stub provider, each tier sends its configured model id with the
// guide image, mask and instruction and stores the returned image"; AC-EZD-1103-2 "a missing live key fails the job
// with a clear error"; vault/build/assumptions/EZD-1103.md Settled "AC-EZD-1103-2 clear error", "Numbers for tests",
// "Image count 1–4", "Paying twice on a rerun"). The render job runs for real (renders/generate.ts is not mocked) on
// the AI stub recordings (AI_MODE=stub, app/vitest.config.mts). Each tier is saved in Settings > Render models (S15f)
// with a different registry model and price: Fast gemini-3.1-flash-lite-image 1K at $0.03, Standard
// gemini-3.1-flash-image 2K at $0.06, Photoreal the stub image model at $0.14. Expected model ids, sizes and prices
// come from those saved rows; the stored image is the recording's STUB_PNG.
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  clearStubRecordings,
  lastStubRequests,
  setStubRecording,
} from '../../ai/test-harness/stub';
import { STUB_PNG, STUB_PNG_B64 } from '../../ai/test-harness/recordings/image';
import { GEMINI_MASK_TEXT } from '../../ai/providers/gemini';
import { holdJobQueueShared } from '../../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../../test-harness/rls/fixtures';
import { waitForStorageReady } from '../../../../test-harness/storage/storage-state';
import type { Database } from '../../db/database.types';
import { saveRenderModelsSettings } from '../../render-settings/render-settings';
import { queueRender, requestRender } from '../../renders/renders';
import { readObject } from '../../storage/objects';
import { runJobs } from '../runner';
import { RENDER_PURPOSE, STYLE_INSTRUCTIONS } from './render-provider';

vi.mock('../kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../../errors/report', () => ({
  reportError: vi.fn(async () => undefined),
  reportJobFailure: vi.fn(async () => undefined),
}));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

type Tier = 'fast' | 'standard' | 'photoreal';
const SAVED = {
  fast: {
    model: 'gemini-3.1-flash-lite-image-1k',
    provider: 'gemini',
    modelId: 'gemini-3.1-flash-lite-image',
    size: '1K',
    cost: '0.0300',
  },
  standard: {
    model: 'gemini-3.1-flash-image-2k',
    provider: 'gemini',
    modelId: 'gemini-3.1-flash-image',
    size: '2K',
    cost: '0.0600',
  },
  photoreal: {
    model: 'stub-image-1k',
    provider: 'stub',
    modelId: 'stub-image',
    size: '1k',
    cost: '0.1400',
  },
} as const;
const PRICES: Record<Tier, number> = { fast: 0.03, standard: 0.06, photoreal: 0.14 };

async function solid(width: number, height: number, rgb: [number, number, number]) {
  const [r, g, b] = rgb;
  return new Uint8Array(
    await sharp({ create: { width, height, channels: 3, background: { r, g, b } } })
      .png()
      .toBuffer(),
  );
}

// Width, height and raw RGB pixels: the guide and mask are re-encoded before they leave, so the test compares
// pixels, not bytes.
async function pixels(bytes: Uint8Array) {
  const { data, info } = await sharp(bytes)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: Buffer.from(data).toString('base64') };
}

type RenderRow = {
  id: string;
  status: string;
  output_path: string | null;
  cost_usd: string | null;
  error_text: string | null;
  render_no: number;
  job_id: string | null;
  inputs: unknown;
};
const renderRow = async (id: string) =>
  (
    await harnessSql()<RenderRow[]>`
      select id, status, output_path, cost_usd::text, error_text, render_no, job_id, inputs
      from public.render where id = ${id}::uuid`
  )[0]!;

describe('EZD-1103 render provider adapters', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let pA = '';
  let sA: Session;
  let guide: Uint8Array;
  let mask: Uint8Array;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    [pA] = await createProjects(tA, 1);
    const a = await createMember({ tenantId: tA, scope: 'all' });
    await setPermissions(tA, a.membershipId, [
      'view_projects',
      'run_fast_renders',
      'run_standard_renders',
      'run_photoreal_renders',
      'settings_render_models',
      'see_company_costs',
    ]);
    sA = await signIn(a.email);
    await waitForStorageReady({ withinMs: 5000 });
    // Settings > Render models: each tier its own model and price (S15f).
    const saved = await saveRenderModelsSettings(db(sA), {
      tiers: (['fast', 'standard', 'photoreal'] as const).map((tier) => ({
        tier,
        model: SAVED[tier].model,
        costUsdPerRender: PRICES[tier],
      })),
    });
    expect(saved.ok).toBe(true);
    guide = await solid(6, 4, [10, 120, 200]);
    mask = await solid(6, 4, [255, 255, 255]);
  }, 120000);

  beforeEach(() => clearStubRecordings());
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    clearStubRecordings();
  });

  afterAll(async () => {
    try {
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'renders' and name like ${tA + '/%'}`;
      if (rows.length > 0)
        await adminDb()
          .storage.from('renders')
          .remove(rows.map((r) => r.name));
      await harnessSql()`delete from public.job where tenant_id = ${tA}::uuid`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  // Generate as EZD-1109 does: the row first, then its guide image and mask in its folder, then the job.
  async function prepare(tier: Tier, opts: { withGuide?: boolean; withMask?: boolean } = {}) {
    const r = await requestRender(db(sA), {
      projectId: pA,
      tier,
      style: 'Golden',
      instructions: 'Make the island quartz',
      inputs: { direction: 'mask' },
      queue: false,
    });
    if (!r.ok) throw new Error(r.code);
    const dir = `${tA}/${pA}/${r.renderId}`;
    const storage = adminDb().storage.from('renders');
    if (opts.withGuide !== false) {
      const up = await storage.upload(`${dir}/guide.png`, guide, { contentType: 'image/png' });
      if (up.error) throw up.error;
    }
    if (opts.withMask !== false) {
      const up = await storage.upload(`${dir}/mask.png`, mask, { contentType: 'image/png' });
      if (up.error) throw up.error;
      await harnessSql()`update public.render set mask = ${dir + '/mask.png'} where id = ${r.renderId}::uuid`;
    }
    const q = await queueRender(db(sA), r.renderId);
    if (!q.ok) throw new Error(q.code);
    return { renderId: r.renderId, jobId: q.jobId, dir };
  }

  const jobOf = async (id: string) =>
    (
      await harnessSql()<{ status: string; error: string | null }[]>`
        select status, error from public.job where id = ${id}::uuid`
    )[0]!;

  for (const tier of ['fast', 'standard', 'photoreal'] as const) {
    it(`AC-EZD-1103-1 ${tier}: sends its configured model id with the guide image, mask and instruction and stores the returned image`, async () => {
      const saved = SAVED[tier];
      const r = await prepare(tier);
      const summary = await runJobs({ onlyTenantId: tA });
      // EZD-1110: a finished photoreal render also queues the requester's notification email (same pass).
      expect(summary.done).toBe(tier === 'photoreal' ? 2 : 1);

      const requests = lastStubRequests(saved.provider);
      expect(requests).toHaveLength(1);
      const body = JSON.parse(requests[0]!.bodyText!);
      let sentGuide: string;
      let sentMask: string;
      let instruction: string;
      if (saved.provider === 'gemini') {
        expect(requests[0]!.url).toBe(
          `https://generativelanguage.googleapis.com/v1beta/models/${saved.modelId}:generateContent`,
        );
        const parts = body.contents[0].parts;
        expect(parts).toHaveLength(4);
        instruction = parts[0].text;
        expect(parts[1].inlineData.mimeType).toBe('image/png');
        sentGuide = parts[1].inlineData.data;
        expect(parts[2]).toEqual({ text: GEMINI_MASK_TEXT });
        sentMask = parts[3].inlineData.data;
        expect(body.generationConfig.imageConfig).toEqual({ imageSize: saved.size });
      } else {
        expect(requests[0]!.url).toBe(`https://stub-image.invalid/v1/models/${saved.modelId}:edit`);
        instruction = body.instruction;
        sentGuide = body.image.data;
        sentMask = body.mask.data;
        expect(body.outputSize).toBe(saved.size);
      }
      expect(await pixels(Buffer.from(sentGuide, 'base64'))).toEqual(await pixels(guide));
      expect(await pixels(Buffer.from(sentMask, 'base64'))).toEqual(await pixels(mask));
      // The style preset is the starting instruction (S08 Decision 4), the typed instruction follows it.
      expect(instruction).toContain(STYLE_INSTRUCTIONS.Golden);
      expect(instruction).toContain('Make the island quartz');
      expect(instruction.indexOf(STYLE_INSTRUCTIONS.Golden!)).toBeLessThan(
        instruction.indexOf('Make the island quartz'),
      );

      const row = await renderRow(r.renderId);
      expect(row).toMatchObject({
        status: 'needs_review',
        output_path: `${r.dir}/full.png`,
        cost_usd: saved.cost,
        error_text: null,
      });
      expect(await readObject(db(sA), { bucket: 'renders', path: `${r.dir}/full.png` })).toEqual(
        STUB_PNG,
      );
      expect((await jobOf(r.jobId)).status).toBe('done');
    });
  }

  it('AC-EZD-1103-2 a missing live key fails the job and the render with ai_key_not_set, uncharged, nothing sent', async () => {
    vi.stubEnv('AI_MODE', 'live');
    vi.stubEnv('GEMINI_API_KEY', '');
    const real = globalThis.fetch;
    const providerCalls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.startsWith('http://127.0.0.1') && !url.startsWith('http://localhost'))
        providerCalls.push(url);
      return real(input, init);
    });
    const r = await prepare('fast');
    const summary = await runJobs({ onlyTenantId: tA });
    expect(summary.failed).toBe(1);
    expect(providerCalls).toEqual([]);
    expect(await jobOf(r.jobId)).toEqual({ status: 'failed', error: 'ai_key_not_set' });
    expect(await renderRow(r.renderId)).toMatchObject({
      status: 'failed',
      error_text: 'ai_key_not_set',
      cost_usd: null,
      output_path: null,
    });
  });

  it('a render with no guide image fails clearly before any provider call', async () => {
    const r = await prepare('photoreal', { withGuide: false, withMask: false });
    await runJobs({ onlyTenantId: tA });
    expect(lastStubRequests('stub')).toEqual([]);
    expect(await renderRow(r.renderId)).toMatchObject({
      status: 'failed',
      error_text: 'render_guide_missing',
      cost_usd: null,
    });
  });

  it('Settled "Image count": an extra image in the answer becomes its own Needs review render at the tier price', async () => {
    const second = await solid(3, 3, [1, 2, 3]);
    setStubRecording('stub', RENDER_PURPOSE, {
      provider: 'stub',
      purpose: RENDER_PURPOSE,
      source: 'synthetic',
      exchanges: [
        {
          match: { method: 'POST', url: 'https://stub-image.invalid/v1/models/*' },
          response: {
            status: 200,
            json: {
              images: [
                { mediaType: 'image/png', data: STUB_PNG_B64 },
                { mediaType: 'image/png', data: Buffer.from(second).toString('base64') },
              ],
            },
          },
        },
      ],
    });
    // A job an earlier test left for tA (for example its notification email, when a slow pass ran out of time)
    // runs here first, so the pass below counts only this render's jobs.
    await runJobs({ onlyTenantId: tA });
    const r = await prepare('photoreal', { withMask: false });
    const summary = await runJobs({ onlyTenantId: tA });
    // EZD-1110: plus the requester's notification email (one per Generate, not per extra image).
    expect(summary.done).toBe(2);
    expect(lastStubRequests('stub')).toHaveLength(1);

    const first = await renderRow(r.renderId);
    expect(first).toMatchObject({ status: 'needs_review', cost_usd: '0.1400' });
    const extras = await harnessSql()<RenderRow[]>`
      select id, status, output_path, cost_usd::text, error_text, render_no, job_id, inputs
      from public.render where job_id = ${r.jobId}::uuid and id <> ${r.renderId}::uuid`;
    expect(extras).toHaveLength(1);
    const extra = extras[0]!;
    expect(extra).toMatchObject({
      status: 'needs_review',
      cost_usd: '0.1400',
      render_no: first.render_no + 1,
      inputs: { direction: 'mask' },
      output_path: `${tA}/${pA}/${extra.id}/full.png`,
    });
    expect(await readObject(db(sA), { bucket: 'renders', path: extra.output_path! })).toEqual(
      second,
    );
  });
});
