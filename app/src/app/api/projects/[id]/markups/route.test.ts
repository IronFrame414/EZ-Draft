// EZD-907 (S11 Permissions "Add clouds, arrows, dims, text: Add markup, plus edit lock. Comments: Add markup, no lock
// needed"; AC-EZD-907-1, AC-EZD-907-2; vault/build/assumptions/EZD-907.md Settled "The lock rule on the server",
// "Delete and edit", "Tool geometry"): the markup routes. Add markup is checked first for a write; a malformed id is
// 404 and a body outside the shapes 400, before any write; the definer's stale_lock_epoch is 409 and its refusals 403,
// 404 and 400. The database rules themselves are proven in server/markup/markup.db.test.ts. Mock pattern of the
// alignment route test.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
  can: vi.fn(() => true),
}));
vi.mock('../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({ member: true }),
}));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/markup/markup', () => ({
  MARKUP_TEXT_MAX: 1000,
  addMarkup: vi.fn(),
  listMarkups: vi.fn(),
  deleteMarkup: vi.fn(),
  editMarkupComment: vi.fn(),
}));

import { can, requireApiPermission, requirePermission } from '../../../../../server/permissions';
import {
  addMarkup,
  deleteMarkup,
  editMarkupComment,
  listMarkups,
} from '../../../../../server/markup/markup';
import { GET, POST } from './route';
import { DELETE, PATCH } from './[markupId]/route';

const P = '11111111-1111-4111-8111-111111111111';
const R = '22222222-2222-4222-8222-222222222222';
const M = '33333333-3333-4333-8333-333333333333';
const CTX = { appUserId: 'me-1', membershipId: 'mem-1' };

