// EZD-2120 (S07 "Saved view rename / delete / update (not in mockup)": "Warn if a render or client gallery uses the
// view"; AC-EZD-2120-1, -2): the store's delete. The route answers 409 view_in_use with the render count for a view
// that renders use; the store keeps the row and resolves { inUse: count }; the delete with force sends ?force=1 and
// removes the row. An unused view's delete removes the row at once.
import { describe, expect, it, vi } from 'vitest';
import { createSavedViews, type SavedView } from './saved-views';

const PROJECT = '11111111-1111-4111-8111-111111111111';
const USED = '00000000-0000-4000-8000-000000000001';
const FREE = '00000000-0000-4000-8000-000000000002';
const view = (id: string, name: string): SavedView => ({
  id,
  name,
  mode: 'orbit',
  position: [0, 0, 0],
  target: [1, 1, 1],
  up: [0, 0, 1],
  fov: 50,
  halfHeight: null,
  eyeHeight: null,
  thumbUrl: null,
});

function setup() {
  const calls: { url: string; method: string }[] = [];
  const fetch = vi.fn(async (url: string, init?: RequestInit) => {
    const method = init?.method ?? 'GET';
    calls.push({ url, method });
    if (method === 'GET')
      return Response.json({ views: [view(USED, 'Kitchen'), view(FREE, 'Hall')] });
    if (url.includes(USED) && !url.endsWith('?force=1'))
      return Response.json(
        {
          error: { code: 'view_in_use', message_key: 'office.scene3d_layers.views.delete_in_use' },
          renders: 2,
        },
        { status: 409 },
      );
    return Response.json({ ok: true });
  });
  const views = createSavedViews({
    projectId: PROJECT,
    navigation: { state: vi.fn(), restore: vi.fn(), subscribe: () => () => {} } as never,
    capture: async () => null,
    fetch,
  });
  return { views, calls };
}

describe('EZD-2120 saved views store delete', () => {
  it('AC-EZD-2120-1 a used view resolves { inUse } and stays; the forced delete removes it', async () => {
    const { views, calls } = setup();
    await views.load();
    expect(await views.remove(USED)).toEqual({ inUse: 2 });
    expect(calls.at(-1)).toEqual({
      url: `/api/projects/${PROJECT}/camera-views/${USED}`,
      method: 'DELETE',
    });
    expect(views.state().views.map((v) => v.id)).toEqual([USED, FREE]);

    expect(await views.remove(USED, { force: true })).toBe(true);
    expect(calls.at(-1)).toEqual({
      url: `/api/projects/${PROJECT}/camera-views/${USED}?force=1`,
      method: 'DELETE',
    });
    expect(views.state().views.map((v) => v.id)).toEqual([FREE]);
  });

  it('AC-EZD-2120-2 an unused view is removed by the first delete', async () => {
    const { views, calls } = setup();
    await views.load();
    expect(await views.remove(FREE)).toBe(true);
    expect(calls.at(-1)!.url).toBe(`/api/projects/${PROJECT}/camera-views/${FREE}`);
    expect(views.state().views.map((v) => v.id)).toEqual([USED]);
  });
});
