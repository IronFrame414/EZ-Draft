// EZD-815 (08 Exports "Detail | ... as PDF | ... | Export"; Q-0209; vault/build/assumptions/EZD-815.md Settled "Export
// entry and job": "hidden without Export. The EZD-715 job writes it ..., after the EZD-736 responsibility tick";
// AC-EZD-815-1): POST { detail: { detailId, page } } queues the detail PDF run of the export job for a live detail the
// member's session reads, once the tick is sent, and emits export.responsibility_acknowledged (detail_pdf). Without
// Export it is refused before anything is read; without the tick it is 400; a detail the session cannot read is 404.
// Mock pattern of route.markup.test.ts (EZD-911): the session client answers by table.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
const project = vi.fn();
const detail = vi.fn();
function chain(table: string) {
  const filters: Record<string, unknown> = {};
  const c = {
    select: () => c,
    eq: (k: string, v: unknown) => {
      filters[k] = v;
      return c;
    },
    maybeSingle: () => (table === 'project' ? project() : detail(table, filters)),
  };
  return c;
}
vi.mock('../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({ from: (table: string) => chain(table) }),
}));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/errors/report', () => ({
  reportError: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/jobs/enqueue', () => ({
  enqueueJob: vi.fn(async () => ({ id: 'job-1' })),
}));
vi.mock('../../../../../server/events', () => ({
  emit: vi.fn(async () => ({})),
}));

import { emit } from '../../../../../server/events';
import { enqueueJob } from '../../../../../server/jobs/enqueue';
import { requireApiPermission } from '../../../../../server/permissions';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const T = '66666666-6666-4666-8666-666666666666';
const U = '55555555-5555-4555-8555-555555555555';
const D = 'abcdefab-2222-4222-8222-222222222222';

const post = (body: unknown) =>
  POST(
    new Request(`http://localhost/api/projects/${P}/exports`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: P }) },
  );

const signedIn = () =>
  vi
    .mocked(requireApiPermission)
    .mockResolvedValueOnce({ session: { appUserId: U }, ctx: {} } as never);

describe('EZD-815 Detail (PDF) export route', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('AC-EZD-815-1 queues the 11x17 detail PDF once ticked, with the tick event (detail_pdf)', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: { id: P, tenant_id: T }, error: null });
    detail.mockResolvedValueOnce({ data: { object_id: D }, error: null });
    const res = await post({
      acknowledged: true,
      detail: { detailId: D.toUpperCase(), page: '11x17' },
    });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ jobId: 'job-1' });
    expect(requireApiPermission).toHaveBeenCalledWith('export');
    expect(detail).toHaveBeenCalledWith('model_object', {
      project_id: P,
      object_id: D,
      type: 'detail',
      deleted: false,
    });
    expect(enqueueJob).toHaveBeenCalledWith(expect.anything(), {
      kind: 'export',
      projectId: P,
      payload: { detail: { detailId: D, page: '11x17' } },
    });
    expect(vi.mocked(emit).mock.calls).toEqual([
      [
        'export.responsibility_acknowledged',
        { action: 'export', output: 'detail_pdf', jobId: 'job-1' },
        { tenantId: T, projectId: P, actorId: U },
      ],
    ]);
  });

  it('takes 24x36 and phone too, and refuses any other page', async () => {
    for (const page of ['24x36', 'phone']) {
      signedIn();
      project.mockResolvedValueOnce({ data: { id: P, tenant_id: T }, error: null });
      detail.mockResolvedValueOnce({ data: { object_id: D }, error: null });
      expect((await post({ acknowledged: true, detail: { detailId: D, page } })).status).toBe(202);
    }
    signedIn();
    expect(
      (await post({ acknowledged: true, detail: { detailId: D, page: 'letter' } })).status,
    ).toBe(400);
  });

  it('is refused without Export before anything is read or queued', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(
      Response.json({ error: { code: 'forbidden' } }, { status: 403 }) as never,
    );
    const res = await post({ acknowledged: true, detail: { detailId: D, page: '11x17' } });
    expect(res.status).toBe(403);
    expect(project).not.toHaveBeenCalled();
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('is 400 without the responsibility tick, and queues nothing', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: { id: P, tenant_id: T }, error: null });
    const res = await post({ detail: { detailId: D, page: '11x17' } });
    expect(res.status).toBe(400);
    expect(enqueueJob).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('is 404 for a detail the session cannot read, and queues nothing', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: { id: P, tenant_id: T }, error: null });
    detail.mockResolvedValueOnce({ data: null, error: null });
    const res = await post({ acknowledged: true, detail: { detailId: D, page: '11x17' } });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('detail_not_found');
    expect(enqueueJob).not.toHaveBeenCalled();
  });
});
