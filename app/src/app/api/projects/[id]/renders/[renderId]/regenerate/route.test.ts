// EZD-1113 (S08b Permissions "Mark area to fix, Fix marked area, Regenerate: the render permission for the tier used";
// S08b Validation "Fix marked area requires a mask"; S08b Events "render.requested (new) on Fix marked area or
// Regenerate"; AC-EZD-1113-2). The regenerate route: the body is checked before any write, each step calls its
// server function with the URL's render as the source, refusals map to their statuses, and render.requested is written
// once per queued render (never for the Fix start, which queues nothing).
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
vi.mock('../../../../../../../server/events', () => ({ emit: vi.fn(async () => ({})) }));
vi.mock('../../../../../../../server/renders/regenerate', async (actual) => ({
  ...(await actual<typeof import('../../../../../../../server/renders/regenerate')>()),
  startFix: vi.fn(),
  queueFix: vi.fn(),
  regenerate: vi.fn(),
  renderSettings: vi.fn(),
}));

import type { PermissionKey } from '../../../../../../../lib/permissions/catalog';
import { emit } from '../../../../../../../server/events';
import { requireApiPermission } from '../../../../../../../server/permissions';
import {
  queueFix,
  regenerate,
  renderSettings,
  startFix,
} from '../../../../../../../server/renders/regenerate';
import { GET, POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const Q = '55555555-5555-4555-8555-555555555555';
const SRC = '22222222-2222-4222-8222-222222222222';
const NEW = '77777777-7777-4777-8777-777777777777';
const U = '33333333-3333-4333-8333-333333333333';
const T = '66666666-6666-4666-8666-666666666666';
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

const post = (body: unknown, id = P, renderId = SRC) =>
  POST(
    new Request(`http://localhost/api/projects/${id}/renders/${renderId}/regenerate`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id, renderId }) },
  );
const get = (id = P, renderId = SRC) =>
  GET(new Request(`http://localhost/api/projects/${id}/renders/${renderId}/regenerate`), {
    params: Promise.resolve({ id, renderId }),
  });

const OPTION = 'aaaaaaaa-0000-4000-8000-00000000000a';
const QUEUED = {
  ok: true as const,
  renderId: NEW,
  renderNo: 4,
  jobId: 'job-1',
  tier: 'standard' as const,
  tenantId: T,
  // EZD-1118: the source's design option, which render.requested names.
  designOptionId: OPTION,
};

describe('EZD-1113 regenerate route', () => {
  afterEach(() => vi.clearAllMocks());

  it('asks for any Run <tier> renders switch and checks the body before any write', async () => {
    for (const bad of [
      null,
      {},
      { mode: 'redo' },
      { mode: 'regenerate', extra: 1 },
      { mode: 'fix', step: 'start' },
      { mode: 'fix', step: 'start', instructions: 'x'.repeat(2001) },
      { mode: 'fix', step: 'queue', renderId: 'nope' },
    ]) {
      guard.mockResolvedValueOnce(permitted(['view_projects', 'run_standard_renders']));
      expect((await post(bad)).status).toBe(400);
    }
    expect(guard).toHaveBeenCalledWith([
      'run_fast_renders',
      'run_standard_renders',
      'run_photoreal_renders',
    ]);
    expect(startFix).not.toHaveBeenCalled();
    expect(regenerate).not.toHaveBeenCalled();
    expect(queueFix).not.toHaveBeenCalled();
  });

  it('AC-EZD-1113-2 Regenerate queues a new render from the URL render and writes render.requested', async () => {
    vi.mocked(regenerate).mockResolvedValueOnce(QUEUED);
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_standard_renders']));
    const res = await post({ mode: 'regenerate' });
    expect(res.status).toBe(202);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(vi.mocked(regenerate).mock.calls[0]?.[1]).toEqual({ projectId: P, sourceId: SRC });
    expect(await res.json()).toEqual({ renderId: NEW, renderNo: 4, jobId: 'job-1' });
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      'render.requested',
      { renderId: NEW, designOptionId: OPTION, tier: 'standard', count: 1 },
      { tenantId: T, projectId: P, actorId: U },
    );
  });

  it('AC-EZD-1113-2 Fix starts with the typed instruction and queues once the mask is up', async () => {
    const upload = { bucket: 'renders' as const, path: `${T}/${P}/${NEW}/mask.png`, token: 'tok', url: 'u' };
    vi.mocked(startFix).mockResolvedValueOnce({
      ok: true,
      renderId: NEW,
      renderNo: 4,
      maskUpload: upload,
      frame: { width: 2400, height: 1600 },
    });
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_photoreal_renders']));
    const res = await post({ mode: 'fix', step: 'start', instructions: 'hood in plaster' });
    expect(res.status).toBe(201);
    expect(vi.mocked(startFix).mock.calls[0]?.[1]).toEqual({
      projectId: P,
      sourceId: SRC,
      instructions: 'hood in plaster',
    });
    expect(await res.json()).toEqual({
      renderId: NEW,
      renderNo: 4,
      maskUpload: upload,
      frame: { width: 2400, height: 1600 },
    });
    expect(emit).not.toHaveBeenCalled();

    vi.mocked(queueFix).mockResolvedValueOnce(QUEUED);
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_photoreal_renders']));
    const q = await post({ mode: 'fix', step: 'queue', renderId: NEW });
    expect(q.status).toBe(202);
    expect(vi.mocked(queueFix).mock.calls[0]?.[1]).toEqual({
      projectId: P,
      sourceId: SRC,
      renderId: NEW,
    });
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('refusals map to their statuses and write nothing', async () => {
    const cases = [
      ['permission_denied', 403],
      ['render_not_found', 404],
      ['render_not_finished', 409],
      ['render_mask_missing', 409],
      ['invalid_input', 400],
    ] as const;
    for (const [code, status] of cases) {
      vi.mocked(queueFix).mockResolvedValueOnce({ ok: false, code });
      guard.mockResolvedValueOnce(permitted(['view_projects', 'run_standard_renders']));
      const res = await post({ mode: 'fix', step: 'queue', renderId: NEW });
      expect(res.status).toBe(status);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe(code);
    }
    vi.mocked(regenerate).mockResolvedValueOnce({ ok: false, code: 'permission_denied' });
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_fast_renders']));
    expect((await post({ mode: 'regenerate' })).status).toBe(403);
    expect(emit).not.toHaveBeenCalled();
  });

  it("outside the member's listed projects and a malformed id are 404 before any write", async () => {
    guard.mockResolvedValueOnce(permitted(['run_standard_renders', 'view_projects'], [Q]));
    expect((await post({ mode: 'regenerate' })).status).toBe(404);
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_standard_renders']));
    expect((await post({ mode: 'regenerate' }, P, 'nope')).status).toBe(404);
    expect(regenerate).not.toHaveBeenCalled();
  });

  it('GET answers the settings for Rerun with tweak; 404 when the render is not found', async () => {
    const settings = {
      renderId: SRC,
      tier: 'standard' as const,
      cameraViewId: null,
      sitePhotoId: null,
      style: 'Golden',
      instructions: 'warm light',
      inputs: {},
      guideUrl: null,
    };
    vi.mocked(renderSettings).mockResolvedValueOnce(settings);
    guard.mockResolvedValueOnce(permitted(['view_projects']));
    const res = await get();
    expect(guard).toHaveBeenCalledWith('view_projects');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual(settings);
    vi.mocked(renderSettings).mockResolvedValueOnce(null);
    guard.mockResolvedValueOnce(permitted(['view_projects']));
    expect((await get()).status).toBe(404);
  });
});
