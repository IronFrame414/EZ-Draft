// EZD-1213 (S08b Permissions "Send image to client: Send to client"; S08b Send image, Copy link; vault/build/
// assumptions/EZD-1213.md Settled "Recipient, permission, states": "With no client email it is refused ... with
// EZD-111's no-client message"). The route's order and answers: 403 without Send to client, 404 for a malformed id,
// 400 for a body without a boolean email, then createRenderLink's outcome (201, 404, 409, 422) and 503 for Storage.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../../server/permissions', async (actual) => ({
  ...(await actual<typeof import('../../../../../../../server/permissions')>()),
  requireApiPermission: vi.fn(),
}));
vi.mock('../../../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({}),
}));
vi.mock('../../../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../../../server/renders/render-link', () => ({ createRenderLink: vi.fn() }));

import type { PermissionKey } from '../../../../../../../lib/permissions/catalog';
import { en } from '../../../../../../../server/messages/catalogs/en';
import { requireApiPermission } from '../../../../../../../server/permissions';
import { createRenderLink } from '../../../../../../../server/renders/render-link';
import { StorageError } from '../../../../../../../server/storage/objects';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const R = '77777777-7777-4777-8777-777777777777';
const guard = vi.mocked(requireApiPermission);
const make = vi.mocked(createRenderLink);

function permitted(keys: PermissionKey[]) {
  return {
    session: { appUserId: 'u' },
    ctx: { permissions: new Set(keys), scope: 'all', listedProjectIds: new Set() },
  } as never;
}

const post = (body: unknown, renderId = R) =>
  POST(
    new Request(`http://localhost/api/projects/${P}/renders/${renderId}/send`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: P, renderId }) },
  );

const errorOf = async (res: Response) =>
  ((await res.json()) as { error: { code: string; message_key: string } }).error;

describe('EZD-1213 render send route', () => {
  afterEach(() => vi.clearAllMocks());

  it('needs Send to client', async () => {
    guard.mockResolvedValue(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }) as never,
    );
    expect((await post({ email: true })).status).toBe(403);
    expect(guard).toHaveBeenCalledWith('send_to_client');
    expect(make).not.toHaveBeenCalled();
  });

  it('refuses a malformed render id and a body without a boolean email', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'send_to_client']));
    expect((await post({ email: true }, 'nope')).status).toBe(404);
    expect((await post({})).status).toBe(400);
    expect((await post({ email: 'yes' })).status).toBe(400);
    expect(make).not.toHaveBeenCalled();
  });

  it('201 with the link; email true for Send image and false for Copy link', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'send_to_client']));
    const result = {
      link: 'http://localhost:3000/c/x',
      emailSent: true,
      recipientName: 'Zed Co',
      expiresAt: 'z',
    };
    make.mockResolvedValue({ ok: true, result });
    const res = await post({ email: true });
    expect(res.status).toBe(201);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual(result);
    expect(make.mock.calls[0]![1]).toEqual({ projectId: P, renderId: R, email: true });
    await post({ email: false });
    expect(make.mock.calls[1]![1]).toEqual({ projectId: P, renderId: R, email: false });
  });

  it('maps the refusals: not client-ready 409, no client 422 with the no-client message, unknown render 404', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'send_to_client']));
    make.mockResolvedValueOnce({ ok: false, code: 'render_not_client_ready' });
    let res = await post({ email: true });
    expect(res.status).toBe(409);
    expect((await errorOf(res)).code).toBe('render_not_client_ready');
    make.mockResolvedValueOnce({ ok: false, code: 'no_client' });
    res = await post({ email: true });
    expect(res.status).toBe(422);
    const e = await errorOf(res);
    expect(e.code).toBe('no_client');
    expect(en[e.message_key as keyof typeof en]).toBe(en['office.send.no_client']);
    make.mockResolvedValueOnce({ ok: false, code: 'render_not_found' });
    expect((await post({ email: false })).status).toBe(404);
    make.mockRejectedValueOnce(new StorageError('storage_unavailable'));
    expect((await post({ email: false })).status).toBe(503);
  });
});
