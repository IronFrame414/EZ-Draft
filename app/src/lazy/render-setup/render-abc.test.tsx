// EZD-1118 (AC-EZD-1118-1 "Three renders are queued, one per option."; S07 Controls "Render A/B/C | Inspector | Opens
// Render setup (08) with all options queued from the current angle."; vault/build/assumptions/EZD-1118.md Settled
// "Render A/B/C", "What Generate queues": "One render per option per image (count N gives options × N rows). Each has
// its design_option_id, a guide image drawn with that option's delta applied, and its own visible_object_ids", "Numbers
// for tests": "A fixture project with three options; expect 3 render rows with the three option ids (count 1)",
// "Wording for Josh to confirm"). The setup after the 3D screen's ask and the Generate press with three options queued,
// on stubbed routes and in-memory TUS servers (CLAUDE.md rule 5). Static markup: the unit project has no DOM.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createFakeTus } from '../../../test-utils/storage/fake-tus';
import { createValueStore } from '../../editor/shared/value-store';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import type { ViewCamera } from '../scene-3d/saved-views';
import {
  chooseAngle,
  INITIAL_SETUP,
  takeCameraRequest,
  type QueuedOption,
  type RenderSetupState,
} from './angle';
import { createGenerate } from './generate';
import { GenerateButton } from './GenerateButton';
import type { SetupData } from './setup-data';
import type { TierCard } from './tiers';

const html = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

const CAMERA: ViewCamera = {
  mode: 'orbit',
  position: [-120, -200, 160],
  target: [60, 48, 48],
  up: [0, 0, 1],
  fov: 50,
  halfHeight: null,
  eyeHeight: null,
};
const A = 'aaaaaaaa-0000-4000-8000-00000000000a';
const B = 'bbbbbbbb-0000-4000-8000-00000000000b';
const C = 'cccccccc-0000-4000-8000-00000000000c';
const CURRENT = 'dddddddd-0000-4000-8000-00000000000d';
// Each option's own drawing and the objects it shows (the beam differs by option).
const OPTIONS: QueuedOption[] = [
  { id: A, label: 'A', still: 'blob:still-a', visibleObjectIds: ['beam-a', 'wall-1'] },
  { id: B, label: 'B', still: 'blob:still-b', visibleObjectIds: ['beam-b', 'wall-1'] },
  { id: C, label: 'C', still: 'blob:still-c', visibleObjectIds: ['wall-1'] },
];
const STILL_BYTES: Record<string, number[]> = {
  'blob:still-a': [0xff, 0xd8, 0xff, 0xa],
  'blob:still-b': [0xff, 0xd8, 0xff, 0xb],
  'blob:still-c': [0xff, 0xd8, 0xff, 0xc],
};
const TIERS: TierCard[] = [
  { tier: 'fast', hasModel: true, outputSize: '1k', costUsd: 0.03 },
  { tier: 'standard', hasModel: true, outputSize: '2k', costUsd: 0.06 },
];

const data: SetupData = {
  get: () => ({
    views: { status: 'ready', list: [] },
    photos: { status: 'ready', list: [], canUpload: true },
    upload: { status: 'idle' },
  }),
  subscribe: () => () => {},
  loadViews: async () => {},
  loadPhotos: async () => {},
  upload: async () => {},
  refreshPhoto: async () => {},
};

const queuedSetup = (options: QueuedOption[] | null = OPTIONS): RenderSetupState =>
  takeCameraRequest(INITIAL_SETUP, { camera: CAMERA, still: 'blob:still-b', options });

async function make(setup: RenderSetupState, o: { failStartOf?: string } = {}) {
  const calls: Array<{ method: string; body: Record<string, unknown> | null }> = [];
  const tus = new Map<string, ReturnType<typeof createFakeTus>>();
  let no = 0;
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const upload = /^https:\/\/storage\.test\/guide\/([^/?]+)/.exec(url)?.[1];
    if (upload !== undefined) return tus.get(upload)!.fetchImpl(input, init);
    const still = STILL_BYTES[url];
    if (still !== undefined)
      return new Response(new Blob([new Uint8Array(still)], { type: 'image/jpeg' }));
    const body =
      typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    calls.push({ method: init?.method ?? 'GET', body });
    if (init?.method === undefined || init.method === 'GET') return Response.json({ tiers: TIERS });
    if (body?.step === 'start') {
      if (body.designOptionId === o.failStartOf) return new Response(null, { status: 500 });
      const renders = Array.from({ length: body.count as number }, () => {
        no += 1;
        const id = `r-${no}`;
        tus.set(id, createFakeTus());
        return {
          id,
          renderNo: no,
          guideUpload: {
            bucket: 'renders',
            path: `t/p/${id}/guide.png`,
            token: 'g',
            url: `https://storage.test/guide/${id}`,
          },
        };
      });
      return Response.json({ renders }, { status: 201 });
    }
    if (body?.step === 'queue')
      return Response.json(
        { renders: (body.renderIds as string[]).map((id) => ({ id, jobId: `job-${id}` })) },
        { status: 202 },
      );
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  const store = createValueStore<RenderSetupState>(setup);
  const g = createGenerate({
    projectId: 'p1',
    setup: store,
    data,
    // The option shown in 3D, which a setup with no queued options renders.
    designOptionId: () => CURRENT,
    fetchImpl,
    retryDelaysMs: [],
  });
  g.setVisibleIds(() => ['every-object']);
  await g.loadTiers();
  const posts = (step: string) =>
    calls.filter((c) => c.method === 'POST' && c.body?.step === step).map((c) => c.body!);
  return { g, store, calls, posts, stored: (id: string) => [...tus.get(id)!.stored()] };
}

