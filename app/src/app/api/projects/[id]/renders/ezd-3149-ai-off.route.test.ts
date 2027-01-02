// EZD-3149 (AC-EZD-3149-1 "With the switch off, a request or a retry for an AI render is refused with a code and stores
// no render row ... and nothing is charged"; AC-EZD-3149-2 "the Settings Render models page ... answers not found";
// server/renders/ai-switch.ts). The routes with AI client renders off: start and queue without bundle, Redo, Retry,
// Regenerate and Fix of a non-bundle render answer 409 ai_renders_off before any credit is quoted or decided and before
// any render is made or queued; a bundle render's press, Redo and Retry go through. GET sends no tier price, no credits
// per card and no dollar allowance. Settings > Render models' route answers 404. With the switch on, the same calls
// reach the AI path again (the existing route tests run with it on).
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/permissions')>()),
  requireApiPermission: vi.fn(),
}));
const TENANT = '66666666-6666-4666-8666-666666666666';
// The render rows the session client answers (one by id, or the listed ones).
const rows = vi.hoisted(() => ({ one: null as null | Record<string, unknown> }));
vi.mock('../../../../../server/auth/supabase-server', () => {
  const chain: Record<string, unknown> = {};
  chain.select = () => chain;
  chain.eq = () => chain;
  chain.in = async () => ({ data: [], error: null });
  chain.maybeSingle = async () => ({ data: rows.one, error: null });
  return { createSessionClient: () => ({ from: () => chain }) };
});
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/events', () => ({ emit: vi.fn(async () => ({})) }));
vi.mock('../../../../../server/renders/tier-estimate', () => ({
  loadTierCards: vi.fn(async (_c: unknown, o: { costs: boolean }) => [
    {
      tier: 'standard',
      provider: 'stub',
      modelId: 'stub-image',
      hasModel: true,
      outputSize: null,
      ...(o.costs ? { costUsd: 0.06 } : {}),
    },
  ]),
}));
vi.mock('../../../../../server/renders/allowance', () => ({
  loadAllowanceLeft: vi.fn(async () => 42.5),
}));
vi.mock('../../../../../server/renders/credits', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/renders/credits')>()),
  loadRenderCredits: vi.fn(async () => ({ mode: 'none' })),
  quoteRenderCredits: vi.fn(async () => ({ mode: 'none' })),
  assignRenderCredits: vi.fn(async () => ({ ok: true, extraUsd: 0 })),
}));
vi.mock('../../../../../server/renders/worker', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/renders/worker')>()),
  loadWorkerOffline: vi.fn(async () => false),
  loadWorkerWaiting: vi.fn(async () => false),
}));
vi.mock('../../../../../server/renders/renders', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/renders/renders')>()),
  requestRenders: vi.fn(async () => ({ ok: true, renders: [] })),
  requestRender: vi.fn(),
  queueRender: vi.fn(),
  setRenderMask: vi.fn(),
  setRenderBundle: vi.fn(),
  retryRender: vi.fn(async () => ({ ok: true, renderId: R1, jobId: J1 })),
}));
vi.mock('../../../../../server/render-settings/render-settings', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/render-settings/render-settings')>()),
  loadRenderModelsSettings: vi.fn(async () => ({ tiers: [] })),
  saveRenderModelsSettings: vi.fn(),
}));

