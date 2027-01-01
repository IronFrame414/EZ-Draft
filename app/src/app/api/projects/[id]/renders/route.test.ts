// EZD-1109 (AC-EZD-1109-1 "Without Run photoreal renders the Photoreal card is absent"; AC-EZD-1109-2 "... queues one
// render whose inputs hold all four directions' data"; S08 Permissions "Generate with <tier>: Run <tier> renders",
// "Controls a user lacks permission for are hidden"; Decision 10 no edit lock; vault/build/assumptions/EZD-1109.md
// Settled "Dollars without See company costs"): the tiers read sends only the tiers the viewer may run, with prices
// only with See company costs; start needs the tier's own switch and makes the renders unqueued with signed uploads;
// queue sets the mask, queues each render and writes render.requested.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/permissions')>()),
  requireApiPermission: vi.fn(),
}));
const TENANT = '66666666-6666-4666-8666-666666666666';
// EZD-1118: the design option of each render made for one (Render A/B/C); a render not listed has none.
const OPTION_OF: Record<string, string> = {
  'a1111111-1111-4111-8111-111111111111': 'aaaaaaaa-0000-4000-8000-00000000000a',
  'b1111111-1111-4111-8111-111111111111': 'bbbbbbbb-0000-4000-8000-00000000000b',
  'c1111111-1111-4111-8111-111111111111': 'cccccccc-0000-4000-8000-00000000000c',
};
// Renders of another project than the URL's (queue_render checks company and scope only).
const ELSEWHERE = '88888888-8888-4888-8888-888888888888';
vi.mock('../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          in: async (_c: string, ids: string[]) => ({
            data: ids
              .filter((id) => id !== ELSEWHERE)
              .map((id) => ({
                id,
                tenant_id: TENANT,
                tier: 'standard',
                design_option_id: OPTION_OF[id] ?? null,
              })),
            error: null,
          }),
        }),
      }),
    }),
  }),
}));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/events', () => ({ emit: vi.fn(async () => ({})) }));
vi.mock('../../../../../server/storage/objects', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/storage/objects')>()),
  createSignedUpload: vi.fn(async (_c: unknown, t: { bucket: string; path: string }) => ({
    ...t,
    token: 'tok',
    url: 'https://storage.test/upload',
  })),
}));
vi.mock('../../../../../server/renders/tier-estimate', () => ({ loadTierCards: vi.fn() }));
// EZD-1117: the allowance balance read (server/renders/allowance.ts) is stubbed like the tiers read.
vi.mock('../../../../../server/renders/allowance', () => ({
  loadAllowanceLeft: vi.fn(async () => null),
}));
// EZD-1714: the render credit reads and decision (server/renders/credits.ts); a company not on credits by default.
vi.mock('../../../../../server/renders/credits', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/renders/credits')>()),
  loadRenderCredits: vi.fn(async () => ({ mode: 'none' })),
  quoteRenderCredits: vi.fn(async () => ({ mode: 'none' })),
  assignRenderCredits: vi.fn(async () => ({ ok: true, extraUsd: 0 })),
}));
// EZD-3144: the Render screen's notes (server/renders/worker.ts), stubbed; no by default.
vi.mock('../../../../../server/renders/worker', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/renders/worker')>()),
  loadWorkerOffline: vi.fn(async () => false),
  loadWorkerWaiting: vi.fn(async () => false),
}));
vi.mock('../../../../../server/renders/renders', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/renders/renders')>()),
  requestRenders: vi.fn(),
  queueRender: vi.fn(),
  setRenderMask: vi.fn(),
}));

