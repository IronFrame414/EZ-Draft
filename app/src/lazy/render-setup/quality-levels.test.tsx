// EZD-3145 AC-EZD-3145-2 (2.5D build spec "Rendering pipeline > Image rules": "Quality levels: Preview (low samples,
// small size) and Final (full samples, 1920 wide or larger)"; ticket: "make the Render view's quality control two
// choices, "Preview" and "Final", with no dollar cost or credit line"): for a bundle press the Quality panel offers
// exactly Preview and Final and shows no tier name, dollar amount or credit count; the press builds scene.json at the
// chosen level and sends it with the queue step; the Renders list shows a bundle render's level. The tier cards stay
// for a site photo (the switched-off AI path). Static markup (the unit project has no DOM).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createFakeTus } from '../../../test-utils/storage/fake-tus';
import { createValueStore } from '../../editor/shared/value-store';
import { MessagesProvider } from '../../lib/messages';
import type { RenderCredits } from '../../lib/render-settings/credits';
import type { RenderQuality } from '../../lib/renders/quality';
import { catalogFor } from '../../server/messages/catalog';
import { chooseAngle, INITIAL_SETUP, type Angle, type RenderSetupState } from './angle';
import { createGenerate, type BundleSource, type Generate } from './generate';
import { GenerateButton, TierStatus } from './GenerateButton';
import { QualityPanel } from './QualityPanel';
import { RendersList } from './RendersList';
import { createRendersList, type RenderListRow } from './renders-list';
import type { SetupData } from './setup-data';
import type { TierCard } from './tiers';

const html = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

const VIEW_ID = '11111111-1111-4111-8111-111111111111';
const VIEW: Angle = { kind: 'view', cameraViewId: VIEW_ID, name: 'Kitchen' };
const PHOTO: Angle = { kind: 'photo', sitePhotoId: 's1', name: 'IMG', displayUrl: null, createdAt: null };
// Every tier with a price and credits, so any cost or credit line would show if drawn.
const CARDS: TierCard[] = [
  { tier: 'fast', hasModel: true, outputSize: '1k', costUsd: 0.03, credits: 1 },
  { tier: 'standard', hasModel: true, outputSize: '2k', costUsd: 0.06, credits: 2 },
  { tier: 'photoreal', hasModel: true, outputSize: '4k', costUsd: 0.14, credits: 5 },
];
const CREDITS = {
  mode: 'credits',
  granted: 100,
  carriedOver: 0,
  used: 10,
  left: 90,
  held: 0,
} as unknown as RenderCredits;

const BYTES = {
  gltf: new Uint8Array([1]),
  materials: new TextEncoder().encode('{}'),
  scene: new TextEncoder().encode('{}'),
};

const data = {
  get: () => ({
    views: { status: 'ready', list: [{ id: VIEW_ID, name: 'Kitchen', thumbUrl: null }] },
    photos: { status: 'ready', list: [], canUpload: true },
    upload: { status: 'idle' },
  }),
  subscribe: () => () => {},
  loadViews: async () => {},
  loadPhotos: async () => {},
  upload: async () => {},
  refreshPhoto: async () => {},
} as unknown as SetupData;

async function generateAt(
  angle: Angle | null,
  o: { source?: BundleSource | null; cards?: TierCard[]; credits?: RenderCredits } = {},
) {
  const calls: Record<string, unknown>[] = [];
  const up = (name: string) => ({ bucket: 'renders', path: `t/p/r-1/bundle/${name}`, token: name, url: `https://storage.test/${name}` });
  const tus = { gltf: createFakeTus(), materials: createFakeTus(), scene: createFakeTus() };
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    for (const k of ['gltf', 'materials', 'scene'] as const)
      if (url.startsWith(`https://storage.test/${k}`)) return tus[k].fetchImpl(input, init);
    if (init?.method === undefined || init.method === 'GET')
      return Response.json({ tiers: o.cards ?? CARDS, ...(o.credits === undefined ? {} : { credits: o.credits }) });
    const body = JSON.parse(String(init.body)) as Record<string, unknown>;
    calls.push(body);
    if (body.step === 'quote') return Response.json({ quote: { mode: 'credits', extraCount: 0, extraUsd: 0 } });
    if (body.step === 'start')
      return Response.json(
        {
          renders: [
            {
              id: 'r-1',
              renderNo: 1,
              ...(body.bundle === true ? { bundleUpload: { gltf: up('gltf'), materials: up('materials'), scene: up('scene') } } : {}),
            },
          ],
        },
        { status: 201 },
      );
    return Response.json({ renders: [{ id: 'r-1', jobId: 'job-1' }] }, { status: 202 });
  }) as typeof fetch;
  const setup = createValueStore<RenderSetupState>(
    angle === null ? INITIAL_SETUP : chooseAngle(INITIAL_SETUP, angle),
  );
  const g = createGenerate({ projectId: 'p1', setup, data, fetchImpl, retryDelaysMs: [] });
  if (o.source !== undefined) g.setBundle(o.source);
  await g.loadTiers();
  return { g, setup, calls };
}

const radios = (markup: string) => [...markup.matchAll(/role="radio"[^>]*>(.*?)<\/button>/g)].map((m) => m[1]!);
const text = (markup: string) => markup.replace(/<[^>]+>/g, ' ');

function expectNoTierOrMoney(markup: string) {
  const words = text(markup);
  for (const banned of ['Fast', 'Standard', 'Photoreal', '$', 'credit', 'Credit'])
    expect(words, banned).not.toContain(banned);
  expect(markup).not.toContain('render-tier-');
}

