// EZD-1110 (board S08Render Renders strip: "Renders", "Render 1 · Daylight" / "Standard · Oct 8" / "Approved",
// "Render 2 · Golden hour" / "Needs review", "Render 3 · in setup"; S08 Controls "Renders list row ... status pill
// (Needs review, Approved, Rejected, Client-ready, Model changed, Outdated, Hidden)"; S08 Controls Quality "~30 s",
// "~2 min", "~6 min"; S08 States "Render pending (queued / running): row shows progress and estimated time", "Render
// failed: row shows error and Retry", "Permission-denied: tiers and actions the user lacks are hidden";
// vault/build/assumptions/EZD-1110.md). The list store against a stub fetch, and the strip's markup.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { createValueStore } from '../../editor/shared/value-store';
import { MessagesProvider } from '../../lib/messages';
import { catalogFor } from '../../server/messages/catalog';
import { chooseAngle, INITIAL_SETUP, type RenderSetupState } from './angle';
import { createGenerate, type Generate } from './generate';
import { RendersList } from './RendersList';
import {
  angleQuery,
  createRendersList,
  type RenderListRow,
  type RendersList as List,
} from './renders-list';
import type { SetupData } from './setup-data';

const html = (node: React.ReactElement) =>
  renderToStaticMarkup(
    <MessagesProvider language="en" messages={catalogFor('office', 'en') as never}>
      {node}
    </MessagesProvider>,
  );

const row = (over: Partial<RenderListRow>): RenderListRow => ({
  id: 'r1',
  renderNo: 1,
  name: null,
  style: 'Daylight',
  tier: 'standard',
  status: 'needs_review',
  modelChanged: false,
  errorText: null,
  createdAt: '2026-10-08T15:00:00Z',
  progress: null,
  thumbUrl: null,
  ...over,
});

type Body = { renders: RenderListRow[]; nextRenderNo: number; retryTiers: string[] };

function stubFetch(bodies: Body[]) {
  const calls: { url: string; method: string }[] = [];
  let i = 0;
  const fetchImpl = (async (url: string, init?: RequestInit) => {
    calls.push({ url, method: init?.method ?? 'GET' });
    if (init?.method === 'POST') return new Response(null, { status: 202 });
    const body = bodies[Math.min(i, bodies.length - 1)]!;
    i += 1;
    return Response.json(body);
  }) as unknown as typeof fetch;
  return { fetchImpl, calls };
}

const idleGenerate = (): Generate =>
  createGenerate({
    projectId: 'p1',
    setup: createValueStore<RenderSetupState>(INITIAL_SETUP),
    data: {} as SetupData,
    fetchImpl: (async () => Response.json({ tiers: [] })) as typeof fetch,
  });

async function loaded(body: Body): Promise<List> {
  const list = createRendersList({ projectId: 'p1', fetchImpl: stubFetch([body]).fetchImpl });
  await list.load(null);
  list.stop();
  return list;
}

const strip = (list: List) =>
  html(
    <RendersList
      setup={createValueStore<RenderSetupState>(INITIAL_SETUP)}
      list={list}
      generate={idleGenerate()}
    />,
  );

