// EZD-1114 (S08b Permissions "Approve, Reject: Approve renders. Mark client-ready, Hide from client: Mark
// client-ready"; S08b Controls Mark client-ready "Disabled while a 'Model changed' choice is pending"): POST needs the
// action's own switch and a render of this project, and maps set_render_approval's refusals to 403, 404 and 409.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../../server/permissions', async (actual) => ({
  ...(await actual<typeof import('../../../../../../../server/permissions')>()),
  requireApiPermission: vi.fn(),
}));
const OTHER = '99999999-9999-4999-8999-999999999999';
vi.mock('../../../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: (_c: string, id: string) => ({
            maybeSingle: async () => ({ data: id === OTHER ? null : { id }, error: null }),
          }),
        }),
      }),
    }),
  }),
}));
vi.mock('../../../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../../../server/renders/approval', async (actual) => ({
  ...(await actual<typeof import('../../../../../../../server/renders/approval')>()),
  setRenderApproval: vi.fn(),
}));

import type { PermissionKey } from '../../../../../../../lib/permissions/catalog';
import { requireApiPermission } from '../../../../../../../server/permissions';
import { setRenderApproval } from '../../../../../../../server/renders/approval';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const R = '77777777-7777-4777-8777-777777777777';
const guard = vi.mocked(requireApiPermission);
const setApproval = vi.mocked(setRenderApproval);

function permitted(keys: PermissionKey[]) {
  return {
    session: { appUserId: 'u' },
    ctx: { permissions: new Set(keys), scope: 'all', listedProjectIds: new Set() },
  } as never;
}

const post = (body: unknown, renderId = R) =>
  POST(
    new Request(`http://localhost/api/projects/${P}/renders/${renderId}/approval`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: P, renderId }) },
  );

afterEach(() => vi.clearAllMocks());

describe('EZD-1114 POST /api/projects/[id]/renders/[renderId]/approval', () => {
  it('Approve answers the new status', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'approve_renders']));
    const at = '2026-12-08T17:00:00.000Z';
    setApproval.mockResolvedValue({
      ok: true,
      status: 'approved',
      approvedAt: at,
      approvedBy: 'Josh Bishop',
      clientReadyAt: null,
      clientReadyBy: null,
    });
    const res = await post({ action: 'approve' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({
      status: 'approved',
      approvedAt: at,
      approvedBy: 'Josh Bishop',
      clientReadyAt: null,
      clientReadyBy: null,
    });
    expect(setApproval).toHaveBeenCalledWith(expect.anything(), R, 'approve');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('each action needs its own switch', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'approve_renders']));
    expect((await post({ action: 'client_ready' })).status).toBe(403);
    expect((await post({ action: 'hide' })).status).toBe(403);
    guard.mockResolvedValue(permitted(['view_projects', 'mark_client_ready']));
    expect((await post({ action: 'approve' })).status).toBe(403);
    expect((await post({ action: 'reject' })).status).toBe(403);
    expect(setApproval).not.toHaveBeenCalled();
  });

  it('refuses a bad body and a render not in this project', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'approve_renders', 'mark_client_ready']));
    expect((await post({ action: 'publish' })).status).toBe(400);
    expect((await post({})).status).toBe(400);
    expect((await post({ action: 'approve' }, OTHER)).status).toBe(404);
    expect((await post({ action: 'approve' }, 'not-a-uuid')).status).toBe(404);
    expect(setApproval).not.toHaveBeenCalled();
  });

  it('maps the refusals', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'approve_renders', 'mark_client_ready']));
    setApproval.mockResolvedValueOnce({ ok: false, code: 'render_status_move' });
    let res = await post({ action: 'client_ready' });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('render_status_move');
    setApproval.mockResolvedValueOnce({ ok: false, code: 'render_model_changed' });
    res = await post({ action: 'client_ready' });
    expect(res.status).toBe(409);
    expect((await res.json()).error.code).toBe('render_model_changed');
    setApproval.mockResolvedValueOnce({ ok: false, code: 'permission_denied' });
    expect((await post({ action: 'approve' })).status).toBe(403);
    setApproval.mockResolvedValueOnce({ ok: false, code: 'render_not_found' });
    expect((await post({ action: 'approve' })).status).toBe(404);
  });
});
