// EZD-901b (S11 Permissions "View: View projects"): the references list route. Order: 401/403 from the permission
// guard, 404 for a malformed id, the scope check, then the read; answers are never stored. Mock pattern of the export
// route test (EZD-715).
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
vi.mock('../../../../../server/auth/supabase-server', () => ({ createSessionClient: () => ({}) }));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/references/reference-read', () => ({
  listProjectReferences: vi.fn(),
}));

import { reportRouteFailure } from '../../../../../server/errors/route-failure';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { listProjectReferences } from '../../../../../server/references/reference-read';
import { GET } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const call = (id = P) =>
  GET(new Request(`http://localhost/api/projects/${id}/references`), {
    params: Promise.resolve({ id }),
  });
const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: {}, ctx: {} } as never);

describe('EZD-901b references route', () => {
  afterEach(() => vi.clearAllMocks());

  it('EZD-901b answers the list for View projects, not stored', async () => {
    signedIn();
    const list = { references: [], converting: [{ jobId: 'j' }] };
    vi.mocked(listProjectReferences).mockResolvedValueOnce(list);
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual(list);
    expect(requireApiPermission).toHaveBeenCalledWith('view_projects');
    expect(requirePermission).toHaveBeenCalledWith({}, 'view_projects', { projectId: P });
  });

  it('EZD-901b refuses before reading: the guard answer, a malformed id, a project out of scope', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(
      Response.json({}, { status: 403 }) as never,
    );
    expect((await call()).status).toBe(403);
    signedIn();
    expect((await call('nope')).status).toBe(404);
    signedIn();
    vi.mocked(requirePermission).mockReturnValueOnce(Response.json({}, { status: 403 }) as never);
    expect((await call()).status).toBe(403);
    expect(listProjectReferences).not.toHaveBeenCalled();
  });

  it('EZD-901b a failed read is 500 and reported', async () => {
    signedIn();
    vi.mocked(listProjectReferences).mockRejectedValueOnce(new Error('boom'));
    const res = await call();
    expect(res.status).toBe(500);
    expect(reportRouteFailure).toHaveBeenCalledTimes(1);
  });
});
