// EZD-1115 (S08b Controls "Model changed choice ... Keep as-is / Mark outdated / Hide from client until re-rendered, for
// this render. | Mark client-ready."): POST needs Mark client-ready and a render of this project, and maps
// set_render_model_change's refusals to 403, 404 and 409.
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
vi.mock('../../../../../../../server/renders/model-change', async () => ({
  MODEL_CHANGE_CHOICES: ['keep', 'outdated', 'hide'],
  MODEL_CHANGE_PERMISSION: 'mark_client_ready',
  setRenderModelChange: vi.fn(),
}));

import type { PermissionKey } from '../../../../../../../lib/permissions/catalog';
import { requireApiPermission } from '../../../../../../../server/permissions';
import { setRenderModelChange } from '../../../../../../../server/renders/model-change';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const R = '77777777-7777-4777-8777-777777777777';
const guard = vi.mocked(requireApiPermission);
const setChoice = vi.mocked(setRenderModelChange);

function permitted(keys: PermissionKey[]) {
  return {
    session: { appUserId: 'u' },
    ctx: { permissions: new Set(keys), scope: 'all', listedProjectIds: new Set() },
  } as never;
}

const post = (body: unknown, renderId = R) =>
  POST(
    new Request(`http://localhost/api/projects/${P}/renders/${renderId}/model-change`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: P, renderId }) },
  );

afterEach(() => vi.clearAllMocks());

describe('EZD-1115 POST /api/projects/[id]/renders/[renderId]/model-change', () => {
  it.each([
    ['keep', 'approved', false],
    ['outdated', 'outdated', false],
    ['hide', 'hidden', true],
  ] as const)('%s answers the render status and flag', async (choice, status, modelChanged) => {
    guard.mockResolvedValue(permitted(['view_projects', 'mark_client_ready']));
    setChoice.mockResolvedValue({ ok: true, status, modelChanged });
    const res = await post({ choice });
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ status, modelChanged });
    expect(setChoice).toHaveBeenCalledWith(expect.anything(), R, choice);
  });

  it('asks the guard for Mark client-ready', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'mark_client_ready']));
    setChoice.mockResolvedValue({ ok: true, status: 'approved', modelChanged: false });
    await post({ choice: 'keep' });
    expect(guard).toHaveBeenCalledWith('mark_client_ready');
  });

  it('403 without Mark client-ready', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'approve_renders']));
    const res = await post({ choice: 'keep' });
    expect(res.status).toBe(403);
    expect(setChoice).not.toHaveBeenCalled();
  });

  it('400 for an unknown choice or extra keys', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'mark_client_ready']));
    expect((await post({ choice: 'approve' })).status).toBe(400);
    expect((await post({ choice: 'keep', extra: 1 })).status).toBe(400);
    expect(setChoice).not.toHaveBeenCalled();
  });

  it('404 for a render not in this project', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'mark_client_ready']));
    const res = await post({ choice: 'keep' }, OTHER);
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('render_not_found');
    expect(setChoice).not.toHaveBeenCalled();
  });

  it('maps the refusals', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'mark_client_ready']));
    setChoice.mockResolvedValueOnce({ ok: false, code: 'render_status_move' });
    expect((await post({ choice: 'keep' })).status).toBe(409);
    setChoice.mockResolvedValueOnce({ ok: false, code: 'permission_denied' });
    expect((await post({ choice: 'keep' })).status).toBe(403);
    setChoice.mockResolvedValueOnce({ ok: false, code: 'render_not_found' });
    expect((await post({ choice: 'keep' })).status).toBe(404);
  });
});
