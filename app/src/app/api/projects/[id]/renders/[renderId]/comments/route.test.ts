// EZD-1112 (S08b Permissions "Add comment pin: View projects. No edit lock needed"; S08b Controls "Resolve / delete
// comment: Author or Edit model"; AC-EZD-1112-1 "A pin added by a view-only user saves"; vault/build/assumptions/
// EZD-1112.md Settled "Pins"). Every method needs View projects on the project (nothing more to add a pin); a pin goes on
// a render of this project only; the functions' refusals map to 403, 404 and 400; the answer carries the render's pins
// as the member sees them (resolve and delete for the author or Edit model).
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../../server/permissions', async (actual) => ({
  ...(await actual<typeof import('../../../../../../../server/permissions')>()),
  requireApiPermission: vi.fn(),
}));
const OTHER = '99999999-9999-4999-8999-999999999999';
vi.mock('../../../../../../../server/auth/supabase-server', () => {
  // Every .eq() narrows; the row is missing when any id asked for is OTHER.
  const query = (ids: string[]) => ({
    eq: (_c: string, id: string) => query([...ids, id]),
    maybeSingle: async () => ({
      data: ids.includes(OTHER) ? null : { id: ids.at(-1) },
      error: null,
    }),
  });
  return { createSessionClient: () => ({ from: () => ({ select: () => query([]) }) }) };
});
vi.mock('../../../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../../../server/renders/comments', async (actual) => ({
  ...(await actual<typeof import('../../../../../../../server/renders/comments')>()),
  createRenderComment: vi.fn(),
  setRenderCommentResolved: vi.fn(),
  deleteRenderComment: vi.fn(),
  readRenderComments: vi.fn(),
}));

import type { PermissionKey } from '../../../../../../../lib/permissions/catalog';
import { requireApiPermission } from '../../../../../../../server/permissions';
import {
  createRenderComment,
  deleteRenderComment,
  readRenderComments,
  setRenderCommentResolved,
  type RenderComment,
} from '../../../../../../../server/renders/comments';
import { DELETE, PATCH, POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const R = '77777777-7777-4777-8777-777777777777';
const C = '55555555-5555-4555-8555-555555555555';
const ME = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const guard = vi.mocked(requireApiPermission);

function permitted(keys: PermissionKey[]) {
  return {
    session: { appUserId: ME },
    ctx: { appUserId: ME, permissions: new Set(keys), scope: 'all', listedProjectIds: new Set() },
  } as never;
}

const pin = (over: Partial<RenderComment>): RenderComment => ({
  id: C,
  n: 1,
  x: 0.46,
  y: 0.63,
  text: 'Island reads too long.',
  kind: 'internal',
  author: 'Josh Bishop',
  createdAt: '2026-12-08T15:59:00Z',
  resolved: false,
  canModerate: false,
  authorUserId: ME,
  ...over,
});

const call = (
  fn: typeof POST,
  method: string,
  body: unknown,
  o: { renderId?: string; id?: string } = {},
) => {
  const renderId = o.renderId ?? R;
  const id = o.id ?? P;
  return fn(
    new Request(`http://localhost/api/projects/${id}/renders/${renderId}/comments`, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id, renderId }) },
  );
};