const post = (body: unknown, id = P) =>
  POST(
    new Request(`http://localhost/api/projects/${id}/markups`, {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: {}, ctx: CTX } as never);

const COMMENT = {
  referenceId: R,
  kind: 'comment',
  geometry: { at: { x: 12, y: 24 } },
  text: 'Hold 42" aisle to range run',
  lockEpoch: null,
};
const CLOUD = {
  referenceId: R,
  kind: 'cloud',
  geometry: { a: { x: 0, y: 0 }, b: { x: 48, y: 24 } },
  text: null,
  lockEpoch: 4,
};

describe('EZD-907 markup routes', () => {
  afterEach(() => vi.clearAllMocks());

  it('AC-EZD-907-1 a comment posts with Add markup and no lock: 201 with its number', async () => {
    signedIn();
    vi.mocked(addMarkup).mockResolvedValueOnce({ ok: true, id: M, number: 1 });
    const res = await post(COMMENT);
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ id: M, number: 1 });
    expect(requireApiPermission).toHaveBeenCalledWith('add_markup');
    expect(requirePermission).toHaveBeenCalledWith(CTX, 'add_markup', { projectId: P });
    expect(addMarkup).toHaveBeenCalledWith(
      { member: true },
      {
        projectId: P,
        referenceId: R,
        kind: 'comment',
        geometry: { at: { x: 12, y: 24 } },
        text: 'Hold 42" aisle to range run',
        lockEpoch: null,
      },
    );
  });

  it('AC-EZD-907-2 a cloud without the lock is 409 stale_lock_epoch; with it 201', async () => {
    signedIn();
    vi.mocked(addMarkup).mockResolvedValueOnce({ ok: false, code: 'stale_lock_epoch' });
    const refused = await post(CLOUD);
    expect(refused.status).toBe(409);
    expect(await refused.json()).toEqual({
      error: { code: 'stale_lock_epoch', message_key: 'error.stale_lock_epoch' },
    });
    signedIn();
    vi.mocked(addMarkup).mockResolvedValueOnce({ ok: true, id: M, number: null });
    const saved = await post(CLOUD);
    expect(saved.status).toBe(201);
    expect(await saved.json()).toEqual({ id: M, number: null });
  });

  it('EZD-907 each tool shape is accepted; a body outside them is 400 before any write', async () => {
    for (const body of [
      { ...CLOUD, kind: 'arrow', geometry: { from: { x: 0, y: 0 }, to: { x: 1, y: 1 } } },
      {
        ...CLOUD,
        kind: 'dim',
        geometry: { from: { x: 0, y: 0 }, to: { x: 41.3, y: 0 }, length: 41.3 },
      },
      { ...CLOUD, kind: 'text', geometry: { at: { x: 0, y: 0 } }, text: 'Verify' },
    ]) {
      signedIn();
      vi.mocked(addMarkup).mockResolvedValueOnce({ ok: true, id: M, number: null });
      expect((await post(body)).status).toBe(201);
    }
    vi.mocked(addMarkup).mockClear();
    for (const body of [
      'not json',
      { ...COMMENT, text: '   ' },
      { ...COMMENT, text: 'x'.repeat(1001) },
      { ...COMMENT, kind: 'cabinet_tag' },
      { ...CLOUD, geometry: { a: { x: 0, y: 0 } } },
      { ...CLOUD, geometry: { a: { x: 0, y: 0 }, b: { x: 1, y: 1 }, c: 1 } },
      { ...CLOUD, text: 'no text on a cloud' },
      { ...CLOUD, lockEpoch: -1 },
      { ...CLOUD, extra: 1 },
      { ...COMMENT, referenceId: 'nope' },
    ]) {
      signedIn();
      expect((await post(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(addMarkup).not.toHaveBeenCalled();
  });

  it('EZD-907 401 and 403 come first, a malformed project is 404; the definer refusals map to 403 and 404', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await post(COMMENT)).status).toBe(403);
    signedIn();
    expect((await post(COMMENT, 'nope')).status).toBe(404);
    signedIn();
    vi.mocked(addMarkup).mockResolvedValueOnce({ ok: false, code: 'permission_denied' });
    expect((await post(COMMENT)).status).toBe(403);
    signedIn();
    vi.mocked(addMarkup).mockResolvedValueOnce({ ok: false, code: 'not_found' });
    expect((await post(COMMENT)).status).toBe(404);
  });

  it('EZD-907 GET lists the reference markup with Add markup, Edit model and the viewer', async () => {
    signedIn();
    vi.mocked(listMarkups).mockResolvedValueOnce([]);
    vi.mocked(can).mockImplementation((_c, key) => key === 'add_markup');
    const res = await GET(
      new Request(`http://localhost/api/projects/${P}/markups?reference=${R}`),
      {
        params: Promise.resolve({ id: P }),
      },
    );
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      markups: [],
      canAdd: true,
      canEditModel: false,
      me: 'me-1',
      // EZD-2185: the membership the device's offline markup queue is keyed by.
      membership: 'mem-1',
    });
    expect(requireApiPermission).toHaveBeenCalledWith('view_projects');
    expect(listMarkups).toHaveBeenCalledWith({ member: true }, P, R);
    signedIn();
    vi.mocked(listMarkups).mockResolvedValueOnce(null);
    const missing = await GET(
      new Request(`http://localhost/api/projects/${P}/markups?reference=${R}`),
      { params: Promise.resolve({ id: P }) },
    );
    expect(missing.status).toBe(404);
    signedIn();
    const bad = await GET(new Request(`http://localhost/api/projects/${P}/markups`), {
      params: Promise.resolve({ id: P }),
    });
    expect(bad.status).toBe(404);
  });

  it('EZD-907 DELETE sends the lock epoch and maps stale_lock_epoch to 409; PATCH edits a comment', async () => {
    const del = (body: unknown) =>
      DELETE(
        new Request(`http://localhost/api/projects/${P}/markups/${M}`, {
          method: 'DELETE',
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id: P, markupId: M }) },
      );
    signedIn();
    vi.mocked(deleteMarkup).mockResolvedValueOnce({ ok: false, code: 'stale_lock_epoch' });
    expect((await del({ lockEpoch: 4 })).status).toBe(409);
    expect(deleteMarkup).toHaveBeenCalledWith(
      { member: true },
      { projectId: P, markupId: M, lockEpoch: 4 },
    );
    signedIn();
    vi.mocked(deleteMarkup).mockResolvedValueOnce({ ok: true });
    expect((await del({ lockEpoch: null })).status).toBe(200);
    signedIn();
    expect((await del({})).status).toBe(400);

    const patch = (body: unknown, markupId = M) =>
      PATCH(
        new Request(`http://localhost/api/projects/${P}/markups/${markupId}`, {
          method: 'PATCH',
          body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id: P, markupId }) },
      );
    signedIn();
    vi.mocked(editMarkupComment).mockResolvedValueOnce({ ok: true });
    expect((await patch({ text: ' changed ' })).status).toBe(200);
    expect(editMarkupComment).toHaveBeenCalledWith(
      { member: true },
      { projectId: P, markupId: M, text: 'changed' },
    );
    signedIn();
    vi.mocked(editMarkupComment).mockResolvedValueOnce({ ok: false, code: 'permission_denied' });
    expect((await patch({ text: 'x' })).status).toBe(403);
    signedIn();
    expect((await patch({ text: 'x' }, 'nope')).status).toBe(404);
  });
});
