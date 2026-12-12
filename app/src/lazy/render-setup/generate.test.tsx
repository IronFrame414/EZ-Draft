// EZD-1109 (AC-EZD-1109-2 "Generate is disabled until an angle is chosen and, when pressed, queues one render whose
// inputs hold all four directions' data"; S08 Controls "Generate · [$ estimate] | Queues the render job with angle,
// model version, option, style, direction inputs, tier. ... | Disabled until an angle is chosen. Hidden without the
// tier's permission. No spending block."; board S08Render "Generate · $0.06"; vault/build/assumptions/EZD-1109.md
// Settled "Current option", "Tier with no model set"; EZD-1108 Settled "Render setup storage": "mask and guide images
// upload at Generate"). The button as drawn (static markup: the unit project has no DOM) and the press, on stubbed
// routes and an in-memory TUS server (CLAUDE.md rule 5).
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { createFakeTus } from '../../../test-utils/storage/fake-tus';
import { createValueStore } from '../../editor/shared/value-store';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { chooseAngle, INITIAL_SETUP, type Angle, type RenderSetupState } from './angle';
import { addStroke, addTap, setInstruction, setStyle, setTapFinish } from './direct';
import { boundedInputs, createGenerate, INPUTS_MAX_BYTES, startBody } from './generate';
import { setupInputs } from './inputs';
import { GenerateButton } from './GenerateButton';
import type { SetupData } from './setup-data';
import type { TierCard } from './tiers';

const html = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

const VIEW: Angle = {
  kind: 'view',
  cameraViewId: '11111111-1111-4111-8111-111111111111',
  name: 'Kitchen',
};
const PHOTO: Angle = {
  kind: 'photo',
  sitePhotoId: '22222222-2222-4222-8222-222222222222',
  name: 'IMG_2041.HEIC',
  displayUrl: 'https://media.test/p1.jpg',
  createdAt: '2026-10-02T15:00:00Z',
};
const FRAME = { width: 400, height: 300 };
const OPTION_B = '33333333-3333-4333-8333-333333333333';
const TIERS: TierCard[] = [
  { tier: 'fast', hasModel: true, outputSize: '1k', costUsd: 0.03 },
  { tier: 'standard', hasModel: true, outputSize: '2k', costUsd: 0.06 },
];

// All four directions set: a tap with its finish, a typed instruction, a painted stroke, and From model (always).
function directed(angle: Angle): RenderSetupState {
  let s = chooseAngle(INITIAL_SETUP, angle);
  s = setStyle(s, 'Golden');
  s = addTap(s, {
    at: [120, 80],
    frame: FRAME,
    objectId: 'obj-counter',
    surface: 'top',
    point: [10, 20, 36],
  });
  s = setTapFinish(s, 0, { catalogItemId: 'cat-quartz', name: 'Calacatta quartz' });
  s = setInstruction(s, 'warm afternoon light');
  s = addStroke(s, FRAME, {
    mode: 'paint',
    size: 32,
    points: [
      [10, 10],
      [60, 40],
    ],
  });
  return s;
}

function stubData(thumbUrl: string | null, allowanceLeftUsd?: number): SetupData {
  return {
    get: () => ({
      ...(allowanceLeftUsd === undefined
        ? {}
        : { allowance: { status: 'ready' as const, leftUsd: allowanceLeftUsd } }),
      views: {
        status: 'ready',
        list: [
          { id: VIEW.kind === 'view' ? VIEW.cameraViewId : '', name: 'Kitchen', thumbUrl } as never,
        ],
      },
      photos: { status: 'ready', list: [], canUpload: true },
      upload: { status: 'idle' },
    }),
    subscribe: () => () => {},
    loadViews: async () => {},
    loadPhotos: async () => {},
    upload: async () => {},
    refreshPhoto: async () => {},
  };
}