describe('EZD-1118 Render A/B/C: the setup after the 3D screen asks', () => {
  it('the 3D camera is the angle, as Current 3D camera Use, with one queued entry per option', () => {
    const s = queuedSetup();
    expect(s.angle).toEqual({
      kind: 'camera',
      source: 'current3d',
      camera: CAMERA,
      still: 'blob:still-b',
    });
    // As any chosen angle: on to Step 2, out of the model view.
    expect(s.step).toBe('style');
    expect(s.orbit).toBe(false);
    expect(s.options?.map((o) => o.id)).toEqual([A, B, C]);
  });

  it('with no options asked (iPad Fast render) nothing is queued', () => {
    expect(queuedSetup(null).options).toBeUndefined();
    expect(queuedSetup(null).angle?.kind).toBe('camera');
  });

  it('another angle drops the queued options: they were drawn from the angle they came with', () => {
    const s = chooseAngle(queuedSetup(), {
      kind: 'view',
      cameraViewId: '11111111-1111-4111-8111-111111111111',
      name: 'Kitchen',
    });
    expect(s.options).toBeUndefined();
  });
});

describe('EZD-1118 Render A/B/C: Generate', () => {
  it('AC-EZD-1118-1 three renders are queued, one per option, each with its option id', async () => {
    const { g, posts } = await make(queuedSetup());
    await g.run();
    const starts = posts('start');
    expect(starts).toHaveLength(3);
    expect(starts.map((b) => b.designOptionId)).toEqual([A, B, C]);
    for (const b of starts) expect(b).toMatchObject({ tier: 'standard', count: 1, guide: true });
    // One queue step per option; three renders in all.
    expect(posts('queue').map((b) => b.renderIds)).toEqual([['r-1'], ['r-2'], ['r-3']]);
    expect(g.get().result).toEqual({ status: 'queued', renderNos: [1, 2, 3] });
  });

  it("each option's render gets that option's own drawing as its guide and its own visible ids", async () => {
    const { g, posts, stored } = await make(queuedSetup());
    await g.run();
    expect(posts('start').map((b) => b.visibleObjectIds)).toEqual([
      ['beam-a', 'wall-1'],
      ['beam-b', 'wall-1'],
      ['wall-1'],
    ]);
    expect(stored('r-1')).toEqual(STILL_BYTES['blob:still-a']);
    expect(stored('r-2')).toEqual(STILL_BYTES['blob:still-b']);
    expect(stored('r-3')).toEqual(STILL_BYTES['blob:still-c']);
  });

  it('count N gives options × N renders: three options at two images queue six', async () => {
    const { g, posts } = await make(queuedSetup());
    g.setCount(2);
    await g.run();
    expect(posts('start').map((b) => b.count)).toEqual([2, 2, 2]);
    expect(posts('queue').map((b) => b.renderIds)).toEqual([
      ['r-1', 'r-2'],
      ['r-3', 'r-4'],
      ['r-5', 'r-6'],
    ]);
    expect(g.get().result).toEqual({ status: 'queued', renderNos: [1, 2, 3, 4, 5, 6] });
  });

  it('two options queue two renders', async () => {
    const { g, posts } = await make(queuedSetup(OPTIONS.slice(0, 2)));
    await g.run();
    expect(posts('start').map((b) => b.designOptionId)).toEqual([A, B]);
    expect(posts('queue')).toHaveLength(2);
  });

  it('with no options queued, one render of the option shown in 3D, as before', async () => {
    const { g, posts } = await make(queuedSetup(null));
    await g.run();
    expect(posts('start').map((b) => b.designOptionId)).toEqual([CURRENT]);
    expect(posts('start')[0]?.visibleObjectIds).toEqual(['every-object']);
    expect(posts('queue')).toHaveLength(1);
  });

  it("an option whose start fails queues nothing, not even the options before it", async () => {
    const { g, posts } = await make(queuedSetup(), { failStartOf: C });
    await g.run();
    expect(g.get().result).toEqual({ status: 'failed' });
    expect(posts('queue')).toHaveLength(0);
  });

  it('the tier picked for the setup (iPad Fast render picks Fast) is the tier of every option', async () => {
    const { g, posts } = await make(queuedSetup());
    g.pick('fast');
    await g.run();
    expect(posts('start').map((b) => b.tier)).toEqual(['fast', 'fast', 'fast']);
  });
});

describe('EZD-1118 Render A/B/C: the Generate button', () => {
  it('names the queued options and says each is charged separately', async () => {
    const three = await make(queuedSetup());
    const out = html(<GenerateButton setup={three.store} generate={three.g} />);
    expect(out).toContain('Options A, B and C · one render each');
    expect(out).toContain('Each option renders separately and is charged separately.');
    const two = await make(queuedSetup(OPTIONS.slice(0, 2)));
    expect(html(<GenerateButton setup={two.store} generate={two.g} />)).toContain(
      'Options A and B · one render each',
    );
  });

  it('the estimate is for every option: three Standard renders at $0.06 read $0.18', async () => {
    const { g, store } = await make(queuedSetup());
    expect(html(<GenerateButton setup={store} generate={g} />)).toContain('Generate · $0.18');
    // Two images each: 3 options × 2 × $0.06.
    g.setCount(2);
    expect(html(<GenerateButton setup={store} generate={g} />)).toContain('Generate · $0.36');
  });

  it('a setup with no queued options shows neither line', async () => {
    const { g, store } = await make(queuedSetup(null));
    const out = html(<GenerateButton setup={store} generate={g} />);
    expect(out).not.toContain('render-generate-options');
    expect(out).toContain('Generate · $0.06');
  });
});