describe('EZD-3145 AC-EZD-3145-2 the Render view offers Preview and Final for a bundle render', () => {
  it('a model angle with a bundle source is a bundle press; a site photo or no source is not', async () => {
    const source = vi.fn(async () => BYTES);
    expect((await generateAt(VIEW, { source })).g.get().bundle).toBe(true);
    expect((await generateAt(PHOTO, { source })).g.get().bundle).toBe(false);
    expect((await generateAt(VIEW)).g.get().bundle).toBe(false);
    // The angle changing to a site photo turns it off.
    const { g, setup } = await generateAt(VIEW, { source });
    setup.set(chooseAngle(setup.get(), PHOTO));
    expect(g.get().bundle).toBe(false);
  });

  it('the Quality panel has exactly two radios, Preview and Final, and no tier, dollar or credit line', async () => {
    const { g } = await generateAt(VIEW, { source: async () => BYTES, credits: CREDITS });
    const markup = html(<QualityPanel generate={g} />);
    expect(radios(markup).map((r) => text(r).trim())).toEqual(['Preview', 'Final']);
    expect(markup).toContain('data-testid="render-quality-preview"');
    expect(markup).toContain('data-testid="render-quality-final"');
    expectNoTierOrMoney(markup);
    expect(markup).not.toContain('render-credits-left');
  });

  it('Final is chosen to start; picking Preview checks it', async () => {
    const { g } = await generateAt(VIEW, { source: async () => BYTES });
    const checked = (m: string) => [...m.matchAll(/aria-checked="true"[^>]*data-testid="render-quality-(\w+)"/g)].map((x) => x[1]);
    expect(checked(html(<QualityPanel generate={g} />))).toEqual(['final']);
    g.pickQuality('preview');
    expect(checked(html(<QualityPanel generate={g} />))).toEqual(['preview']);
  });

  it('the Generate button and the status bar show no tier name, dollar amount or credit count', async () => {
    const { g, setup } = await generateAt(VIEW, { source: async () => BYTES, credits: CREDITS });
    const button = html(<GenerateButton setup={setup} generate={g} />);
    expect(button).toMatch(/data-testid="render-generate"[^>]*>.*Generate<\/button>/);
    expectNoTierOrMoney(button);
    const status = html(<TierStatus setup={setup} generate={g} />);
    expect(text(status).replace(/\s+/g, ' ').trim()).toBe('Quality Final');
    expectNoTierOrMoney(status);
  });

  it('a bundle press needs no AI model for its tier', async () => {
    const noModel = CARDS.map((c) => ({ ...c, hasModel: false, outputSize: null }));
    const { g, setup } = await generateAt(VIEW, { source: async () => BYTES, cards: noModel });
    expect(html(<GenerateButton setup={setup} generate={g} />)).not.toMatch(/data-testid="render-generate"[^>]*disabled/);
    expect(html(<GenerateButton setup={setup} generate={g} />)).not.toMatch(/disabled=""[^>]*data-testid="render-generate"/);
  });

  for (const quality of ['preview', 'final'] as RenderQuality[]) {
    it(`pressing at ${quality} builds the bundle at ${quality} and sends it with the queue step`, async () => {
      const source = vi.fn<BundleSource>(async () => BYTES);
      const { g, calls } = await generateAt(VIEW, { source });
      g.pickQuality(quality);
      await g.run();
      expect(g.get().result).toEqual({ status: 'queued', renderNos: [1] });
      expect(source).toHaveBeenCalledWith(quality);
      expect(calls.find((c) => c.step === 'queue')).toMatchObject({ bundle: true, quality });
    });
  }

  it('a site photo keeps the tier cards and its press sends no quality', async () => {
    const source = vi.fn(async () => BYTES);
    const { g, calls } = await generateAt(PHOTO, { source });
    const markup = html(<QualityPanel generate={g} />);
    expect(markup).toContain('render-tier-standard');
    expect(markup).not.toContain('render-quality-final');
    await g.run();
    expect(source).not.toHaveBeenCalled();
    expect(calls.find((c) => c.step === 'queue')).not.toHaveProperty('quality');
  });

  it("the Renders list shows a bundle render's level in place of the tier", async () => {
    const row = (over: Partial<RenderListRow>): RenderListRow => ({
      id: 'r1',
      renderNo: 1,
      name: null,
      style: null,
      tier: 'standard',
      status: 'needs_review',
      modelChanged: false,
      errorText: null,
      createdAt: '2026-10-08T15:00:00Z',
      progress: null,
      thumbUrl: null,
      ...over,
    });
    const body = {
      renders: [
        row({ id: 'r1', renderNo: 1, bundle: true, quality: 'preview' }),
        row({ id: 'r2', renderNo: 2, bundle: true, quality: 'final' }),
        row({ id: 'r3', renderNo: 3 }),
      ],
      nextRenderNo: 4,
      retryTiers: [],
    };
    const list = createRendersList({ projectId: 'p1', fetchImpl: (async () => Response.json(body)) as typeof fetch });
    await list.load(null);
    list.stop();
    const idle: Generate = (await generateAt(null)).g;
    const markup = html(
      <RendersList setup={createValueStore<RenderSetupState>(INITIAL_SETUP)} list={list} generate={idle} />,
    );
    const metas = [...markup.matchAll(/class="[^"]*renderMeta[^"]*">([^<]*)</g)].map((m) => m[1]);
    expect(metas).toEqual(['Preview · Oct 8', 'Final · Oct 8', 'Standard · Oct 8']);
  });
});