function routes(tiers: TierCard[] = TIERS) {
  const calls: Array<{ method: string; url: string; body: Record<string, unknown> | null }> = [];
  const guideTus = createFakeTus();
  const maskTus = createFakeTus();
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('https://storage.test/guide')) return guideTus.fetchImpl(input, init);
    if (url.startsWith('https://storage.test/mask')) return maskTus.fetchImpl(input, init);
    if (url === 'https://media.test/thumb.jpg')
      return new Response(
        new Blob([new Uint8Array([0xff, 0xd8, 0xff, 1, 2, 3])], { type: 'image/jpeg' }),
      );
    const body =
      typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null;
    calls.push({ method: init?.method ?? 'GET', url, body });
    if (init?.method === undefined || init.method === 'GET') return Response.json({ tiers });
    if (body?.step === 'start')
      return Response.json(
        {
          renders: [
            {
              id: 'r-1',
              renderNo: 3,
              ...(body.guide
                ? {
                    guideUpload: {
                      bucket: 'renders',
                      path: 't/p/r-1/guide.png',
                      token: 'g',
                      url: 'https://storage.test/guide',
                    },
                  }
                : {}),
              ...(body.mask
                ? {
                    maskUpload: {
                      bucket: 'renders',
                      path: 't/p/r-1/mask.png',
                      token: 'm',
                      url: 'https://storage.test/mask',
                    },
                  }
                : {}),
            },
          ],
        },
        { status: 201 },
      );
    if (body?.step === 'queue')
      return Response.json({ renders: [{ id: 'r-1', jobId: 'job-1' }] }, { status: 202 });
    return new Response(null, { status: 404 });
  }) as typeof fetch;
  return { calls, fetchImpl, guideTus, maskTus };
}

async function make(
  setup: RenderSetupState,
  o: { tiers?: TierCard[]; thumbUrl?: string | null; allowanceLeftUsd?: number } = {},
) {
  const r = routes(o.tiers);
  const store = createValueStore<RenderSetupState>(setup);
  const maskBytes = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 9, 9]);
  const g = createGenerate({
    projectId: 'p1',
    setup: store,
    data: stubData(
      o.thumbUrl === undefined ? 'https://media.test/thumb.jpg' : o.thumbUrl,
      o.allowanceLeftUsd,
    ),
    designOptionId: () => OPTION_B,
    fetchImpl: r.fetchImpl,
    maskImage: async () => new Blob([maskBytes], { type: 'image/png' }),
    retryDelaysMs: [],
  });
  await g.loadTiers();
  return { ...r, g, store, maskBytes };
}

const button = (out: string) =>
  /<button[^>]*data-testid="render-generate"[^>]*>/.exec(out)?.[0] ?? '';

