// EZD-903 (S11 Permissions "Upload reference ...: Upload references"; S11 Decisions 2): the alignment route. Upload
// references is checked first; a malformed id is 404 and a body that is not exactly `{ alignment, floorId }` 400,
// before any write; the definer's refusals map to 403, 404 and 400. Mock pattern of the files route test.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
vi.mock('../../../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({ member: true }),
}));
vi.mock('../../../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../../../server/references/reference-align', () => ({
  setReferenceAlignment: vi.fn(),
}));

import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import { setReferenceAlignment } from '../../../../../../../server/references/reference-align';
import { PUT } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const R = '22222222-2222-4222-8222-222222222222';
const F = '00000000-0000-4000-8000-000000000002';
// The worked example (vault/build/assumptions/EZD-903.md Settled "Worked example for AC-1").
const WORKED = {
  method: 'two_point',
  offset_x: 100,
  offset_y: 50,
  rotation_deg: 90,
  residual_in: 0,
};

const call = (body: unknown, id = P, refId = R) =>
  PUT(
    new Request(`http://localhost/api/projects/${id}/references/${refId}/alignment`, {
      method: 'PUT',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id, refId }) },
  );
const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: {}, ctx: {} } as never);

describe('EZD-903 reference alignment route', () => {
  afterEach(() => vi.clearAllMocks());

  it('EZD-903 saves the alignment and floor under the member session, not stored', async () => {
    signedIn();
    vi.mocked(setReferenceAlignment).mockResolvedValueOnce({ ok: true });
    const res = await call({ alignment: WORKED, floorId: F });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ alignment: WORKED, floorId: F });
    expect(requireApiPermission).toHaveBeenCalledWith('upload_references');
    expect(requirePermission).toHaveBeenCalledWith({}, 'upload_references', { projectId: P });
    expect(setReferenceAlignment).toHaveBeenCalledWith({ member: true }, P, R, WORKED, F);
  });

  it('EZD-903 clearing (null alignment, null floor) is allowed', async () => {
    signedIn();
    vi.mocked(setReferenceAlignment).mockResolvedValueOnce({ ok: true });
    expect((await call({ alignment: null, floorId: null })).status).toBe(200);
    expect(setReferenceAlignment).toHaveBeenCalledWith({ member: true }, P, R, null, null);
  });

  it('EZD-903 a malformed id is 404 and a bad body 400, before any write', async () => {
    signedIn();
    expect((await call({ alignment: WORKED, floorId: F }, 'nope')).status).toBe(404);
    signedIn();
    expect((await call({ alignment: WORKED, floorId: F }, P, 'nope')).status).toBe(404);
    for (const body of [
      'not json',
      { alignment: WORKED },
      { alignment: { ...WORKED, rotation_deg: -180 }, floorId: null },
      { alignment: { ...WORKED, residual_in: -1 }, floorId: null },
      { alignment: { ...WORKED, method: 'three_point' }, floorId: null },
      { alignment: { ...WORKED, extra: 1 }, floorId: null },
      { alignment: WORKED, floorId: null, more: true },
    ]) {
      signedIn();
      expect((await call(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(setReferenceAlignment).not.toHaveBeenCalled();
  });

  it("EZD-903 the definer's refusals: 403 permission, 404 not found, 400 invalid", async () => {
    for (const [code, status] of [
      ['permission_denied', 403],
      ['reference_not_found', 404],
      ['invalid_input', 400],
    ] as const) {
      signedIn();
      vi.mocked(setReferenceAlignment).mockResolvedValueOnce({ ok: false, code });
      expect((await call({ alignment: WORKED, floorId: null })).status).toBe(status);
    }
  });

  it('EZD-903 a refusal from the permission check is answered as is', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await call({ alignment: WORKED, floorId: null })).status).toBe(403);
    expect(setReferenceAlignment).not.toHaveBeenCalled();
  });
});
