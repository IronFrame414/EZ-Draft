// EZD-1111 (S08b Permissions "View render, metadata, comments: View projects", "Cost value: See company costs"; S08b
// Decisions 3, 5; AC-EZD-1111-2 "opening a render requests the preview, not the full file"): GET needs View projects
// and reads the view with the cost only for See company costs; ?file=full is the only way to the full file; PATCH needs
// a Run <tier> renders switch and a render of this project, and maps update_render_label's refusals to 403, 404, 409.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../server/permissions', async (actual) => ({
  ...(await actual<typeof import('../../../../../../server/permissions')>()),
  requireApiPermission: vi.fn(),
}));
const OTHER = '99999999-9999-4999-8999-999999999999';
vi.mock('../../../../../../server/auth/supabase-server', () => ({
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
vi.mock('../../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../../server/renders/view', () => ({
  readRenderView: vi.fn(),
  renderFullUrl: vi.fn(),
  updateRenderLabel: vi.fn(),
}));
// EZD-1714: the route reads the company's credit mode; not on credits unless a test says so.
vi.mock('../../../../../../server/renders/credits', () => ({
  loadRenderCredits: vi.fn(async () => ({ mode: 'none' })),
}));

import type { PermissionKey } from '../../../../../../lib/permissions/catalog';
import { requireApiPermission } from '../../../../../../server/permissions';
import { loadRenderCredits } from '../../../../../../server/renders/credits';
import { readRenderView, renderFullUrl, updateRenderLabel } from '../../../../../../server/renders/view';
import { GET, PATCH } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const R = '77777777-7777-4777-8777-777777777777';
const guard = vi.mocked(requireApiPermission);

function permitted(keys: PermissionKey[]) {
  return {
    session: { appUserId: 'u' },
    ctx: { permissions: new Set(keys), scope: 'all', listedProjectIds: new Set() },
  } as never;
}

const params = (renderId = R, id = P) => ({ params: Promise.resolve({ id, renderId }) });
const get = (query = '', renderId = R) =>
  GET(new Request(`http://localhost/api/projects/${P}/renders/${renderId}${query}`), params(renderId));
const patch = (body: unknown, renderId = R) =>
  PATCH(
    new Request(`http://localhost/api/projects/${P}/renders/${renderId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    params(renderId),
  );

describe('EZD-1111 render view route', () => {
  afterEach(() => vi.clearAllMocks());

  it('AC-EZD-1111-2: opening reads the view (preview links) and never asks for the full file', async () => {
    guard.mockResolvedValueOnce(permitted(['view_projects']));
    vi.mocked(readRenderView).mockResolvedValue({ id: R, previewUrl: 'https://x/1600.jpg', comments: [] } as never);
    const res = await get();
    expect(res.status).toBe(200);
    expect(guard).toHaveBeenCalledWith('view_projects');
    expect(await res.json()).toEqual({ id: R, previewUrl: 'https://x/1600.jpg', comments: [] });
    expect(renderFullUrl).not.toHaveBeenCalled();
    expect(res.headers.get('Cache-Control')).toBe('no-store');
  });

  it('S08b Decision 5: the cost is read only with See company costs', async () => {
    vi.mocked(readRenderView).mockResolvedValue({ id: R, comments: [] } as never);
    guard.mockResolvedValueOnce(permitted(['view_projects']));
    await get();
    expect(vi.mocked(readRenderView).mock.calls[0]?.[3]).toEqual({ canSeeCosts: false });
    guard.mockResolvedValueOnce(permitted(['view_projects', 'see_company_costs']));
    await get();
    expect(vi.mocked(readRenderView).mock.calls[1]?.[3]).toEqual({ canSeeCosts: true });
  });

  it('?file=full answers the full file link on its own call; 404 without one; other values 400', async () => {
    guard.mockResolvedValue(permitted(['view_projects']));
    vi.mocked(renderFullUrl).mockResolvedValueOnce('https://x/full.png');
    const res = await get('?file=full');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ url: 'https://x/full.png' });
    expect(readRenderView).not.toHaveBeenCalled();
    vi.mocked(renderFullUrl).mockResolvedValueOnce(null);
    expect((await get('?file=full')).status).toBe(404);
    expect((await get('?file=thumb')).status).toBe(400);
  });

  it('404 for a render not in the project or a malformed id', async () => {
    guard.mockResolvedValue(permitted(['view_projects']));
    vi.mocked(readRenderView).mockResolvedValueOnce(null);
    expect((await get()).status).toBe(404);
    expect((await get('', 'not-a-uuid')).status).toBe(404);
  });

  it('PATCH sets the code and name with a render tier switch', async () => {
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_fast_renders']));
    vi.mocked(updateRenderLabel).mockResolvedValueOnce({ ok: true, code: 'K05', name: 'Island' });
    const res = await patch({ code: 'K-05', name: 'Island' });
    expect(guard).toHaveBeenCalledWith(['run_fast_renders', 'run_standard_renders', 'run_photoreal_renders']);
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ code: 'K05', name: 'Island' });
    expect(vi.mocked(updateRenderLabel).mock.calls[0]?.slice(1)).toEqual([R, { code: 'K-05', name: 'Island' }]);
  });

  it('PATCH refusals: 409 code taken, 403 no tier switch, 404 other project, 400 empty body', async () => {
    guard.mockResolvedValue(permitted(['view_projects', 'run_standard_renders']));
    vi.mocked(updateRenderLabel).mockResolvedValueOnce({ ok: false, code: 'render_code_taken' });
    const taken = await patch({ code: 'F01' });
    expect(taken.status).toBe(409);
    expect(((await taken.json()) as { error: { code: string } }).error.code).toBe('render_code_taken');
    vi.mocked(updateRenderLabel).mockResolvedValueOnce({ ok: false, code: 'permission_denied' });
    expect((await patch({ code: 'F02' })).status).toBe(403);
    expect((await patch({ code: 'F02' }, OTHER)).status).toBe(404);
    expect((await patch({})).status).toBe(400);
  });
});

// EZD-1714 (AC-EZD-1714-5 "provider cost is never shown to company members"; AC-EZD-1714-4 Worth Properties is not on
// credits): See company costs does not bring the cost to a company on credits or in its trial.
describe('EZD-1714 render view route: no provider cost for a company on credits', () => {
  afterEach(() => vi.clearAllMocks());
  const withCost = () =>
    vi.mocked(readRenderView).mockResolvedValue({ id: R, costUsd: 0.12, comments: [] } as never);

  it('AC-EZD-1714-5 on credits, in the trial or with a failed credit read: no costUsd with See company costs', async () => {
    for (const mode of ['credits', 'trial', 'failed'] as const) {
      withCost();
      guard.mockResolvedValueOnce(permitted(['view_projects', 'see_company_costs']));
      if (mode === 'failed') vi.mocked(loadRenderCredits).mockRejectedValueOnce(new Error('down'));
      else vi.mocked(loadRenderCredits).mockResolvedValueOnce({ mode } as never);
      const res = await get();
      expect(res.status, mode).toBe(200);
      expect(await res.json(), mode).toEqual({ id: R, comments: [] });
    }
  });

  it('AC-EZD-1714-4 a company not on credits keeps the cost with See company costs', async () => {
    withCost();
    guard.mockResolvedValueOnce(permitted(['view_projects', 'see_company_costs']));
    expect(await (await get()).json()).toEqual({ id: R, costUsd: 0.12, comments: [] });
  });
});
