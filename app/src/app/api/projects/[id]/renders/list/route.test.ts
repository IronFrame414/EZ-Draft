// EZD-1110 (S08 Layout "Renders list for this angle (status pills)"; S08 Permissions "View projects"; S08 States
// "Permission-denied: tiers and actions the user lacks are hidden"; vault/build/assumptions/EZD-1110.md): the list
// route reads one angle's renders with View projects in project scope, says which tiers the viewer may retry, and
// refuses a malformed angle. The list itself is read on the local stack in server/renders/renders-list.db.test.ts.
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
vi.mock('../../../../../../server/renders/list', () => ({ listRenders: vi.fn() }));

import type { PermissionKey } from '../../../../../../lib/permissions/catalog';
import { requireApiPermission } from '../../../../../../server/permissions';
import { listRenders } from '../../../../../../server/renders/list';
import { GET } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const Q = '55555555-5555-4555-8555-555555555555';
const U = '33333333-3333-4333-8333-333333333333';
const V = '44444444-4444-4444-8444-444444444444';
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

const get = (query = '', id = P) =>
  GET(new Request(`http://localhost/api/projects/${id}/renders/list${query}`), {
    params: Promise.resolve({ id }),
  });

describe('EZD-1110 renders list route', () => {
  afterEach(() => vi.clearAllMocks());

  it('reads the angle asked for, with the tiers the viewer may retry, never stored', async () => {
    vi.mocked(listRenders).mockResolvedValue({ renders: [], nextRenderNo: 4 });
    guard.mockResolvedValueOnce(
      permitted(['view_projects', 'run_fast_renders', 'run_photoreal_renders']),
    );
    const res = await get(`?cameraViewId=${V}`);
    expect(guard).toHaveBeenCalledWith('view_projects');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      renders: [],
      nextRenderNo: 4,
      retryTiers: ['fast', 'photoreal'],
    });
    expect(vi.mocked(listRenders).mock.calls[0]?.slice(1)).toEqual([
      P,
      { kind: 'view', cameraViewId: V },
    ]);

    for (const [query, angle] of [
      [`?sitePhotoId=${V}`, { kind: 'photo', sitePhotoId: V }],
      ['?angle=camera', { kind: 'camera' }],
      ['', { kind: 'all' }],
    ] as const) {
      guard.mockResolvedValueOnce(permitted(['view_projects']));
      const r = await get(query);
      expect(r.status).toBe(200);
      expect((await r.json()).retryTiers).toEqual([]);
      expect(vi.mocked(listRenders).mock.calls.at(-1)?.[2]).toEqual(angle);
    }
  });

  it('a malformed or doubled angle is 400; outside the listed projects or a malformed id is 404', async () => {
    for (const q of ['?cameraViewId=nope', `?cameraViewId=${V}&sitePhotoId=${V}`, '?angle=other']) {
      guard.mockResolvedValueOnce(permitted(['view_projects']));
      expect((await get(q)).status).toBe(400);
    }
    guard.mockResolvedValueOnce(permitted(['view_projects'], [Q]));
    expect((await get('', P)).status).toBe(404);
    guard.mockResolvedValueOnce(permitted(['view_projects']));
    expect((await get('', 'nope')).status).toBe(404);
    expect(listRenders).not.toHaveBeenCalled();
  });

  it('without View projects the guard answers', async () => {
    guard.mockResolvedValueOnce(new Response(null, { status: 403 }) as never);
    expect((await get()).status).toBe(403);
    expect(listRenders).not.toHaveBeenCalled();
  });
});
