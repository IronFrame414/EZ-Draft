// EZD-2038 Third render provider: Flux Kontext (AC-EZD-2038-1 "With the stub provider, the Flux adapter sends its
// model id (Flux Kontext pro for Standard, Flux Kontext max for Photoreal) with the guide image and the instruction
// and stores the returned image through the same render job and Storage path as the other adapters"; AC-EZD-2038-2
// "a tier set to a Flux model sends its renders to the Flux adapter"; AC-EZD-2038-3 "A missing live key or endpoint
// fails the job with a clear error"; Q-0917, Q-0076; vault/build/assumptions/EZD-2038.md). The render job runs for
// real on the AI stub recording `bfl/render.generate` (AI_MODE=stub, app/vitest.config.mts). Standard is saved in
// Settings > Render models (S15f) with Flux Kontext pro and Photoreal with Flux Kontext max; the expected model ids
// come from those registry entries, the endpoint path from BFL's Kontext page (`/v1/<model>`), the image from the
// committed stub recording.
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { modelByKey } from '../../../lib/render-settings/registry';
import { clearStubRecordings, lastStubRequests } from '../../ai/test-harness/stub';
import { STUB_PNG } from '../../ai/test-harness/recordings/image';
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
import { STYLE_INSTRUCTIONS } from './render-provider';

vi.mock('../kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../../errors/report', () => ({
  reportError: vi.fn(async () => undefined),
  reportJobFailure: vi.fn(async () => undefined),
}));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

const TIER_KEYS = {
  fast: 'gemini-3.1-flash-lite-image-1k',
  standard: 'flux-kontext-pro-1k',
  photoreal: 'flux-kontext-max-1k',
} as const;
const MODEL_IDS = { standard: 'flux-kontext-pro', photoreal: 'flux-kontext-max' } as const;
// S15f Controls: Standard "about $0.04 to $0.07", Photoreal "about $0.08 to $0.15+" (the low ends).
const PRICES = { fast: 0.03, standard: 0.04, photoreal: 0.08 } as const;
const COSTS = { standard: '0.0400', photoreal: '0.0800' } as const;

async function rgbPixels(bytes: Uint8Array) {
  const { data, info } = await sharp(bytes)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: Buffer.from(data).toString('base64') };
}