describe('EZD-1109 Generate', () => {
  it('AC-EZD-1109-2 Generate is disabled until an angle is chosen', async () => {
    const before = await make(INITIAL_SETUP);
    const off = html(<GenerateButton setup={before.store} generate={before.g} />);
    expect(button(off)).toContain('disabled');
    const after = await make(chooseAngle(INITIAL_SETUP, VIEW));
    const on = html(<GenerateButton setup={after.store} generate={after.g} />);
    expect(button(on)).not.toContain('disabled');
  });

  it('shows the selected tier\'s estimate as the board writes it: "Generate · $0.06"', async () => {
    const { g, store } = await make(chooseAngle(INITIAL_SETUP, VIEW));
    expect(html(<GenerateButton setup={store} generate={g} />)).toContain('Generate · $0.06');
    g.setCount(2);
    expect(html(<GenerateButton setup={store} generate={g} />)).toContain('Generate · $0.12');
  });

  it('without See company costs it reads "Generate" with no dollars, and still works', async () => {
    const { g, store } = await make(chooseAngle(INITIAL_SETUP, VIEW), {
      tiers: [{ tier: 'standard', hasModel: true, outputSize: '2k' }],
    });
    const out = html(<GenerateButton setup={store} generate={g} />);
    expect(out).not.toContain('$');
    expect(button(out)).not.toContain('disabled');
  });

  it('hidden with no tier the member may run; disabled for a tier with no model', async () => {
    const none = await make(chooseAngle(INITIAL_SETUP, VIEW), { tiers: [] });
    expect(html(<GenerateButton setup={none.store} generate={none.g} />)).not.toContain(
      'render-generate',
    );
    const noModel = await make(chooseAngle(INITIAL_SETUP, VIEW), {
      tiers: [{ tier: 'standard', hasModel: false, outputSize: null }],
    });
    expect(button(html(<GenerateButton setup={noModel.store} generate={noModel.g} />))).toContain(
      'disabled',
    );
  });

  it('AC-EZD-1109-2 one press queues one render whose inputs hold all four directions', async () => {
    const { g, calls, guideTus, maskTus, maskBytes } = await make(directed(VIEW));
    await g.run();
    expect(g.get().result).toEqual({ status: 'queued', renderNos: [3] });
    const posts = calls.filter((c) => c.method === 'POST');
    expect(posts.map((c) => c.body?.step)).toEqual(['start', 'queue']);
    const start = posts[0]?.body as Record<string, unknown>;
    expect(start).toMatchObject({
      tier: 'standard',
      count: 1,
      cameraViewId: VIEW.kind === 'view' ? VIEW.cameraViewId : null,
      sitePhotoId: null,
      designOptionId: OPTION_B,
      style: 'Golden',
      instructions: 'warm afternoon light',
      guide: true,
      mask: true,
    });
    expect(start.inputs).toEqual({
      style: 'Golden',
      instructions: 'warm afternoon light',
      direct: {
        fromModel: true,
        taps: [
          {
            at: [120, 80],
            frame: FRAME,
            objectId: 'obj-counter',
            surface: 'top',
            point: [10, 20, 36],
            finish: { catalogItemId: 'cat-quartz', name: 'Calacatta quartz' },
          },
        ],
        instruction: 'warm afternoon light',
        mask: {
          frame: FRAME,
          strokes: [
            {
              mode: 'paint',
              size: 32,
              points: [
                [10, 10],
                [60, 40],
              ],
            },
          ],
        },
      },
    });
    expect(posts[1]?.body).toEqual({ step: 'queue', renderIds: ['r-1'], mask: true });
    // The guide is the saved view's thumbnail; the mask is the image made from the strokes.
    expect([...guideTus.stored()]).toEqual([0xff, 0xd8, 0xff, 1, 2, 3]);
    expect([...maskTus.stored()]).toEqual([...maskBytes]);
  });

  it('a site photo render uploads no guide (its display copy guides the job) and no mask when none is painted', async () => {
    const s = setInstruction(chooseAngle(INITIAL_SETUP, PHOTO), 'paint the walls white');
    const { g, calls, guideTus, maskTus } = await make(s);
    await g.run();
    const start = calls.find((c) => c.body?.step === 'start')?.body;
    expect(start).toMatchObject({
      cameraViewId: null,
      sitePhotoId: PHOTO.kind === 'photo' ? PHOTO.sitePhotoId : null,
      guide: false,
      mask: false,
    });
    expect(guideTus.requests).toEqual([]);
    expect(maskTus.requests).toEqual([]);
    expect(calls.find((c) => c.body?.step === 'queue')?.body).toEqual({
      step: 'queue',
      renderIds: ['r-1'],
      mask: false,
    });
  });

  it('pressed with no angle it sends nothing', async () => {
    const { g, calls } = await make(INITIAL_SETUP);
    await g.run();
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
    expect(
      startBody(INITIAL_SETUP, { tier: 'fast', count: 1, designOptionId: null, guide: false }),
    ).toBeNull();
  });

  it('the image count goes as count, 1 to 4', async () => {
    const { g, calls } = await make(chooseAngle(INITIAL_SETUP, VIEW));
    g.setCount(9);
    expect(g.get().count).toBe(4);
    g.setCount(0);
    expect(g.get().count).toBe(1);
    g.setCount(3);
    await g.run();
    expect(calls.find((c) => c.body?.step === 'start')?.body?.count).toBe(3);
  });

  it('a refused start shows the failure and queues nothing', async () => {
    const { g, calls } = await make(chooseAngle(INITIAL_SETUP, VIEW));
    const failing = createGenerate({
      projectId: 'p1',
      setup: createValueStore<RenderSetupState>(chooseAngle(INITIAL_SETUP, VIEW)),
      data: stubData(null),
      fetchImpl: (async (_i: RequestInfo | URL, init?: RequestInit) =>
        init?.method === 'POST'
          ? new Response(null, { status: 403 })
          : Response.json({ tiers: TIERS })) as typeof fetch,
    });
    await failing.loadTiers();
    await failing.run();
    expect(failing.get().result).toEqual({ status: 'failed' });
    expect(g.get().result).toEqual({ status: 'idle' });
    expect(calls.filter((c) => c.method === 'POST')).toEqual([]);
  });

  // render.inputs is capped at 65,536 bytes as jsonb text (20261206220000_render.sql), which adds a space after every
  // comma and colon. DirectLayer keeps a point per frame pixel, so a long painted mask must be thinned for the inputs.
  const jsonbBytes = (v: unknown) =>
    new TextEncoder().encode(JSON.stringify(v).replace(/([,:])/g, '$1 ')).length;

  function longMask(angle: Angle, strokes: number, pointsEach: number): RenderSetupState {
    let s = directed(angle);
    const frame = { width: 4032, height: 3024 };
    for (let k = 0; k < strokes; k += 1) {
      const points: [number, number][] = [];
      for (let i = 0; i < pointsEach; i += 1) {
        // A wandering line, one point per frame pixel, with fractional coordinates as the pointer gives them.
        points.push([
          100.123456789 + i * 1.0000001,
          200.987654321 + k * 90 + Math.sin(i / 40) * 30,
        ]);
      }
      s = addStroke(s, frame, { mode: k % 5 === 4 ? 'erase' : 'paint', size: 32, points });
    }
    return s;
  }

  it('a long painted mask (12,000 points) is thinned so the inputs stay under the database cap, and the render queues', async () => {
    const s = longMask(VIEW, 4, 3000);
    expect(jsonbBytes(setupInputs(s))).toBeGreaterThan(65536);
    const { g, calls, maskTus } = await make(s);
    let drawnFrom = 0;
    const full = createGenerate({
      projectId: 'p1',
      setup: createValueStore<RenderSetupState>(s),
      data: stubData('https://media.test/thumb.jpg'),
      fetchImpl: routes().fetchImpl,
      maskImage: async (m) => {
        drawnFrom = m.strokes.reduce((n, k) => n + k.points.length, 0);
        return new Blob([new Uint8Array([1])], { type: 'image/png' });
      },
      retryDelaysMs: [],
    });
    await full.loadTiers();
    await full.run();
    // The mask image is still drawn from every point.
    expect(drawnFrom).toBe(12000);
    expect(full.get().result.status).toBe('queued');

    await g.run();
    expect(g.get().result).toEqual({ status: 'queued', renderNos: [3] });
    expect(maskTus.stored().length).toBeGreaterThan(0);
    const inputs = calls.find((c) => c.body?.step === 'start')?.body?.inputs as {
      direct: {
        taps: unknown[];
        instruction: string;
        mask: { frame: unknown; strokes: { mode: string; size: number; points: number[][] }[] };
      };
    };
    expect(new TextEncoder().encode(JSON.stringify(inputs)).length).toBeLessThanOrEqual(
      INPUTS_MAX_BYTES,
    );
    expect(jsonbBytes(inputs)).toBeLessThan(65536);
    // All four directions are still there: every stroke with its mode, size and both ends.
    expect(inputs.direct.taps).toHaveLength(1);
    expect(inputs.direct.instruction).toBe('warm afternoon light');
    expect(inputs.direct.mask.frame).toEqual({ width: 4032, height: 3024 });
    expect(inputs.direct.mask.strokes.map((k) => k.mode)).toEqual([
      'paint',
      'paint',
      'paint',
      'paint',
    ]);
    for (const k of inputs.direct.mask.strokes) {
      expect(k.size).toBe(32);
      expect(k.points[0]![0]).toBe(100);
      expect(k.points[k.points.length - 1]![0]).toBe(3099);
      expect(k.points.length).toBeGreaterThan(100);
    }
  });

  it('a short mask keeps every whole-pixel point; a mask of thousands of strokes keeps its frame and count', () => {
    const short = boundedInputs(setupInputs(directed(VIEW))) as {
      direct: { mask: { strokes: { points: number[][] }[] } };
    };
    expect(short.direct.mask.strokes[0]!.points).toEqual([
      [10, 10],
      [60, 40],
    ]);
    const many = boundedInputs(setupInputs(longMask(PHOTO, 3000, 2))) as {
      direct: { mask: { frame: unknown; strokes: unknown[]; strokesOmitted?: number } };
    };
    expect(jsonbBytes(many)).toBeLessThan(65536);
    expect(many.direct.mask.strokes).toEqual([]);
    expect(many.direct.mask.strokesOmitted).toBe(3000);
  });
});

