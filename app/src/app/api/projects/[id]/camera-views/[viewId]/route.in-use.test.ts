// EZD-2120 (S07 "Saved view rename / delete / update (not in mockup)": "Warn if a render or client gallery uses the
// view"; AC-EZD-2120-1, AC-EZD-2120-2): a DELETE of a view that renders use answers 409 view_in_use with the number of
// renders and deletes nothing, with no event; the same DELETE with ?force=1 (the second press) deletes it; an unused
// view deletes on the first DELETE, as before.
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
  deleteCameraView: vi.fn(),
}));

import { deleteCameraView } from '../../../../../../server/camera-views/camera-views';
import { emit } from '../../../../../../server/events';
import { requireApiPermission } from '../../../../../../server/permissions';
import { DELETE } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const T = '22222222-2222-4222-8222-222222222222';
const U = '33333333-3333-4333-8333-333333333333';
const V = '44444444-4444-4444-8444-444444444444';
const guard = vi.mocked(requireApiPermission);
const permitted = () => ({ session: { appUserId: U }, ctx: {} }) as never;
const del = (query = '') =>
  DELETE(new Request(`http://localhost/x${query}`, { method: 'DELETE' }), {
    params: Promise.resolve({ id: P, viewId: V }),
  });

describe('EZD-2120 deleting a saved view that renders use', () => {
  afterEach(() => vi.clearAllMocks());

  it('AC-EZD-2120-1 a used view answers 409 with the render count, deletes nothing and emits nothing', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(deleteCameraView).mockResolvedValueOnce({
      ok: false,
      code: 'view_in_use',
      renders: 3,
    });
    const res = await del();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: { code: 'view_in_use', message_key: 'office.scene3d_layers.views.delete_in_use' },
      renders: 3,
    });
    expect(deleteCameraView).toHaveBeenCalledWith(expect.anything(), {
      projectId: P,
      viewId: V,
      force: false,
    });
    expect(emit).not.toHaveBeenCalled();
  });

  it('AC-EZD-2120-1 the second press (?force=1) deletes the used view and emits camera_view.deleted', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(deleteCameraView).mockResolvedValueOnce({ ok: true, tenantId: T, value: null });
    const res = await del('?force=1');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    expect(deleteCameraView).toHaveBeenCalledWith(expect.anything(), {
      projectId: P,
      viewId: V,
      force: true,
    });
    expect(emit).toHaveBeenCalledWith(
      'camera_view.deleted',
      { viewId: V },
      { tenantId: T, projectId: P, actorId: U },
    );
  });

  it('AC-EZD-2120-2 an unused view deletes on the first DELETE', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(deleteCameraView).mockResolvedValueOnce({ ok: true, tenantId: T, value: null });
    const res = await del();
    expect(res.status).toBe(200);
    expect(emit).toHaveBeenCalledTimes(1);
  });
});
