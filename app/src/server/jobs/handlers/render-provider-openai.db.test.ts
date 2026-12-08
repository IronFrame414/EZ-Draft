// EZD-1121 Second provider adapter (AC-EZD-1121-1 "With the stub provider the adapter sends its model id with the
// guide image, mask and instruction and stores the returned image"; vault/build/assumptions/EZD-1121.md Settled
// "Quality per tier", "Mask conversion", "Numbers for tests"). The render job runs for real on the AI stub recording
// `openai/render.generate` (AI_MODE=stub, app/vitest.config.mts). Every tier is saved in Settings > Render models
// (S15f) with the registry's OpenAI model; the expected model id comes from that registry entry, the quality from the
// tier (Fast low, Standard medium, Photoreal high), the size from the 6x4 guide (nearest 1536x1024 in OpenAI's edit
// reference), and the mask pixels from the committed fixture (left three columns painted, right three not).
import { readFileSync } from 'node:fs';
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

const OPENAI_KEY = 'gpt-image-2.6-sunburst-1k';
const MODEL = modelByKey(OPENAI_KEY)!;
const QUALITY = { fast: 'low', standard: 'medium', photoreal: 'high' } as const;
const PRICES = { fast: 0.02, standard: 0.05, photoreal: 0.2 } as const;
const COSTS = { fast: '0.0200', standard: '0.0500', photoreal: '0.2000' } as const;
const FIXTURE_MASK = new Uint8Array(
  readFileSync(new URL('./render-provider-openai.mask.png', import.meta.url)),
);

async function rgbPixels(bytes: Uint8Array) {
  const { data, info } = await sharp(bytes)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: Buffer.from(data).toString('base64') };
}

describe('EZD-1121 OpenAI render adapter', () => {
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
        model: OPENAI_KEY,
        costUsdPerRender: PRICES[tier],
      })),
    });
    expect(saved.ok).toBe(true);
    guide = new Uint8Array(
      await sharp({
        create: { width: 6, height: 4, channels: 3, background: { r: 10, g: 120, b: 200 } },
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

  // Generate as EZD-1109 does: the row first, then its guide image and mask in its folder, then the job.
  async function prepare(tier: keyof typeof QUALITY) {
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
    for (const [name, bytes] of [
      ['guide.png', guide],
      ['mask.png', FIXTURE_MASK],
    ] as const) {
      const up = await storage.upload(`${dir}/${name}`, bytes, { contentType: 'image/png' });
      if (up.error) throw up.error;
    }
    await harnessSql()`update public.render set mask = ${dir + '/mask.png'} where id = ${r.renderId}::uuid`;
    const q = await queueRender(db(sA), r.renderId);
    if (!q.ok) throw new Error(q.code);
    return { renderId: r.renderId, jobId: q.jobId, dir };
  }

  for (const tier of ['fast', 'standard', 'photoreal'] as const) {
    it(`AC-EZD-1121-1 ${tier}: sends the OpenAI model id with the guide image, mask and instruction and stores the returned image`, async () => {
      const r = await prepare(tier);
      const summary = await runJobs({ onlyTenantId: tA });
      // EZD-1110: a finished photoreal render also queues the requester's notification email (same pass).
      expect(summary.done).toBe(tier === 'photoreal' ? 2 : 1);

      const requests = lastStubRequests('openai');
      expect(requests).toHaveLength(1);
      expect(requests[0]!.url).toBe('https://api.openai.com/v1/images/edits');
      const form = requests[0]!.formData as FormData;
      expect(form.get('model')).toBe(MODEL.modelId);
      expect(form.get('quality')).toBe(QUALITY[tier]);
      expect(form.get('size')).toBe('1536x1024');
      expect(form.get('n')).toBe('1');

      const images = form.getAll('image[]');
      expect(images).toHaveLength(1);
      const sentGuide = new Uint8Array(await (images[0] as File).arrayBuffer());
      expect(await rgbPixels(sentGuide)).toEqual(await rgbPixels(guide));

      const sentMask = new Uint8Array(await (form.get('mask') as File).arrayBuffer());
      const { data, info } = await sharp(sentMask)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true });
      expect([info.width, info.height]).toEqual([6, 4]);
      const alpha = (x: number, y: number) => data[(y * info.width + x) * info.channels + 3];
      expect(alpha(1, 2)).toBe(0); // painted
      expect(alpha(4, 2)).toBe(255); // not painted

      const instruction = form.get('prompt') as string;
      expect(instruction).toContain(STYLE_INSTRUCTIONS.Golden);
      expect(instruction).toContain('Make the island quartz');

      const row = (
        await harnessSql()<
          { status: string; output_path: string | null; cost_usd: string | null }[]
        >`
          select status, output_path, cost_usd::text from public.render where id = ${r.renderId}::uuid`
      )[0]!;
      expect(row).toEqual({
        status: 'needs_review',
        output_path: `${r.dir}/full.png`,
        cost_usd: COSTS[tier],
      });
      expect(await readObject(db(sA), { bucket: 'renders', path: `${r.dir}/full.png` })).toEqual(
        STUB_PNG,
      );
    });
  }

  it('a missing live OpenAI key fails the render with ai_key_not_set, uncharged, nothing sent', async () => {
    vi.stubEnv('AI_MODE', 'live');
    vi.stubEnv('OPENAI_API_KEY', '');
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
    const row = (
      await harnessSql()<{ status: string; error_text: string | null; cost_usd: string | null }[]>`
        select status, error_text, cost_usd::text from public.render where id = ${r.renderId}::uuid`
    )[0]!;
    expect(row).toEqual({ status: 'failed', error_text: 'ai_key_not_set', cost_usd: null });
  });
});