import type { PermissionKey } from '../../../../../lib/permissions/catalog';
import { requireApiPermission } from '../../../../../server/permissions';
import { loadAllowanceLeft } from '../../../../../server/renders/allowance';
import {
  assignRenderCredits,
  loadRenderCredits,
  quoteRenderCredits,
} from '../../../../../server/renders/credits';
import {
  queueRender,
  requestRender,
  requestRenders,
  retryRender,
} from '../../../../../server/renders/renders';
import { loadTierCards } from '../../../../../server/renders/tier-estimate';
import { GET as modelsGet, PATCH as modelsPatch } from '../../../settings/render-models/route';
import { POST as regeneratePost } from './[renderId]/regenerate/route';
import { POST as retryPost } from './[renderId]/retry/route';
import { GET, POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const U = '33333333-3333-4333-8333-333333333333';
const V = '44444444-4444-4444-8444-444444444444';
const R1 = '77777777-7777-4777-8777-777777777777';
const J1 = '99999999-9999-4999-8999-999999999999';
const guard = vi.mocked(requireApiPermission);

const ALL: PermissionKey[] = [
  'view_projects',
  'run_fast_renders',
  'run_standard_renders',
  'run_photoreal_renders',
  'see_company_costs',
  'settings_render_models',
];

function permitted(keys: PermissionKey[] = ALL) {
  return {
    session: { appUserId: U },
    ctx: { permissions: new Set(keys), scope: 'all', listedProjectIds: new Set() },
  } as never;
}

const post = (body: unknown) =>
  POST(new Request(`http://localhost/api/projects/${P}/renders`, { method: 'POST', body: JSON.stringify(body) }), {
    params: Promise.resolve({ id: P }),
  });
const onRender = { params: Promise.resolve({ id: P, renderId: R1 }) };

const START = {
  step: 'start',
  tier: 'standard',
  count: 1,
  cameraViewId: V,
  sitePhotoId: null,
  designOptionId: null,
  style: 'Golden',
  instructions: null,
  inputs: {},
  guide: true,
  mask: false,
};

const AI_ROW = { id: R1, tenant_id: TENANT, project_id: P, tier: 'standard', status: 'failed', inputs: {} };
const BUNDLE_ROW = { ...AI_ROW, inputs: { renderKind: 'bundle' } };

async function refused(res: Response): Promise<void> {
  expect(res.status).toBe(409);
  expect(res.headers.get('cache-control')).toBe('no-store');
  expect(await res.json()).toEqual({ error: { code: 'ai_renders_off', message_key: 'error.invalid_input' } });
}

function nothingMadeOrCharged(): void {
  expect(quoteRenderCredits).not.toHaveBeenCalled();
  expect(assignRenderCredits).not.toHaveBeenCalled();
  expect(requestRenders).not.toHaveBeenCalled();
  expect(requestRender).not.toHaveBeenCalled();
  expect(queueRender).not.toHaveBeenCalled();
  expect(retryRender).not.toHaveBeenCalled();
}

afterEach(() => {
  vi.unstubAllEnvs();
  vi.clearAllMocks();
  rows.one = null;
});

describe('EZD-3149 render routes with AI client renders off', () => {
  it('AC-EZD-3149-1 start without bundle is refused: no credit quoted, no render made', async () => {
    vi.stubEnv('AI_CLIENT_RENDERS', '');
    guard.mockResolvedValue(permitted());
    await refused(await post(START));
    nothingMadeOrCharged();
  });

  it('AC-EZD-3149-1 queue without bundle is refused: nothing decided or queued', async () => {
    vi.stubEnv('AI_CLIENT_RENDERS', 'false');
    guard.mockResolvedValue(permitted());
    await refused(await post({ step: 'queue', renderIds: [R1], mask: false }));
    nothingMadeOrCharged();
  });

  it('AC-EZD-3149-1 Redo of a non-bundle render is refused before its credits are quoted', async () => {
    vi.stubEnv('AI_CLIENT_RENDERS', '');
    guard.mockResolvedValue(permitted());
    rows.one = AI_ROW;
    await refused(await post({ step: 'redo', renderId: R1 }));
    nothingMadeOrCharged();
  });

  it('AC-EZD-3149-1 Retry of a non-bundle render is refused and the render stays failed', async () => {
    vi.stubEnv('AI_CLIENT_RENDERS', '');
    guard.mockResolvedValue(permitted());
    rows.one = AI_ROW;
    await refused(await retryPost(new Request('http://localhost/x', { method: 'POST' }), onRender));
    nothingMadeOrCharged();
  });

  it('AC-EZD-3149-1 Regenerate and Fix marked area of a non-bundle render are refused, no render made', async () => {
    vi.stubEnv('AI_CLIENT_RENDERS', '');
    guard.mockResolvedValue(permitted());
    rows.one = { ...AI_ROW, status: 'needs_review' };
    const body = (b: unknown) => new Request('http://localhost/x', { method: 'POST', body: JSON.stringify(b) });
    await refused(await regeneratePost(body({ mode: 'regenerate' }), onRender));
    await refused(await regeneratePost(body({ mode: 'fix', step: 'start', instructions: null }), onRender));
    await refused(await regeneratePost(body({ mode: 'fix', step: 'queue', renderId: R1 }), onRender));
    nothingMadeOrCharged();
  });

  it('a bundle render is not an AI render: its press and Retry go through with the switch off', async () => {
    vi.stubEnv('AI_CLIENT_RENDERS', '');
    guard.mockResolvedValue(permitted());
    const start = await post({ ...START, bundle: true, guide: false });
    expect(start.status).toBe(201);
    expect(requestRenders).toHaveBeenCalledTimes(1);
    rows.one = BUNDLE_ROW;
    const retry = await retryPost(new Request('http://localhost/x', { method: 'POST' }), onRender);
    expect(retry.status).toBe(202);
    expect(retryRender).toHaveBeenCalledWith(expect.anything(), R1);
  });

  it('AC-EZD-3149-2 GET sends the tier cards with no price, no credits per card and no dollar allowance', async () => {
    vi.stubEnv('AI_CLIENT_RENDERS', '');
    guard.mockResolvedValue(permitted());
    const res = await GET(new Request('http://localhost/x'), { params: Promise.resolve({ id: P }) });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { tiers: Record<string, unknown>[]; allowanceLeftUsd?: number };
    expect(body.tiers.map((c) => c.tier)).toEqual(['standard']);
    expect(body.tiers[0]).not.toHaveProperty('costUsd');
    expect(body.tiers[0]).not.toHaveProperty('credits');
    expect(body).not.toHaveProperty('allowanceLeftUsd');
    expect(loadAllowanceLeft).not.toHaveBeenCalled();
    expect(vi.mocked(loadTierCards).mock.calls[0]![1]).toMatchObject({ costs: false });

    // A company on credits: no credits per card either (its month's credits answer stays for the bundle press).
    vi.mocked(loadRenderCredits).mockResolvedValueOnce({ mode: 'trial' } as never);
    const credited = (await (
      await GET(new Request('http://localhost/x'), { params: Promise.resolve({ id: P }) })
    ).json()) as { tiers: Record<string, unknown>[]; credits?: unknown };
    expect(credited.tiers[0]).not.toHaveProperty('credits');
    expect(credited.tiers[0]).not.toHaveProperty('costUsd');
    expect(credited.credits).toEqual({ mode: 'trial' });
  });

  it('with the switch on, GET sends the price and allowance and start reaches the AI path again', async () => {
    vi.stubEnv('AI_CLIENT_RENDERS', 'on');
    guard.mockResolvedValue(permitted());
    const body = (await (
      await GET(new Request('http://localhost/x'), { params: Promise.resolve({ id: P }) })
    ).json()) as { tiers: Record<string, unknown>[]; allowanceLeftUsd?: number };
    expect(body.tiers[0]).toMatchObject({ costUsd: 0.06 });
    expect(body.allowanceLeftUsd).toBe(42.5);
    const res = await post(START);
    expect(res.status).toBe(201);
    expect(quoteRenderCredits).toHaveBeenCalledTimes(1);
    expect(requestRenders).toHaveBeenCalledTimes(1);
  });

  it('AC-EZD-3149-2 Settings > Render models answers not found while off, and opens with it on', async () => {
    vi.stubEnv('AI_CLIENT_RENDERS', '');
    guard.mockResolvedValue(permitted());
    const got = await modelsGet();
    expect(got.status).toBe(404);
    expect(((await got.json()) as { error: { code: string } }).error.code).toBe('not_found');
    const patched = await modelsPatch(
      new Request('http://localhost/api/settings/render-models', { method: 'PATCH', body: '{"tiers":[]}' }),
    );
    expect(patched.status).toBe(404);
    expect(guard).not.toHaveBeenCalled();

    vi.stubEnv('AI_CLIENT_RENDERS', 'on');
    expect((await modelsGet()).status).toBe(200);
  });
});