describe('EZD-1110 Renders list', () => {
  it('reads the list of the chosen angle: a saved view, a site photo, an unsaved camera, or all', async () => {
    expect(angleQuery(null)).toBe('');
    expect(angleQuery({ kind: 'view', cameraViewId: 'v1', name: 'Kitchen' })).toBe(
      '?cameraViewId=v1',
    );
    expect(
      angleQuery({
        kind: 'photo',
        sitePhotoId: 's1',
        name: 'IMG',
        displayUrl: null,
        createdAt: null,
      }),
    ).toBe('?sitePhotoId=s1');
    const setup = chooseAngle(INITIAL_SETUP, {
      kind: 'camera',
      source: 'model',
      camera: { position: [0, 0, 0], target: [1, 0, 0], fov: 60 } as never,
    });
    expect(angleQuery(setup.angle)).toBe('?angle=camera');

    const { fetchImpl, calls } = stubFetch([{ renders: [], nextRenderNo: 1, retryTiers: [] }]);
    const list = createRendersList({ projectId: 'p1', fetchImpl });
    await list.load({ kind: 'view', cameraViewId: 'v1', name: 'Kitchen' });
    list.stop();
    expect(calls).toEqual([
      { url: '/api/projects/p1/renders/list?cameraViewId=v1', method: 'GET' },
    ]);
  });

  it('board S08Render: each row shows its name, tier and date and its status pill, then "Render N · in setup"', async () => {
    const list = await loaded({
      renders: [
        row({ id: 'r2', renderNo: 2, style: 'Golden hour', createdAt: '2026-10-10T15:00:00Z' }),
        row({ id: 'r1', renderNo: 1, status: 'approved' }),
      ],
      nextRenderNo: 3,
      retryTiers: ['standard'],
    });
    const out = strip(list);
    expect(out).toContain('Renders');
    expect(out).toContain('Render 2 · Golden hour');
    expect(out).toContain('Standard · Oct 10');
    expect(out).toContain('Needs review');
    expect(out).toContain('Render 1 · Daylight');
    expect(out).toContain('Standard · Oct 8');
    expect(out).toContain('Approved');
    expect(out).toContain('Render 3 · in setup');
  });

  it('S08 Controls: the pill reads each status', async () => {
    const statuses = [
      ['rejected', 'Rejected'],
      ['client_ready', 'Client-ready'],
      ['outdated', 'Outdated'],
      ['hidden', 'Hidden'],
    ] as const;
    const list = await loaded({
      renders: statuses.map(([status], i) => row({ id: `r${i}`, renderNo: i + 1, status })),
      nextRenderNo: 5,
      retryTiers: [],
    });
    const out = strip(list);
    for (const [, label] of statuses) expect(out).toContain(`>${label}<`);
    const changed = await loaded({
      renders: [row({ status: 'approved', modelChanged: true })],
      nextRenderNo: 2,
      retryTiers: [],
    });
    expect(strip(changed)).toContain('Model changed');
  });

  it('S08 States: a pending or running row shows its progress and the tier time', async () => {
    const list = await loaded({
      renders: [
        row({ id: 'a', renderNo: 2, tier: 'photoreal', status: 'running', progress: 70 }),
        row({ id: 'b', renderNo: 1, tier: 'fast', status: 'pending', progress: 0 }),
      ],
      nextRenderNo: 3,
      retryTiers: [],
    });
    const out = strip(list);
    expect(out).toContain('Rendering 70% · ~6 min');
    expect(out).toContain('Queued · ~30 s');
  });

  it('S08 States: a failed row shows the error and Retry, only for a tier the viewer may run', async () => {
    const list = await loaded({
      renders: [
        row({
          id: 'a',
          renderNo: 2,
          tier: 'standard',
          status: 'failed',
          errorText: 'handler_failed',
        }),
        row({
          id: 'b',
          renderNo: 1,
          tier: 'photoreal',
          status: 'failed',
          errorText: 'handler_failed',
        }),
      ],
      nextRenderNo: 3,
      retryTiers: ['standard'],
    });
    const out = strip(list);
    expect(out).toContain('Failed');
    expect(out).toContain('Didn&#x27;t finish. Not charged.');
    expect(out.match(/data-testid="render-retry"/g)).toHaveLength(1);
  });

  it('Retry posts to the render and reads the list again', async () => {
    const { fetchImpl, calls } = stubFetch([
      {
        renders: [row({ id: 'r9', status: 'failed', errorText: 'handler_failed' })],
        nextRenderNo: 2,
        retryTiers: ['standard'],
      },
      {
        renders: [row({ id: 'r9', status: 'needs_review' })],
        nextRenderNo: 2,
        retryTiers: ['standard'],
      },
    ]);
    const list = createRendersList({ projectId: 'p1', fetchImpl });
    await list.load(null);
    await list.retry('r9');
    list.stop();
    expect(calls.map((c) => [c.method, c.url])).toEqual([
      ['GET', '/api/projects/p1/renders/list'],
      ['POST', '/api/projects/p1/renders/r9/retry'],
      ['GET', '/api/projects/p1/renders/list'],
    ]);
    expect(list.get().rows[0]!.status).toBe('needs_review');
    expect(list.get().retryFailed).toBeNull();
  });

  it('AC-EZD-1714-2, -4 a Retry refused for credits says why: an extra points to Render setup, a trial shows the notice', async () => {
    const body: Body = {
      renders: [row({ id: 'r9', status: 'failed', errorText: 'handler_failed' })],
      nextRenderNo: 2,
      retryTiers: ['standard'],
    };
    const refusing = (status: number, code: string) =>
      (async (_url: string, init?: RequestInit) =>
        init?.method === 'POST'
          ? Response.json({ error: { code, message_key: 'x' } }, { status })
          : Response.json(body)) as unknown as typeof fetch;

    const extra = createRendersList({
      projectId: 'p1',
      fetchImpl: refusing(409, 'render_extra_confirm'),
    });
    await extra.load(null);
    await extra.retry('r9');
    extra.stop();
    expect(extra.get()).toMatchObject({ retryFailed: 'r9', retryRefusal: 'render_extra_confirm' });
    const extraOut = strip(extra);
    expect(extraOut).toContain(
      'This render is extra. Start it from Render setup to confirm the charge.',
    );
    expect(extraOut).not.toContain('Couldn&#x27;t retry. Try again.');

    const trial = createRendersList({ projectId: 'p1', fetchImpl: refusing(403, 'render_trial') });
    await trial.load(null);
    await trial.retry('r9');
    trial.stop();
    expect(trial.get().retryRefusal).toBe('render_trial');
    expect(strip(trial)).toContain('Renders aren&#x27;t included in the free trial.');

    // Any other refusal keeps the generic message.
    const other = createRendersList({ projectId: 'p1', fetchImpl: refusing(409, 'render_not_failed') });
    await other.load(null);
    await other.retry('r9');
    other.stop();
    expect(other.get()).toMatchObject({ retryFailed: 'r9', retryRefusal: null });
    expect(strip(other)).toContain('Couldn&#x27;t retry. Try again.');
  });

  it('S08 States: while a row runs the list is read again, and stops once none does', async () => {
    vi.useFakeTimers();
    try {
      const { fetchImpl, calls } = stubFetch([
        { renders: [row({ status: 'running', progress: 10 })], nextRenderNo: 2, retryTiers: [] },
        { renders: [row({ status: 'needs_review' })], nextRenderNo: 2, retryTiers: [] },
      ]);
      const list = createRendersList({ projectId: 'p1', fetchImpl, pollMs: 1000 });
      await list.load(null);
      expect(calls).toHaveLength(1);
      await vi.advanceTimersByTimeAsync(1000);
      expect(calls).toHaveLength(2);
      expect(list.get().rows[0]!.status).toBe('needs_review');
      await vi.advanceTimersByTimeAsync(5000);
      expect(calls).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('a list that cannot be read says so', async () => {
    const list = createRendersList({
      projectId: 'p1',
      fetchImpl: (async () => new Response(null, { status: 500 })) as unknown as typeof fetch,
    });
    await list.load(null);
    expect(list.get().status).toBe('failed');
    expect(strip(list)).toContain('Couldn&#x27;t load renders.');
  });
});

// EZD-1111 (S08b Entry points "Renders list row on Render setup (08)"): each row's name opens its Render view.
describe('EZD-1111 Renders list row opens the Render view', () => {
  it("the row's name links to /projects/<project>/renders/<render>", async () => {
    const list = await loaded({
      renders: [row({ id: 'r9', renderNo: 2, style: 'Daylight' })],
      nextRenderNo: 3,
      retryTiers: [],
    });
    expect(list.viewHref('r9')).toBe('/projects/p1/renders/r9');
    const out = strip(list);
    expect(out).toMatch(/<a[^>]*href="\/projects\/p1\/renders\/r9"[^>]*>Render 2 · Daylight<\/a>/);
  });
});

// EZD-3143 (2.5D build spec "Flow of one render" steps 3 to 6: statuses Queued, Rendering, Done; "A failure retries
// once, then shows Failed with the error"; AC-EZD-3143-4 "The four words shown are exactly Queued, Rendering, Done and
// Failed"). A bundle render's pill, and its failed row's line.
describe('EZD-3143 a bundle render in the Renders list', () => {
  const pills = (out: string) =>
    [...out.matchAll(/data-testid="render-pill"[^>]*>([^<]*)</g)].map((m) => m[1]);

  it('AC-EZD-3143-4 the pill reads exactly Queued, Rendering, Done and Failed', async () => {
    const list = await loaded({
      renders: [
        row({ id: 'a', renderNo: 4, status: 'pending', progress: 0, bundle: true }),
        row({ id: 'b', renderNo: 3, status: 'running', progress: 40, bundle: true }),
        row({ id: 'c', renderNo: 2, status: 'needs_review', bundle: true }),
        row({ id: 'd', renderNo: 1, status: 'failed', errorText: 'runner_failed', bundle: true }),
      ],
      nextRenderNo: 5,
      retryTiers: [],
    });
    expect(pills(strip(list))).toEqual(['Queued', 'Rendering', 'Done', 'Failed']);
  });

  it('the approval flow after Done keeps its words', async () => {
    const list = await loaded({
      renders: [
        row({ id: 'a', renderNo: 2, status: 'approved', bundle: true }),
        row({ id: 'b', renderNo: 1, status: 'client_ready', bundle: true }),
      ],
      nextRenderNo: 3,
      retryTiers: [],
    });
    expect(pills(strip(list))).toEqual(['Approved', 'Client-ready']);
  });

  it('AC-EZD-3143-1 a failed bundle row shows the message for its code; an unknown code a plain one', async () => {
    const cases = [
      ['runner_failed', 'Blender stopped before the image was finished.'],
      ['bundle_download_failed', 'The render files couldn&#x27;t be downloaded.'],
      ['bundle_image_path_invalid', 'A selection image couldn&#x27;t be used.'],
      ['upload_failed', 'The finished image couldn&#x27;t be saved.'],
      ['lease_expired', 'The render worker stopped responding.'],
      ['handler_failed', 'The render didn&#x27;t finish.'],
    ] as const;
    for (const [code, message] of cases) {
      const list = await loaded({
        renders: [row({ status: 'failed', errorText: code, bundle: true })],
        nextRenderNo: 2,
        retryTiers: [],
      });
      const out = strip(list);
      expect(out, code).toContain(message);
      expect(out, code).not.toContain('Not charged');
    }
  });

  it('an AI render keeps its pills with the tier time and progress', async () => {
    const list = await loaded({
      renders: [
        row({ id: 'a', renderNo: 2, tier: 'photoreal', status: 'running', progress: 70 }),
        row({ id: 'b', renderNo: 1, status: 'needs_review' }),
      ],
      nextRenderNo: 3,
      retryTiers: [],
    });
    expect(pills(strip(list))).toEqual(['Rendering 70% · ~6 min', 'Needs review']);
  });

  // EZD-3146 (2.5D build spec "Image rules": "A render from an older version is marked Out of date").
  it('EZD-3146 a row whose model was edited after it was requested shows "Out of date", whatever its status', async () => {
    for (const status of ['needs_review', 'approved', 'client_ready'] as const) {
      const list = await loaded({
        renders: [row({ status, outOfDate: true })],
        nextRenderNo: 2,
        retryTiers: [],
      });
      const out = strip(list);
      expect(out, status).toMatch(/data-testid="render-out-of-date"[^>]*>Out of date</);
    }
    const fresh = await loaded({ renders: [row({ outOfDate: false })], nextRenderNo: 2, retryTiers: [] });
    expect(strip(fresh)).not.toContain('render-out-of-date');
    expect(strip(fresh)).not.toContain('Out of date');
  });
});
