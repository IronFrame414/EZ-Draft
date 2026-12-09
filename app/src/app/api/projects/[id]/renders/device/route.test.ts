// EZD-1105 (AC-EZD-1105-1 "... makes no request to a render provider and saves a render record at cost 0"; 13b R30;
// vault/build/assumptions/EZD-1105.md Settled "Saving the result": "(needs Run photoreal renders) ... The server sets
// tier and cost; the browser never sends them."). The route: Run photoreal renders and project scope; a body naming a
// tier or a cost is refused; start answers the signed upload for full.png and writes render.requested; complete runs
// the completion only for the caller's uploaded render of this project; fail fails it. The database side is
// server/renders/device.db.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../server/permissions', async (actual) => ({
  ...(await actual<typeof import('../../../../../../server/permissions')>()),
  requireApiPermission: vi.fn(),
}));
vi.mock('../../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({}),
}));
vi.mock('../../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../../server/events', () => ({ emit: vi.fn(async () => ({})) }));
vi.mock('../../../../../../server/storage/objects', async (actual) => ({
  ...(await actual<typeof import('../../../../../../server/storage/objects')>()),
  createSignedUpload: vi.fn(async (_c: unknown, t: { bucket: string; path: string }) => ({
    ...t,
    token: 'tok',
    url: 'https://storage.test/upload',
  })),
}));
vi.mock('../../../../../../server/renders/device', () => ({
  startDeviceRender: vi.fn(),
  deviceRenderUploaded: vi.fn(),
  completeDeviceRender: vi.fn(),
  failDeviceRender: vi.fn(),
}));

import type { PermissionKey } from '../../../../../../lib/permissions/catalog';
import { emit } from '../../../../../../server/events';
import { requireApiPermission } from '../../../../../../server/permissions';
import {
  completeDeviceRender,
  deviceRenderUploaded,
  failDeviceRender,
  startDeviceRender,
} from '../../../../../../server/renders/device';
import { createSignedUpload } from '../../../../../../server/storage/objects';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const Q = '55555555-5555-4555-8555-555555555555';
const T = '66666666-6666-4666-8666-666666666666';
const U = '33333333-3333-4333-8333-333333333333';
const R = '77777777-7777-4777-8777-777777777777';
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
    new Request(`http://localhost/api/projects/${id}/renders/device`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );

const START = {
  step: 'start',
  cameraViewId: null,
  designOptionId: null,
  style: 'Golden',
  inputs: { camera: { mode: 'orbit' } },
  visibleObjectIds: [Q],
};

afterEach(() => vi.clearAllMocks());

describe('EZD-1105 POST /api/projects/[id]/renders/device', () => {
  it('needs Run photoreal renders: the guard is asked for it, and its answer is returned', async () => {
    guard.mockResolvedValue(new Response(null, { status: 403 }));
    expect((await post(START)).status).toBe(403);
    expect(guard).toHaveBeenCalledWith('run_photoreal_renders');
    expect(startDeviceRender).not.toHaveBeenCalled();
  });

  it('a project outside a listed scope is refused before anything is made', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'run_photoreal_renders'], [Q]));
    expect((await post(START)).status).toBe(403);
    expect(startDeviceRender).not.toHaveBeenCalled();
  });

  it('the browser never sends the tier or the cost: a body with either is refused', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'run_photoreal_renders']));
    for (const extra of [{ tier: 'fast' }, { costUsd: 0 }, { cost_usd: 0 }]) {
      const res = await post({ ...START, ...extra });
      expect(res.status, JSON.stringify(extra)).toBe(400);
    }
    expect(startDeviceRender).not.toHaveBeenCalled();
  });

  it('AC-EZD-1105-1 start makes the device render, signs its full.png and writes render.requested as Photoreal', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'run_photoreal_renders']));
    vi.mocked(startDeviceRender).mockResolvedValue({
      ok: true,
      renderId: R,
      renderNo: 4,
      tenantId: T,
    });
    const res = await post(START);
    expect(res.status).toBe(201);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({
      render: {
        id: R,
        renderNo: 4,
        upload: {
          bucket: 'renders',
          path: `${T}/${P}/${R}/full.png`,
          token: 'tok',
          url: 'https://storage.test/upload',
        },
      },
    });
    expect(vi.mocked(startDeviceRender).mock.calls[0]![1]).toEqual({
      projectId: P,
      cameraViewId: null,
      designOptionId: null,
      style: 'Golden',
      inputs: { camera: { mode: 'orbit' } },
      visibleObjectIds: [Q],
    });
    expect(createSignedUpload).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      'render.requested',
      { renderId: R, designOptionId: null, tier: 'photoreal', count: 1 },
      { tenantId: T, projectId: P, actorId: U },
    );
  });

  it('a refused start answers its code and signs nothing', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'run_photoreal_renders']));
    vi.mocked(startDeviceRender).mockResolvedValue({ ok: false, code: 'camera_view_not_found' });
    const res = await post(START);
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe(
      'camera_view_not_found',
    );
    expect(createSignedUpload).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('complete runs the completion for the caller’s uploaded render and answers Needs review', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'run_photoreal_renders']));
    const ref = { renderId: R, renderNo: 4, tenantId: T, projectId: P };
    vi.mocked(deviceRenderUploaded).mockResolvedValue({ ok: true, ref });
    vi.mocked(completeDeviceRender).mockResolvedValue({
      ok: true,
      outputPath: `${T}/${P}/${R}/full.png`,
      previewPath: `${T}/${P}/${R}/1600.jpg`,
      thumbPath: `${T}/${P}/${R}/400.jpg`,
    });
    const res = await post({ step: 'complete', renderId: R });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ render: { id: R, renderNo: 4, status: 'needs_review' } });
    expect(completeDeviceRender).toHaveBeenCalledWith(ref);
  });

  it('complete refuses a render of another project, one not uploaded, and an unreadable file', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'run_photoreal_renders']));
    vi.mocked(deviceRenderUploaded).mockResolvedValueOnce({
      ok: true,
      ref: { renderId: R, renderNo: 4, tenantId: T, projectId: Q },
    });
    expect((await post({ step: 'complete', renderId: R })).status).toBe(404);
    expect(completeDeviceRender).not.toHaveBeenCalled();

    vi.mocked(deviceRenderUploaded).mockResolvedValueOnce({
      ok: false,
      code: 'render_file_missing',
    });
    expect((await post({ step: 'complete', renderId: R })).status).toBe(409);

    vi.mocked(deviceRenderUploaded).mockResolvedValueOnce({
      ok: true,
      ref: { renderId: R, renderNo: 4, tenantId: T, projectId: P },
    });
    vi.mocked(completeDeviceRender).mockResolvedValueOnce({
      ok: false,
      code: 'render_image_unreadable',
    });
    expect((await post({ step: 'complete', renderId: R })).status).toBe(422);
  });

  it('fail fails the caller’s running device render', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'run_photoreal_renders']));
    vi.mocked(failDeviceRender).mockResolvedValue({ ok: true });
    const res = await post({ step: 'fail', renderId: R });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ render: { id: R, status: 'failed' } });
    vi.mocked(failDeviceRender).mockResolvedValue({ ok: false, code: 'render_not_found' });
    expect((await post({ step: 'fail', renderId: R })).status).toBe(404);
  });
});
