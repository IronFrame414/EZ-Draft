// EZD-3137 (AC-EZD-3137-2 "the glTF and materials file are uploaded before the job is queued"; AC-EZD-3137-3 "a member
// without the permission to run renders is refused"; 2.5D build spec "Flow of one render" step 2): the renders route's
// bundle render. Start with bundle: true signs each render's bundle/model.glb and bundle/materials.json in its own
// folder; queue with bundle: true records each render's bundle before it is queued, and a render whose files are not
// both uploaded is refused 409 render_bundle_missing and not queued.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/permissions')>()),
  requireApiPermission: vi.fn(),
}));
const TENANT = '66666666-6666-4666-8666-666666666666';
vi.mock('../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          in: async (_c: string, ids: string[]) => ({
            data: ids.map((id) => ({ id, tenant_id: TENANT, tier: 'standard', design_option_id: null })),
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
vi.mock('../../../../../server/renders/allowance', () => ({
  loadAllowanceLeft: vi.fn(async () => null),
}));
vi.mock('../../../../../server/renders/credits', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/renders/credits')>()),
  loadRenderCredits: vi.fn(async () => ({ mode: 'none' })),
  quoteRenderCredits: vi.fn(async () => ({ mode: 'none' })),
  assignRenderCredits: vi.fn(async () => ({ ok: true, extraUsd: 0 })),
}));
vi.mock('../../../../../server/renders/renders', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/renders/renders')>()),
  requestRenders: vi.fn(),
  queueRender: vi.fn(),
  setRenderMask: vi.fn(),
  setRenderBundle: vi.fn(),
  // EZD-3138: the queue step checks each bundle render's scene.json first (its own tests: scene.route.test.ts).
  renderSceneValid: vi.fn(async () => true),
}));

import type { PermissionKey } from '../../../../../lib/permissions/catalog';
import { requireApiPermission } from '../../../../../server/permissions';
import {
  queueRender,
  requestRenders,
  setRenderBundle,
} from '../../../../../server/renders/renders';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const U = '33333333-3333-4333-8333-333333333333';
const V = '44444444-4444-4444-8444-444444444444';
const R1 = '77777777-7777-4777-8777-777777777777';
const PHOTO = '99999999-9999-4999-8999-999999999999';
const guard = vi.mocked(requireApiPermission);

function permitted(keys: PermissionKey[]) {
  return {
    session: { appUserId: U },
    ctx: { permissions: new Set(keys), scope: 'all', listedProjectIds: new Set() },
  } as never;
}

const post = (body: unknown) =>
  POST(
    new Request(`http://localhost/api/projects/${P}/renders`, { method: 'POST', body: JSON.stringify(body) }),
    { params: Promise.resolve({ id: P }) },
  );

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
  guide: false,
  mask: false,
  bundle: true,
};

const signed = (path: string) => ({ bucket: 'renders', path, token: 'tok', url: 'https://storage.test/upload' });

describe('EZD-3137 renders route: bundle render', () => {
  afterEach(() => vi.clearAllMocks());

  it('start with bundle signs the three bundle files in the render\'s own folder', async () => {
    vi.mocked(requestRenders).mockResolvedValue({
      ok: true,
      renders: [{ ok: true, renderId: R1, jobId: null, renderNo: 4, modelVersionId: 'mv' }],
    });
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    const res = await post(START);
    expect(res.status).toBe(201);
    expect(vi.mocked(requestRenders).mock.calls[0]?.[1]).toMatchObject({ queue: false, cameraViewId: V });
    expect(((await res.json()) as { renders: unknown[] }).renders).toEqual([
      {
        id: R1,
        renderNo: 4,
        bundleUpload: {
          gltf: signed(`${TENANT}/${P}/${R1}/bundle/model.glb`),
          materials: signed(`${TENANT}/${P}/${R1}/bundle/materials.json`),
          scene: signed(`${TENANT}/${P}/${R1}/bundle/scene.json`),
        },
      },
    ]);
  });

  it('a bundle render of a site photo is refused before any write', async () => {
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    const res = await post({ ...START, cameraViewId: null, sitePhotoId: PHOTO });
    expect(res.status).toBe(400);
    expect(requestRenders).not.toHaveBeenCalled();
  });

  it('start refuses inputs carrying the bundle keys before any write', async () => {
    for (const inputs of [{ renderKind: 'bundle' }, { bundle: { gltf: 'g', materials: 'm' } }]) {
      guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
      expect((await post({ ...START, inputs })).status).toBe(400);
    }
    expect(requestRenders).not.toHaveBeenCalled();
  });

  it('a member without the permission to run renders is refused', async () => {
    guard.mockResolvedValueOnce(permitted(['run_fast_renders']));
    const res = await post(START);
    expect(res.status).toBe(403);
    expect(requestRenders).not.toHaveBeenCalled();
  });

  it('queue with bundle records the bundle, then queues', async () => {
    const order: string[] = [];
    vi.mocked(setRenderBundle).mockImplementation(async (_c, id) => {
      order.push(`bundle:${id}`);
      return { ok: true, renderId: id, gltf: 'g', materials: 'm', scene: 's', quality: 'final' };
    });
    vi.mocked(queueRender).mockImplementation(async (_c, id) => {
      order.push(`queue:${id}`);
      return { ok: true, renderId: id, jobId: 'job-1' };
    });
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    const res = await post({ step: 'queue', renderIds: [R1], mask: false, bundle: true, quality: 'final' });
    expect(res.status).toBe(202);
    expect(order).toEqual([`bundle:${R1}`, `queue:${R1}`]);
  });

  it('a render whose bundle files are not both uploaded is refused 409 and not queued', async () => {
    vi.mocked(setRenderBundle).mockResolvedValue({ ok: false, code: 'render_bundle_missing' });
    guard.mockResolvedValueOnce(permitted(['run_standard_renders']));
    const res = await post({ step: 'queue', renderIds: [R1], mask: false, bundle: true, quality: 'final' });
    expect(res.status).toBe(409);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('render_bundle_missing');
    expect(queueRender).not.toHaveBeenCalled();
  });
});