// EZD-1117 (AC-EZD-1117-1 "... and Generate stays enabled."; S08 States "Allowance used up: allowance auto-refills and
// the owner is notified; Generate stays enabled"; S08 Controls Generate "No spending block").
describe('EZD-1117 Generate with the allowance used up', () => {
  it('AC-EZD-1117-1 Generate stays enabled and queues a render when the allowance reads $0.00', async () => {
    const { g, store, calls } = await make(chooseAngle(INITIAL_SETUP, VIEW), { allowanceLeftUsd: 0 });
    expect(button(html(<GenerateButton setup={store} generate={g} />))).not.toContain('disabled');
    await g.run();
    expect(g.get().result).toEqual({ status: 'queued', renderNos: [3] });
    expect(calls.filter((c) => c.method === 'POST').map((c) => c.body?.step)).toEqual([
      'start',
      'queue',
    ]);
  });
});

// EZD-1714 (Q-0372 "the tier picker shows credits per tier and the balance; an extra render needs a confirm ("This
// render is extra: $N on your next bill") every time"; "Trial: renders blocked with a notice"; AC-EZD-1714-2, -4): the
// press for a company on credits, on a stubbed route.
describe('EZD-1714 Generate with render credits', () => {
  const CREDIT_TIERS: TierCard[] = [
    { tier: 'fast', hasModel: true, outputSize: '1k', credits: 1 },
    { tier: 'photoreal', hasModel: true, outputSize: '4k', credits: 5 },
  ];
  const CREDITS = {
    mode: 'credits' as const,
    granted: 100,
    carriedOver: 0,
    used: 97,
    left: 3,
    held: 0,
    extraCount: 0,
  };

  function creditRoutes(o: { credits: unknown; extraCount: number; extraUsd: number }) {
    const calls: Array<Record<string, unknown> | null> = [];
    const fetchImpl = (async (_input: RequestInfo | URL, init?: RequestInit) => {
      const body =
        typeof init?.body === 'string' ? (JSON.parse(init.body) as Record<string, unknown>) : null;
      if (init?.method === undefined || init.method === 'GET')
        return Response.json({ tiers: CREDIT_TIERS, credits: o.credits });
      calls.push(body);
      if (body?.step === 'quote')
        return Response.json({
          quote: {
            mode: 'credits',
            extraCount: o.extraCount,
            extraUsd: o.extraUsd,
            freeRedo: false,
          },
        });
      if (body?.step === 'start')
        return Response.json({ renders: [{ id: 'r-1', renderNo: 4 }] }, { status: 201 });
      return Response.json({ renders: [{ id: 'r-1', jobId: 'j-1' }] }, { status: 202 });
    }) as typeof fetch;
    return { calls, fetchImpl };
  }

  const setupPhoto = () => createValueStore<RenderSetupState>(chooseAngle(INITIAL_SETUP, PHOTO));

  it('AC-EZD-1714-2 an extra press stops at the confirm, every time; confirming sends confirmExtra on start and queue', async () => {
    const r = creditRoutes({ credits: CREDITS, extraCount: 1, extraUsd: 5 });
    const setup = setupPhoto();
    const g = createGenerate({
      projectId: 'p1',
      setup,
      data: stubData(null),
      fetchImpl: r.fetchImpl,
    });
    await g.loadTiers();
    g.pick('photoreal');
    await g.run();
    expect(g.get().result).toEqual({ status: 'confirm', extraUsd: 5 });
    expect(r.calls.map((c) => c?.step)).toEqual(['quote']);
    expect(r.calls[0]).toEqual({ step: 'quote', tier: 'photoreal', count: 1 });

    const out = html(<GenerateButton setup={setup} generate={g} />);
    expect(out).toContain('This render is extra: $5.00 on your next bill');
    expect(out).toContain('data-testid="render-extra-go"');
    expect(out).toContain('data-testid="render-extra-cancel"');

    g.cancelExtra();
    expect(g.get().result).toEqual({ status: 'idle' });
    // Asked again on the next press.
    await g.run();
    expect(g.get().result).toEqual({ status: 'confirm', extraUsd: 5 });

    await g.confirmExtra();
    expect(g.get().result).toEqual({ status: 'queued', renderNos: [4] });
    const sent = r.calls.filter((c) => c?.step === 'start' || c?.step === 'queue');
    expect(sent.map((c) => [c?.step, c?.confirmExtra])).toEqual([
      ['start', true],
      ['queue', true],
    ]);
  });

  it('AC-EZD-1714-2 an included press asks nothing and shows credits, never a price', async () => {
    const r = creditRoutes({ credits: CREDITS, extraCount: 0, extraUsd: 0 });
    const setup = setupPhoto();
    const g = createGenerate({
      projectId: 'p1',
      setup,
      data: stubData(null),
      fetchImpl: r.fetchImpl,
    });
    await g.loadTiers();
    g.pick('fast');
    g.setCount(2);
    const out = html(<GenerateButton setup={setup} generate={g} />);
    expect(out).toContain('Generate · 2 credits');
    expect(out).not.toContain('$');
    await g.run();
    expect(g.get().result).toEqual({ status: 'queued', renderNos: [4] });
    expect(r.calls.map((c) => [c?.step, c?.confirmExtra])).toEqual([
      ['quote', undefined],
      ['start', undefined],
      ['queue', undefined],
    ]);
  });

  it('AC-EZD-1714-4 a trialing company sees the notice, Generate is disabled and nothing is sent', async () => {
    const r = creditRoutes({ credits: { mode: 'trial' }, extraCount: 0, extraUsd: 0 });
    const setup = setupPhoto();
    const g = createGenerate({
      projectId: 'p1',
      setup,
      data: stubData(null),
      fetchImpl: r.fetchImpl,
    });
    await g.loadTiers();
    const out = html(<GenerateButton setup={setup} generate={g} />);
    expect(out).toContain(
      'Renders aren&#x27;t included in the free trial. They start when your paid plan begins.',
    );
    expect(out).toMatch(/<button[^>]*disabled=""[^>]*data-testid="render-generate"/);
    await g.run();
    expect(g.get().result).toEqual({ status: 'trial' });
    expect(r.calls).toEqual([]);
  });
});
