// EZD-3127 AC-EZD-3127-3: a selection's image is answered only as a short signed link, to a member with View projects
// and the project in scope; a selection that keeps no image, or that is not in the project, is 404. Company isolation
// itself is server/selections/product-images.db.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
vi.mock('../../../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({}),
}));
vi.mock('../../../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../../../server/selections/product-images', () => ({
  selectionImageLink: vi.fn(),
}));

import { requireApiPermission } from '../../../../../../../server/permissions';
import { selectionImageLink } from '../../../../../../../server/selections/product-images';
import { GET } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const T = '22222222-2222-4222-8222-222222222222';
const S = '44444444-4444-4444-8444-444444444444';
const permitted = () => ({ session: { appUserId: 'u' }, ctx: {} }) as never;
const guard = vi.mocked(requireApiPermission);
const link = vi.mocked(selectionImageLink);

const get = (id = P, selectionId = S) =>
  GET(new Request(`http://localhost/api/projects/${id}/material-selections/${selectionId}/image`), {
    params: Promise.resolve({ id, selectionId }),
  });

describe('EZD-3127 selection image link route', () => {
  afterEach(() => vi.clearAllMocks());

  it('AC-EZD-3127-3 asks for View projects and answers the signed link only, no-store', async () => {
    guard.mockResolvedValueOnce(permitted());
    link.mockResolvedValueOnce({ ok: true, tenantId: T, value: { url: 'https://storage.test/s?token=x', expiresIn: 300 } });
    const res = await get();
    expect(guard).toHaveBeenCalledWith('view_projects');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ url: 'https://storage.test/s?token=x', expiresIn: 300 });
    expect(link.mock.calls[0]![1]).toEqual({ projectId: P, selectionId: S });
  });

  it('no image, another project, or a malformed id is 404', async () => {
    for (const code of ['no_image', 'selection_not_found', 'project_not_found'] as const) {
      guard.mockResolvedValueOnce(permitted());
      link.mockResolvedValueOnce({ ok: false, code });
      const res = await get();
      expect(res.status, code).toBe(404);
      expect(await res.json()).toMatchObject({ error: { code } });
    }
    guard.mockResolvedValueOnce(permitted());
    expect((await get('nope')).status).toBe(404);
    guard.mockResolvedValueOnce(permitted());
    expect((await get(P, 'nope')).status).toBe(404);
    expect(link).toHaveBeenCalledTimes(3);
  });
});