import type { PermissionKey } from '../../../../../lib/permissions/catalog';
import { emit } from '../../../../../server/events';
import { requireApiPermission } from '../../../../../server/permissions';
import { loadAllowanceLeft } from '../../../../../server/renders/allowance';
import {
  assignRenderCredits,
  loadRenderCredits,
  quoteRenderCredits,
} from '../../../../../server/renders/credits';
import { queueRender, requestRenders, setRenderMask } from '../../../../../server/renders/renders';
import { loadTierCards } from '../../../../../server/renders/tier-estimate';
import { loadWorkerOffline, loadWorkerWaiting } from '../../../../../server/renders/worker';
import { createSignedUpload } from '../../../../../server/storage/objects';
import { GET, POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const Q = '55555555-5555-4555-8555-555555555555';
const U = '33333333-3333-4333-8333-333333333333';
const V = '44444444-4444-4444-8444-444444444444';
const R1 = '77777777-7777-4777-8777-777777777777';
const guard = vi.mocked(requireApiPermission);

function permitted(keys: PermissionKey[], listed?: string[]) {
  return {
    session: { appUserId: U },
    ctx: {
      permissions: new Set(keys),
      scope: listed ? 'listed' : 'all',
      listedProjectIds: new Set(listed ?? []),
    },
  } as never;
}

const post = (body: unknown, id = P) =>
  POST(
    new Request(`http://localhost/api/projects/${id}/renders`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
    {
      params: Promise.resolve({ id }),
    },
  );
const get = (id = P) =>
  GET(new Request(`http://localhost/api/projects/${id}/renders`), {
    params: Promise.resolve({ id }),
  });

const INPUTS = {
  style: 'Golden',
  instructions: 'warm afternoon light',
  direct: {
    fromModel: true,
    taps: [
      {
        at: [1, 2],
        frame: { width: 4, height: 3 },
        objectId: null,
        surface: null,
        point: null,
        finish: { catalogItemId: 'c', name: 'Quartz' },
      },
    ],
    instruction: 'warm afternoon light',
    mask: {
      frame: { width: 4, height: 3 },
      strokes: [{ mode: 'paint', size: 2, points: [[1, 1]] }],
    },
  },
};
const START = {
  step: 'start',
  tier: 'standard',
  count: 1,
  cameraViewId: V,
  sitePhotoId: null,
  designOptionId: null,
  style: 'Golden',
  instructions: 'warm afternoon light',
  inputs: INPUTS,
  guide: true,
  mask: true,
};

describe('EZD-1109 renders route', () => {
  afterEach(() => vi.clearAllMocks());

  it('AC-EZD-1109-1 GET reads only the tiers the viewer may run, prices only with See company costs', async () => {
    vi.mocked(loadTierCards).mockResolvedValue([]);
    guard.mockResolvedValueOnce(
      permitted(['view_projects', 'run_fast_renders', 'run_standard_renders']),
    );
    const res = await get();
    expect(guard).toHaveBeenCalledWith('view_projects');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const opts = vi.mocked(loadTierCards).mock.calls[0]?.[1];
    expect(opts?.costs).toBe(false);
    expect(opts?.canRun('fast')).toBe(true);
    expect(opts?.canRun('standard')).toBe(true);
    expect(opts?.canRun('photoreal')).toBe(false);

    guard.mockResolvedValueOnce(
      permitted(['view_projects', 'run_photoreal_renders', 'see_company_costs'], [Q]),
    );
    await get(Q);
    const second = vi.mocked(loadTierCards).mock.calls[1]?.[1];
    expect(second?.costs).toBe(true);
    expect(second?.canRun('photoreal')).toBe(true);
  });

  // EZD-1117 (board S08 "Allowance left $42.50 · auto-refills"; 13b R2: allowance dollars are See company costs).
  it('GET sends allowanceLeftUsd only with See company costs, null when no allowance is set', async () => {
    vi.mocked(loadTierCards).mockResolvedValue([]);
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_fast_renders']));
    const plain = (await (await get()).json()) as Record<string, unknown>;
    expect(plain).toEqual({ tiers: [] });
    expect(loadAllowanceLeft).not.toHaveBeenCalled();

    vi.mocked(loadAllowanceLeft).mockResolvedValueOnce(42.5);
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_fast_renders', 'see_company_costs']));
    expect(await (await get()).json()).toEqual({ tiers: [], allowanceLeftUsd: 42.5 });

    vi.mocked(loadAllowanceLeft).mockResolvedValueOnce(null);
    guard.mockResolvedValueOnce(permitted(['view_projects', 'see_company_costs']));
    expect(await (await get()).json()).toEqual({ tiers: [], allowanceLeftUsd: null });
  });

  // EZD-3144 AC-EZD-3144-3: workerWaiting for this project, beside workerOffline; each key only when true.
  it('GET sends workerWaiting: true for the URL project when its bundle render waits for a worker', async () => {
    vi.mocked(loadTierCards).mockResolvedValue([]);
    guard.mockResolvedValueOnce(permitted(['view_projects']));
    vi.mocked(loadWorkerWaiting).mockResolvedValueOnce(true);
    vi.mocked(loadWorkerOffline).mockResolvedValueOnce(true);
    expect(await (await get()).json()).toEqual({ tiers: [], workerOffline: true, workerWaiting: true });
    expect(vi.mocked(loadWorkerWaiting).mock.calls[0]?.[1]).toBe(P);

    guard.mockResolvedValueOnce(permitted(['view_projects']));
    expect(await (await get()).json()).toEqual({ tiers: [] });
  });

  it("GET outside the viewer's listed projects and a malformed id are 404 (the project is not shown)", async () => {
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_fast_renders'], [Q]));
    expect((await get(P)).status).toBe(404);
    guard.mockResolvedValueOnce(permitted(['view_projects']));
    expect((await get('nope')).status).toBe(404);
    expect(loadTierCards).not.toHaveBeenCalled();
  });

  it("start needs the tier's own switch: Run fast renders cannot start a Photoreal render", async () => {
    guard.mockResolvedValueOnce(permitted(['run_fast_renders']));
    const res = await post({ ...START, tier: 'photoreal' });
    expect(res.status).toBe(403);
    expect(requestRenders).not.toHaveBeenCalled();
  });

  it('start checks the body before any write', async () => {
    for (const bad of [
      { ...START, count: 5 },
      { ...START, count: 0 },
      { ...START, tier: 'ultra' },
      { ...START, cameraViewId: V, sitePhotoId: V },
      { ...START, extra: 1 },
      { ...START, inputs: [] },
    ]) {
      guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
      expect((await post(bad)).status).toBe(400);
    }
    expect(requestRenders).not.toHaveBeenCalled();
  });

  it('AC-EZD-1109-2 start makes the render unqueued with all four directions in its inputs and signs its uploads', async () => {
    vi.mocked(requestRenders).mockResolvedValue({
      ok: true,
      renders: [{ ok: true, renderId: R1, jobId: null, renderNo: 3, modelVersionId: 'mv' }],
    });
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    const res = await post(START);
    expect(res.status).toBe(201);
    const [, req, count] = vi.mocked(requestRenders).mock.calls[0] ?? [];
    expect(count).toBe(1);
    expect(req).toEqual({
      projectId: P,
      tier: 'standard',
      cameraViewId: V,
      sitePhotoId: null,
      designOptionId: null,
      style: 'Golden',
      instructions: 'warm afternoon light',
      inputs: INPUTS,
      queue: false,
    });
    const body = (await res.json()) as { renders: Array<Record<string, unknown>> };
    expect(body.renders).toEqual([
      {
        id: R1,
        renderNo: 3,
        guideUpload: {
          bucket: 'renders',
          path: `${TENANT}/${P}/${R1}/guide.png`,
          token: 'tok',
          url: 'https://storage.test/upload',
        },
        maskUpload: {
          bucket: 'renders',
          path: `${TENANT}/${P}/${R1}/mask.png`,
          token: 'tok',
          url: 'https://storage.test/upload',
        },
      },
    ]);
  });

  it('start with no guide or mask signs no upload; a refused request maps to its status', async () => {
    vi.mocked(requestRenders).mockResolvedValueOnce({
      ok: true,
      renders: [{ ok: true, renderId: R1, jobId: null, renderNo: 1, modelVersionId: 'mv' }],
    });
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    const res = await post({
      ...START,
      cameraViewId: null,
      sitePhotoId: V,
      guide: false,
      mask: false,
    });
    expect(res.status).toBe(201);
    expect(createSignedUpload).not.toHaveBeenCalled();
    expect(await res.json()).toEqual({ renders: [{ id: R1, renderNo: 1 }] });

    vi.mocked(requestRenders).mockResolvedValueOnce({
      ok: false,
      code: 'camera_view_not_found',
      renders: [],
    });
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    expect((await post(START)).status).toBe(404);
    vi.mocked(requestRenders).mockResolvedValueOnce({
      ok: false,
      code: 'permission_denied',
      renders: [],
    });
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    expect((await post(START)).status).toBe(403);
  });

  it('queue sets the mask, queues the render and writes render.requested once', async () => {
    vi.mocked(setRenderMask).mockResolvedValue({ ok: true, renderId: R1, mask: 'x' });
    vi.mocked(queueRender).mockResolvedValue({ ok: true, renderId: R1, jobId: 'job-1' });
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    const res = await post({ step: 'queue', renderIds: [R1], mask: true });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ renders: [{ id: R1, jobId: 'job-1' }] });
    expect(setRenderMask).toHaveBeenCalledWith(expect.anything(), R1);
    expect(queueRender).toHaveBeenCalledWith(expect.anything(), R1);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      'render.requested',
      { renderId: R1, designOptionId: null, tier: 'standard', count: 1 },
      { tenantId: TENANT, projectId: P, actorId: U },
    );
  });

  // EZD-1118 (S07 Events "render.requested (new) per option on Render A/B/C"; Settled "render.requested": "payload
  // render id, option id and tier ... EZD-1118 emits one per option"; Settled "Numbers for tests": three options).
  it('AC-EZD-1118-1 each option\'s queued render writes render.requested with its own option id', async () => {
    const byOption = Object.entries(OPTION_OF);
    expect(byOption).toHaveLength(3);
    vi.mocked(queueRender).mockImplementation(async (_c, renderId) => ({
      ok: true,
      renderId,
      jobId: `job-${renderId}`,
    }));
    for (const [renderId] of byOption) {
      guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
      const res = await post({ step: 'queue', renderIds: [renderId], mask: false });
      expect(res.status).toBe(202);
    }
    expect(emit).toHaveBeenCalledTimes(3);
    byOption.forEach(([renderId, designOptionId], i) => {
      expect(emit).toHaveBeenNthCalledWith(
        i + 1,
        'render.requested',
        { renderId, designOptionId, tier: 'standard', count: 1 },
        { tenantId: TENANT, projectId: P, actorId: U },
      );
    });
  });

  it('queue refuses a render of another project before any write', async () => {
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    const res = await post({ step: 'queue', renderIds: [R1, ELSEWHERE], mask: true });
    expect(res.status).toBe(404);
    expect(setRenderMask).not.toHaveBeenCalled();
    expect(queueRender).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('queue without a mask leaves it; a render already queued is 409 and nothing is written', async () => {
    vi.mocked(queueRender).mockResolvedValueOnce({ ok: false, code: 'render_already_queued' });
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    expect((await post({ step: 'queue', renderIds: [R1], mask: false })).status).toBe(409);
    expect(setRenderMask).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  // EZD-1113 (AC-EZD-1113-2 "Rerun ... creates a new render with previous_render_id set"; S08 Controls "Rerun with
  // tweak | Copies settings into a new setup").
  it('AC-EZD-1113-2 a rerun start passes the render it was copied from as previousRenderId', async () => {
    vi.mocked(requestRenders).mockResolvedValueOnce({
      ok: true,
      renders: [{ ok: true, renderId: R1, jobId: null, renderNo: 4, modelVersionId: 'mv' }],
    });
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    const res = await post({ ...START, previousRenderId: Q });
    expect(res.status).toBe(201);
    expect(vi.mocked(requestRenders).mock.calls[0]?.[1]).toMatchObject({ previousRenderId: Q, queue: false });
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    expect((await post({ ...START, previousRenderId: 'nope' })).status).toBe(400);
    expect(requestRenders).toHaveBeenCalledTimes(1);
  });
  // EZD-1115 (Settled "visible_object_ids at request"): the start passes the objects the angle shows.
  it('a start passes visibleObjectIds; a malformed list is 400', async () => {
    vi.mocked(requestRenders).mockResolvedValueOnce({
      ok: true,
      renders: [{ ok: true, renderId: R1, jobId: null, renderNo: 5, modelVersionId: 'mv' }],
    });
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    expect((await post({ ...START, visibleObjectIds: [Q, V] })).status).toBe(201);
    expect(vi.mocked(requestRenders).mock.calls[0]?.[1]).toMatchObject({ visibleObjectIds: [Q, V] });
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    expect((await post({ ...START, visibleObjectIds: ['nope'] })).status).toBe(400);
    expect(requestRenders).toHaveBeenCalledTimes(1);
  });
});

// EZD-1714 (Q-0372; AC-EZD-1714-2, -4, -5): a company on credits sees credits and no provider price; an extra needs the
// confirm every time; a trialing company cannot start a render.
describe('EZD-1714 renders route credits', () => {
  afterEach(() => vi.clearAllMocks());

  const CREDITS = {
    mode: 'credits',
    granted: 100,
    carriedOver: 0,
    used: 8,
    left: 92,
    held: 0,
    extraCount: 0,
    extraUsd: 0,
  } as const;

  it('AC-EZD-1714-5 GET for a company on credits sends credits per tier and no price or allowance', async () => {
    vi.mocked(loadTierCards).mockResolvedValue([
      { tier: 'fast', hasModel: true, outputSize: '1k', costUsd: 0.03 },
      { tier: 'photoreal', hasModel: true, outputSize: '4k', costUsd: 0.14 },
    ]);
    vi.mocked(loadAllowanceLeft).mockResolvedValueOnce(42.5);
    vi.mocked(loadRenderCredits).mockResolvedValueOnce(CREDITS);
    guard.mockResolvedValueOnce(
      permitted(['view_projects', 'run_fast_renders', 'run_photoreal_renders', 'see_company_costs']),
    );
    const body = (await (await get()).json()) as Record<string, unknown>;
    expect(body).toEqual({
      tiers: [
        { tier: 'fast', hasModel: true, outputSize: '1k', credits: 1 },
        { tier: 'photoreal', hasModel: true, outputSize: '4k', credits: 5 },
      ],
      credits: CREDITS,
    });
  });

  it('AC-EZD-1714-4 GET for Worth Properties sends no credits; a trialing company is refused a start', async () => {
    vi.mocked(loadTierCards).mockResolvedValue([]);
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_standard_renders']));
    expect(await (await get()).json()).toEqual({ tiers: [] });

    vi.mocked(quoteRenderCredits).mockResolvedValueOnce({ mode: 'trial' });
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_standard_renders']));
    const res = await post(START);
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: { code: 'render_trial', message_key: 'office.render_setup.trial' },
    });
    expect(requestRenders).not.toHaveBeenCalled();
  });

  it('AC-EZD-1714-2 an extra start without the confirm is 409 with its dollars and makes nothing; with it, it starts', async () => {
    vi.mocked(quoteRenderCredits).mockResolvedValue({
      mode: 'credits',
      extraCount: 2,
      extraUsd: 4,
      freeRedo: false,
    });
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_standard_renders']));
    const refused = await post({ ...START, count: 2 });
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: { code: 'render_extra_confirm', message_key: 'office.render_setup.extra.refused' },
      extraUsd: 4,
    });
    expect(requestRenders).not.toHaveBeenCalled();

    vi.mocked(requestRenders).mockResolvedValueOnce({
      ok: true,
      renders: [{ ok: true, renderId: R1, renderNo: 3 }],
    } as never);
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_standard_renders']));
    const ok = await post({ ...START, guide: false, mask: false, confirmExtra: true });
    expect(ok.status).toBe(201);
  });

  it('AC-EZD-1714-2 queue decides each render first; an unconfirmed extra is 409 and nothing is queued', async () => {
    vi.mocked(assignRenderCredits).mockResolvedValueOnce({
      ok: false,
      code: 'render_extra_confirm',
      extraUsd: 5,
    });
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_standard_renders']));
    const res = await post({ step: 'queue', renderIds: [R1], mask: false });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { extraUsd: number }).extraUsd).toBe(5);
    expect(vi.mocked(assignRenderCredits).mock.calls[0]?.[1]).toEqual({
      renderIds: [R1],
      confirmExtra: false,
    });
    expect(queueRender).not.toHaveBeenCalled();
  });

  it('AC-EZD-1714-2 a render refused when it is queued (its credits went to another render) is 409 with its dollars', async () => {
    vi.mocked(queueRender).mockRejectedValueOnce({
      code: 'P0001',
      message: 'render_extra_confirm',
      details: '5',
    });
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_standard_renders']));
    const res = await post({ step: 'queue', renderIds: [R1], mask: false });
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: { code: 'render_extra_confirm', message_key: 'office.render_setup.extra.refused' },
      extraUsd: 5,
    });
  });

  it('AC-EZD-1714-2 quote answers what the press would use, with the tier switch', async () => {
    vi.mocked(quoteRenderCredits).mockResolvedValueOnce({
      mode: 'credits',
      extraCount: 1,
      extraUsd: 5,
      freeRedo: false,
    });
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_photoreal_renders']));
    const res = await post({ step: 'quote', tier: 'photoreal', count: 3 });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      quote: { mode: 'credits', extraCount: 1, extraUsd: 5, freeRedo: false },
    });
    expect(vi.mocked(quoteRenderCredits).mock.calls[0]?.[1]).toEqual({ tier: 'photoreal', count: 3 });

    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_fast_renders']));
    expect((await post({ step: 'quote', tier: 'photoreal', count: 1 })).status).toBe(403);
  });
});
