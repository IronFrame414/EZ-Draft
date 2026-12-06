// EZD-1006 (S07 "Saved view rename / delete / update": "Rename, overwrite with current camera, delete." "Edit model.";
// vault/build/assumptions/EZD-1006.md Settled "Events": camera_view.saved on overwrite, camera_view.deleted on delete,
// none on rename). Each change asks for Edit model; the body picks rename or overwrite.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
vi.mock('../../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({}),
}));
vi.mock('../../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../../server/errors/report', () => ({ reportError: vi.fn(async () => {}) }));
vi.mock('../../../../../../server/events', () => ({ emit: vi.fn(async () => ({})) }));
vi.mock('../../../../../../server/camera-views/camera-views', async (actual) => ({
  ...(await actual<typeof import('../../../../../../server/camera-views/camera-views')>()),
  renameCameraView: vi.fn(),
  overwriteCameraView: vi.fn(),
  deleteCameraView: vi.fn(),
}));

import {
  deleteCameraView,
  overwriteCameraView,
  renameCameraView,
} from '../../../../../../server/camera-views/camera-views';
import { emit } from '../../../../../../server/events';
import { requireApiPermission } from '../../../../../../server/permissions';
import { DELETE, PATCH } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const T = '22222222-2222-4222-8222-222222222222';
const U = '33333333-3333-4333-8333-333333333333';
const V = '44444444-4444-4444-8444-444444444444';
const permitted = () => ({ session: { appUserId: U }, ctx: {} }) as never;
const guard = vi.mocked(requireApiPermission);

const CAMERA = {
  mode: 'ortho',
  position: [60, -1000, 48],
  target: [60, 48, 48],
  up: [0, 0, 1],
  fov: 50,
  halfHeight: 70,
  eyeHeight: null,
};
const VIEW = { id: V, name: 'Kitchen wall', ...CAMERA, thumbUrl: null };
const ctx = (viewId = V) => ({ params: Promise.resolve({ id: P, viewId }) });
const patch = (body: unknown, viewId = V) =>
  PATCH(
    new Request('http://localhost/x', { method: 'PATCH', body: JSON.stringify(body) }),
    ctx(viewId),
  );
const del = (viewId = V) =>
  DELETE(new Request('http://localhost/x', { method: 'DELETE' }), ctx(viewId));

describe('EZD-1006 camera-views/[viewId] route', () => {
  afterEach(() => vi.clearAllMocks());

  it('rename sends the trimmed name and emits nothing', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(renameCameraView).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      value: VIEW as never,
    });
    const res = await patch({ name: ' Kitchen wall ' });
    expect(guard).toHaveBeenCalledWith('edit_model');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ view: VIEW });
    expect(renameCameraView).toHaveBeenCalledWith(
      {},
      { projectId: P, viewId: V, name: 'Kitchen wall' },
    );
    expect(emit).not.toHaveBeenCalled();
  });

  it('overwrite sends the camera and emits camera_view.saved with overwrite true', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(overwriteCameraView).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      value: VIEW as never,
    });
    const res = await patch({ camera: CAMERA, thumbnail: null });
    expect(res.status).toBe(200);
    expect(overwriteCameraView).toHaveBeenCalledWith(
      {},
      { projectId: P, viewId: V, camera: CAMERA, thumbnail: null },
    );
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      'camera_view.saved',
      { viewId: V, overwrite: true },
      { tenantId: T, projectId: P, actorId: U },
    );
  });

  it('delete emits camera_view.deleted once', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(deleteCameraView).mockResolvedValueOnce({ ok: true, tenantId: T, value: null });
    const res = await del();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      'camera_view.deleted',
      { viewId: V },
      { tenantId: T, projectId: P, actorId: U },
    );
  });

  it('a missing view is 404, a refusal 403, a bad body 400, each with no event', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(deleteCameraView).mockResolvedValueOnce({ ok: false, code: 'view_not_found' });
    expect((await del()).status).toBe(404);

    guard.mockResolvedValueOnce(permitted());
    vi.mocked(renameCameraView).mockResolvedValueOnce({ ok: false, code: 'permission_denied' });
    expect((await patch({ name: 'A' })).status).toBe(403);

    guard.mockResolvedValueOnce(permitted());
    expect((await patch({ name: 'A', camera: CAMERA })).status).toBe(400);
    guard.mockResolvedValueOnce(permitted());
    expect((await patch({ camera: { ...CAMERA, halfHeight: null }, thumbnail: null })).status).toBe(
      400,
    );
    guard.mockResolvedValueOnce(permitted());
    expect((await del('not-a-uuid')).status).toBe(404);
    expect(emit).not.toHaveBeenCalled();
  });

  // EZD-102: table policies check scope only, so Edit model is enforced here.
  it('without Edit model rename, overwrite and delete get the guard answer and touch nothing', async () => {
    for (const run of [
      () => patch({ name: 'A' }),
      () => patch({ camera: CAMERA, thumbnail: null }),
      () => del(),
    ]) {
      guard.mockResolvedValueOnce(new Response(null, { status: 403 }));
      expect((await run()).status).toBe(403);
    }
    expect(guard).toHaveBeenCalledWith('edit_model');
    expect(renameCameraView).not.toHaveBeenCalled();
    expect(overwriteCameraView).not.toHaveBeenCalled();
    expect(deleteCameraView).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});