describe('EZD-1112 render comments route', () => {
  afterEach(() => vi.clearAllMocks());

  it('AC-EZD-1112-1: a view-only member adds a pin; 201 with the pins, theirs to resolve, no user ids', async () => {
    guard.mockResolvedValueOnce(permitted(['view_projects']));
    vi.mocked(createRenderComment).mockResolvedValueOnce({
      ok: true,
      id: C,
      createdAt: '2026-12-08T15:59:00Z',
    });
    vi.mocked(readRenderComments).mockResolvedValueOnce([
      pin({}),
      pin({ id: 'c2', n: 2, authorUserId: 'someone-else' }),
    ]);
    const res = await call(POST, 'POST', { x: 0.46, y: 0.63, text: ' Island reads too long. ' });
    expect(guard).toHaveBeenCalledWith('view_projects');
    expect(res.status).toBe(201);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(vi.mocked(createRenderComment).mock.calls[0]?.slice(1)).toEqual([
      R,
      { x: 0.46, y: 0.63, text: 'Island reads too long.' },
    ]);
    const body = (await res.json()) as { id: string; comments: RenderComment[] };
    expect(body.id).toBe(C);
    expect(body.comments.map((c) => [c.n, c.canModerate])).toEqual([
      [1, true],
      [2, false],
    ]);
    expect(body.comments[0]).not.toHaveProperty('authorUserId');
  });

  it('Edit model may resolve and delete any pin', async () => {
    guard.mockResolvedValueOnce(permitted(['view_projects', 'edit_model']));
    vi.mocked(createRenderComment).mockResolvedValueOnce({ ok: true, id: C, createdAt: '' });
    vi.mocked(readRenderComments).mockResolvedValueOnce([pin({ authorUserId: 'someone-else' })]);
    const body = (await (await call(POST, 'POST', { x: 0, y: 1, text: 'Corner' })).json()) as {
      comments: RenderComment[];
    };
    expect(body.comments[0]?.canModerate).toBe(true);
  });

  it('POST refusals: 400 off the image or empty, 404 a render of another project, 403 the function refuses', async () => {
    guard.mockResolvedValue(permitted(['view_projects']));
    expect((await call(POST, 'POST', { x: 1.2, y: 0.5, text: 'Off' })).status).toBe(400);
    expect((await call(POST, 'POST', { x: 0.5, y: 0.5, text: '   ' })).status).toBe(400);
    expect((await call(POST, 'POST', { x: 0.5, y: 0.5, text: 'Hi', extra: 1 })).status).toBe(400);
    expect(
      (await call(POST, 'POST', { x: 0.5, y: 0.5, text: 'Hi' }, { renderId: OTHER })).status,
    ).toBe(404);
    expect(
      (await call(POST, 'POST', { x: 0.5, y: 0.5, text: 'Hi' }, { renderId: 'bad' })).status,
    ).toBe(404);
    expect(createRenderComment).not.toHaveBeenCalled();
    vi.mocked(createRenderComment).mockResolvedValueOnce({ ok: false, code: 'permission_denied' });
    expect((await call(POST, 'POST', { x: 0.5, y: 0.5, text: 'Hi' })).status).toBe(403);
    vi.mocked(createRenderComment).mockResolvedValueOnce({ ok: false, code: 'not_found' });
    expect((await call(POST, 'POST', { x: 0.5, y: 0.5, text: 'Hi' })).status).toBe(404);
  });

  it('without View projects every method is refused before any read', async () => {
    guard.mockResolvedValue(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }),
    );
    expect((await call(POST, 'POST', { x: 0.5, y: 0.5, text: 'Hi' })).status).toBe(403);
    expect((await call(PATCH, 'PATCH', { commentId: C, resolved: true })).status).toBe(403);
    expect((await call(DELETE, 'DELETE', { commentId: C })).status).toBe(403);
    expect(createRenderComment).not.toHaveBeenCalled();
    expect(setRenderCommentResolved).not.toHaveBeenCalled();
    expect(deleteRenderComment).not.toHaveBeenCalled();
  });

  it('PATCH resolves and DELETE deletes a pin of this render; 403 when not the author or Edit model', async () => {
    guard.mockResolvedValue(permitted(['view_projects']));
    vi.mocked(readRenderComments).mockResolvedValue([pin({ resolved: true })]);
    vi.mocked(setRenderCommentResolved).mockResolvedValueOnce({ ok: true, resolved: true });
    const resolved = await call(PATCH, 'PATCH', { commentId: C, resolved: true });
    expect(resolved.status).toBe(200);
    expect(vi.mocked(setRenderCommentResolved).mock.calls[0]?.slice(1)).toEqual([C, true]);
    expect(((await resolved.json()) as { comments: RenderComment[] }).comments[0]?.resolved).toBe(
      true,
    );

    vi.mocked(deleteRenderComment).mockResolvedValueOnce({ ok: true });
    expect((await call(DELETE, 'DELETE', { commentId: C })).status).toBe(200);
    expect(vi.mocked(deleteRenderComment).mock.calls[0]?.slice(1)).toEqual([C]);

    vi.mocked(setRenderCommentResolved).mockResolvedValueOnce({
      ok: false,
      code: 'permission_denied',
    });
    expect((await call(PATCH, 'PATCH', { commentId: C, resolved: true })).status).toBe(403);
    vi.mocked(deleteRenderComment).mockResolvedValueOnce({ ok: false, code: 'permission_denied' });
    expect((await call(DELETE, 'DELETE', { commentId: C })).status).toBe(403);
  });

  it('PATCH and DELETE: 404 for a pin not on this render, 400 for a bad body', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'edit_model']));
    expect((await call(PATCH, 'PATCH', { commentId: OTHER, resolved: true })).status).toBe(404);
    expect((await call(DELETE, 'DELETE', { commentId: OTHER })).status).toBe(404);
    expect((await call(PATCH, 'PATCH', { commentId: C })).status).toBe(400);
    expect((await call(DELETE, 'DELETE', { commentId: 'nope' })).status).toBe(400);
    expect(setRenderCommentResolved).not.toHaveBeenCalled();
    expect(deleteRenderComment).not.toHaveBeenCalled();
  });
});