describe('EZD-2038 Flux Kontext render adapter', () => {
  let release: (() => Promise<void>) | null = null;
  let tA = '';
  let pA = '';
  let sA: Session;
  let guide: Uint8Array;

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
    const saved = await saveRenderModelsSettings(db(sA), {
      tiers: (['fast', 'standard', 'photoreal'] as const).map((tier) => ({
        tier,
        model: TIER_KEYS[tier],
        costUsdPerRender: PRICES[tier],
      })),
    });
    expect(saved.ok).toBe(true);
    guide = new Uint8Array(
      await sharp({
        create: { width: 6, height: 4, channels: 3, background: { r: 200, g: 120, b: 10 } },
      })
        .png()
        .toBuffer(),
    );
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

  // Generate as EZD-1109 does: the row first, then its guide image in its folder, then the job.
  async function prepare(tier: 'standard' | 'photoreal') {
    const r = await requestRender(db(sA), {
      projectId: pA,
      tier,
      style: 'Daylight',
      instructions: 'Make the vanity white oak',
      inputs: { direction: 'text' },
      queue: false,
    });
    if (!r.ok) throw new Error(r.code);
    const dir = `${tA}/${pA}/${r.renderId}`;
    const up = await adminDb()
      .storage.from('renders')
      .upload(`${dir}/guide.png`, guide, { contentType: 'image/png' });
    if (up.error) throw up.error;
    const q = await queueRender(db(sA), r.renderId);
    if (!q.ok) throw new Error(q.code);
    return { renderId: r.renderId, dir };
  }

  async function renderRow(id: string) {
    return (
      await harnessSql()<
        { status: string; output_path: string | null; error_text: string | null; cost_usd: string | null }[]
      >`select status, output_path, error_text, cost_usd::text from public.render where id = ${id}::uuid`
    )[0]!;
  }

  it('the saved tiers name the BFL registry entries', () => {
    expect(modelByKey(TIER_KEYS.standard)).toMatchObject({ provider: 'bfl', modelId: MODEL_IDS.standard });
    expect(modelByKey(TIER_KEYS.photoreal)).toMatchObject({ provider: 'bfl', modelId: MODEL_IDS.photoreal });
  });

  for (const tier of ['standard', 'photoreal'] as const) {
    it(`AC-EZD-2038-1 ${tier}: sends ${MODEL_IDS[tier]} with the guide image and instruction and stores the returned image`, async () => {
      const r = await prepare(tier);
      const summary = await runJobs({ onlyTenantId: tA });
      // EZD-1110: a finished photoreal render also queues the requester's notification email (same pass).
      expect(summary.done).toBe(tier === 'photoreal' ? 2 : 1);

      const requests = lastStubRequests('bfl');
      expect(requests.map((q) => `${q.method} ${q.url}`)).toEqual([
        `POST https://api.bfl.ai/v1/${MODEL_IDS[tier]}`,
        'GET https://api.bfl.ai/v1/get_result?id=bfl_render_1',
        'GET https://delivery.bfl.ai/stub/render.png',
      ]);
      expect(requests[0]!.headers['x-key']).toBe('stub-key');
      expect(requests[2]!.headers['x-key']).toBeUndefined();
      const body = JSON.parse(requests[0]!.bodyText!) as Record<string, unknown>;
      expect(Object.keys(body).sort()).toEqual(['input_image', 'output_format', 'prompt']);
      expect(body.output_format).toBe('png');
      const sentGuide = new Uint8Array(Buffer.from(body.input_image as string, 'base64'));
      expect(await rgbPixels(sentGuide)).toEqual(await rgbPixels(guide));
      expect(body.prompt).toContain(STYLE_INSTRUCTIONS.Daylight);
      expect(body.prompt).toContain('Make the vanity white oak');
      // AC-EZD-2038-2: the Flux tier's render went to BFL only.
      expect(lastStubRequests('gemini')).toEqual([]);
      expect(lastStubRequests('openai')).toEqual([]);

      expect(await renderRow(r.renderId)).toEqual({
        status: 'needs_review',
        output_path: `${r.dir}/full.png`,
        error_text: null,
        cost_usd: COSTS[tier],
      });
      expect(await readObject(db(sA), { bucket: 'renders', path: `${r.dir}/full.png` })).toEqual(
        STUB_PNG,
      );
    });
  }

  function watchProviderCalls(): string[] {
    const real = globalThis.fetch;
    const calls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation((input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (!url.startsWith('http://127.0.0.1') && !url.startsWith('http://localhost')) calls.push(url);
      return real(input, init);
    });
    return calls;
  }

  it('AC-EZD-2038-3: a missing live BFL key fails the render with ai_key_not_set, uncharged, nothing sent', async () => {
    vi.stubEnv('AI_MODE', 'live');
    vi.stubEnv('BFL_API_KEY', '');
    const calls = watchProviderCalls();
    const r = await prepare('standard');
    const summary = await runJobs({ onlyTenantId: tA });
    expect(summary.failed).toBe(1);
    expect(calls).toEqual([]);
    expect(await renderRow(r.renderId)).toEqual({
      status: 'failed',
      output_path: null,
      error_text: 'ai_key_not_set',
      cost_usd: null,
    });
  });

  it('AC-EZD-2038-3: an unusable BFL endpoint fails the render with ai_base_url_invalid, uncharged, nothing sent', async () => {
    vi.stubEnv('AI_MODE', 'live');
    vi.stubEnv('BFL_API_KEY', 'test-key-not-real');
    vi.stubEnv('BFL_BASE_URL', 'http://api.bfl.ai');
    const calls = watchProviderCalls();
    const r = await prepare('photoreal');
    const summary = await runJobs({ onlyTenantId: tA });
    expect(summary.failed).toBe(1);
    expect(calls).toEqual([]);
    expect(await renderRow(r.renderId)).toEqual({
      status: 'failed',
      output_path: null,
      error_text: 'ai_base_url_invalid',
      cost_usd: null,
    });
  });
});
