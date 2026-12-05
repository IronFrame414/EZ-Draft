// EZD-911 (S11 Export markup "Runs export job ... Requires Export"; Q-0209; vault/build/assumptions/EZD-911.md Settled
// "Flow"): POST { markup: { versionId, format } } queues the markup run of the export job for a ready version the
// member's session reads (a version RLS hides, of another company or project, is 404 and queues nothing); the PDF
// overlay needs the responsibility tick and emits export.responsibility_acknowledged (markup_pdf); the DXF layer emits
// none; both emit markup.exported with the reference, the version's number, the format and the clouds and comments.
// Mock pattern of route.test.ts (EZD-715): the session client answers by table.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
const project = vi.fn();
const version = vi.fn();
const markupCount = vi.fn();
// A chain whose filters are kept, ending in maybeSingle (one row) or awaited (a head count).
function chain(table: string) {
  const filters: Record<string, unknown> = {};
  const c = {
    select: () => c,
    eq: (k: string, v: unknown) => {
      filters[k] = v;
      return c;
    },
    maybeSingle: () => (table === 'project' ? project() : version(filters)),
    then: (resolve: (v: unknown) => unknown, reject: (e: unknown) => unknown) =>
      Promise.resolve(markupCount(filters)).then(resolve, reject),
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
import { reportError } from '../../../../../server/errors/report';
import { requireApiPermission } from '../../../../../server/permissions';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const T = '66666666-6666-4666-8666-666666666666';
const U = '55555555-5555-4555-8555-555555555555';
const REF = '22222222-2222-4222-8222-222222222222';
const V3 = '33333333-3333-4333-8333-333333333333';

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
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: { appUserId: U }, ctx: {} } as never);

// Version 3 of reference REF, ready; 2 clouds and 3 comments on the reference.
function readyVersion() {
  project.mockResolvedValueOnce({ data: { id: P, tenant_id: T }, error: null });
  version.mockResolvedValueOnce({
    data: { id: V3, reference_id: REF, version_no: 3, status: 'ready' },
    error: null,
  });
  markupCount.mockImplementation((f: Record<string, unknown>) => ({
    count: f.target_id === REF && f.target === 'reference' ? (f.kind === 'cloud' ? 2 : f.kind === 'comment' ? 3 : 0) : 0,
    error: null,
  }));
}

describe('EZD-911 Export markup route', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('queues the DXF layer run, with markup.exported and no tick event', async () => {
    signedIn();
    readyVersion();
    const res = await post({ markup: { versionId: V3, format: 'dxf' } });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ jobId: 'job-1' });
    expect(requireApiPermission).toHaveBeenCalledWith('export');
    expect(version).toHaveBeenCalledWith(expect.objectContaining({ project_id: P, id: V3 }));
    expect(enqueueJob).toHaveBeenCalledWith(expect.anything(), {
      kind: 'export',
      projectId: P,
      payload: { markup: { versionId: V3, format: 'dxf' } },
    });
    expect(vi.mocked(emit).mock.calls).toEqual([
      [
        'markup.exported',
        { referenceId: REF, version: 3, format: 'dxf', counts: { clouds: 2, comments: 3 } },
        { tenantId: T, projectId: P, actorId: U },
      ],
    ]);
  });

  it('queues the PDF overlay once ticked, with the tick event (markup_pdf) and markup.exported', async () => {
    signedIn();
    readyVersion();
    const res = await post({ acknowledged: true, markup: { versionId: V3, format: 'pdf' } });
    expect(res.status).toBe(202);
    expect(enqueueJob).toHaveBeenCalledWith(expect.anything(), {
      kind: 'export',
      projectId: P,
      payload: { markup: { versionId: V3, format: 'pdf' } },
    });
    expect(vi.mocked(emit).mock.calls).toEqual([
      ['export.responsibility_acknowledged', { action: 'export', output: 'markup_pdf', jobId: 'job-1' }, { tenantId: T, projectId: P, actorId: U }],
      [
        'markup.exported',
        { referenceId: REF, version: 3, format: 'pdf', counts: { clouds: 2, comments: 3 } },
        { tenantId: T, projectId: P, actorId: U },
      ],
    ]);
  });

  it('refuses the PDF overlay without the tick (Q-0209) and queues nothing', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: { id: P, tenant_id: T }, error: null });
    const res = await post({ markup: { versionId: V3, format: 'pdf' } });
    expect(res.status).toBe(400);
    expect(enqueueJob).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('is 404 for a version the session cannot read (another company or project) or not ready', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: { id: P, tenant_id: T }, error: null });
    version.mockResolvedValueOnce({ data: null, error: null });
    const hidden = await post({ markup: { versionId: V3, format: 'dxf' } });
    expect(hidden.status).toBe(404);
    expect((await hidden.json()).error.code).toBe('reference_not_found');

    signedIn();
    project.mockResolvedValueOnce({ data: { id: P, tenant_id: T }, error: null });
    version.mockResolvedValueOnce({ data: { id: V3, reference_id: REF, version_no: 3, status: 'failed' }, error: null });
    expect((await post({ markup: { versionId: V3, format: 'dxf' } })).status).toBe(404);
    expect(enqueueJob).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('is 403 without Export and 400 for a format other than PDF or DXF', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }) as never,
    );
    expect((await post({ markup: { versionId: V3, format: 'dxf' } })).status).toBe(403);
    signedIn();
    expect((await post({ markup: { versionId: V3, format: 'dwg' } })).status).toBe(400);
    signedIn();
    expect((await post({ markup: { versionId: 'v3', format: 'dxf' } })).status).toBe(400);
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('still exports when the event log write fails', async () => {
    signedIn();
    readyVersion();
    vi.mocked(emit).mockRejectedValueOnce(new Error('log down'));
    expect((await post({ markup: { versionId: V3, format: 'dxf' } })).status).toBe(202);
    expect(reportError).toHaveBeenCalledWith(new Error('markup_exported_emit_failed'), expect.anything());
  });
});
