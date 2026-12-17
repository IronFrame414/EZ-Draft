// EZD-922a (S11 States "Empty: ... prompt to upload DXF", "Unreadable file: ... Upload again"; S11 Permissions
// "Upload reference ...: Upload references"; vault/build/assumptions/EZD-922a.md Settled "Empty and error", "Events"
// (this ticket adds no event)): POST on the references route queues the first reference's conversion. Order: 401/403
// from the guard (Upload references), 404 for a malformed id, the scope check, 400 for a body that is not exactly
// { sourceFileId, revLabel }, 404 for a file not of this project, 409 for a file not finished or not a DXF, then
// 202 { jobId }. Mock pattern of the versions route test (EZD-908).
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
const fileRow = vi.hoisted(() => ({
  current: null as { projectId: string; kind: string; uploaded: boolean } | null,
}));
// EZD-2180: the route reads the project's tenant (for reference.uploaded) with the file; null is a project the
// caller cannot see.
const projectRow = vi.hoisted(() => ({
  current: { tenant_id: 'tenant-1' } as { tenant_id: string } | null,
  reads: [] as unknown[][],
}));
const projectRead = vi.hoisted(() => ({
  from: (table: string) => ({
    select: (columns: string) => ({
      eq: (column: string, value: string) => ({
        maybeSingle: async () => {
          projectRow.reads.push([table, columns, column, value]);
          return { data: projectRow.current, error: null };
        },
      }),
    }),
  }),
}));
vi.mock('../../../../../server/auth/supabase-server', () => ({ createSessionClient: () => projectRead }));
vi.mock('../../../../../server/events', () => ({ emit: vi.fn(async () => ({})) }));
vi.mock('../../../../../server/errors/report', () => ({ reportError: vi.fn(async () => {}) }));
vi.mock('../../../../../server/storage/source-files', () => ({
  readSourceFileRefs: vi.fn(async (_db: unknown, ids: readonly string[]) =>
    fileRow.current === null ? new Map() : new Map([[ids[0]!.toLowerCase(), fileRow.current]]),
  ),
}));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/references/reference-read', () => ({
  listProjectReferences: vi.fn(),
}));
vi.mock('../../../../../server/jobs/enqueue', () => ({
  enqueueJob: vi.fn(async () => ({ id: 'job-1' })),
}));

import { reportError } from '../../../../../server/errors/report';
import { emit } from '../../../../../server/events';
import { enqueueJob } from '../../../../../server/jobs/enqueue';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const T = '22222222-2222-4222-8222-222222222222';
const F = '33333333-3333-4333-8333-333333333333';
const U = '44444444-4444-4444-8444-444444444444';
const call = (body: unknown, id = P) =>
  POST(
    new Request(`http://localhost/api/projects/${id}/references`, {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({
    session: { appUserId: U },
    ctx: {},
  } as never);
const dxf = (over: Partial<{ projectId: string; kind: string; uploaded: boolean }> = {}) => ({
  projectId: P,
  kind: 'dxf',
  uploaded: true,
  ...over,
});

describe('EZD-922a references route POST (Upload DXF)', () => {
  afterEach(() => {
    vi.clearAllMocks();
    fileRow.current = null;
    projectRow.current = { tenant_id: 'tenant-1' };
    projectRow.reads = [];
  });

  it('queues the conversion of an uploaded DXF of this project', async () => {
    signedIn();
    fileRow.current = dxf();
    const res = await call({ sourceFileId: F, revLabel: 'A' });
    expect(res.status).toBe(202);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ jobId: 'job-1' });
    expect(requireApiPermission).toHaveBeenCalledWith('upload_references');
    expect(requirePermission).toHaveBeenCalledWith({}, 'upload_references', { projectId: P });
    expect(vi.mocked(enqueueJob).mock.calls[0]![1]).toEqual({
      kind: 'reference_convert',
      projectId: P,
      payload: { sourceFileId: F, revLabel: 'A' },
    });
  });

  it('refuses before reading: the guard answer, a malformed id, a project out of scope', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(
      Response.json({}, { status: 403 }) as never,
    );
    expect((await call({ sourceFileId: F, revLabel: 'A' })).status).toBe(403);
    signedIn();
    expect((await call({ sourceFileId: F, revLabel: 'A' }, 'nope')).status).toBe(404);
    signedIn();
    vi.mocked(requirePermission).mockReturnValueOnce(Response.json({}, { status: 403 }) as never);
    expect((await call({ sourceFileId: F, revLabel: 'A' })).status).toBe(403);
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('400 for a body that is not exactly { sourceFileId, revLabel }', async () => {
    for (const body of [
      'not json',
      {},
      { sourceFileId: 'x', revLabel: 'A' },
      { sourceFileId: F, revLabel: 'a b' },
      { sourceFileId: F, revLabel: 'A', extra: 1 },
    ]) {
      signedIn();
      fileRow.current = dxf();
      expect((await call(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('404 for a file the caller cannot see here, 409 for a file not finished or not a DXF', async () => {
    signedIn();
    fileRow.current = null;
    expect((await call({ sourceFileId: F, revLabel: 'A' })).status).toBe(404);
    signedIn();
    fileRow.current = dxf({ projectId: T });
    expect((await call({ sourceFileId: F, revLabel: 'A' })).status).toBe(404);
    signedIn();
    fileRow.current = dxf({ uploaded: false });
    expect((await call({ sourceFileId: F, revLabel: 'A' })).status).toBe(409);
    signedIn();
    fileRow.current = dxf({ kind: 'pdf' });
    expect((await call({ sourceFileId: F, revLabel: 'A' })).status).toBe(409);
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  // EZD-2180 (AC-EZD-2180-2, AC-EZD-2180-3 the event; S11 Events "reference.uploaded (new)"): every Upload DXF and Upload again writes the event.
  it('EZD-2180 emits reference.uploaded once the conversion is queued, on the project, by the member', async () => {
    signedIn();
    fileRow.current = dxf();
    const res = await call({ sourceFileId: F, revLabel: 'A' });
    expect(res.status).toBe(202);
    expect(projectRow.reads).toEqual([['project', 'tenant_id', 'id', P]]);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      'reference.uploaded',
      { projectId: P, sourceFileId: F, fileKind: 'dxf', revLabel: 'A', jobId: 'job-1' },
      { tenantId: 'tenant-1', projectId: P, actorId: U },
    );
    expect(vi.mocked(enqueueJob).mock.invocationCallOrder[0]!).toBeLessThan(
      vi.mocked(emit).mock.invocationCallOrder[0]!,
    );
  });

  it('EZD-2180 a failed event write is reported and the upload still answers 202', async () => {
    signedIn();
    fileRow.current = dxf();
    vi.mocked(emit).mockRejectedValueOnce(new Error('sink down'));
    const res = await call({ sourceFileId: F, revLabel: 'B' });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ jobId: 'job-1' });
    expect(reportError).toHaveBeenCalledWith(new Error('reference_uploaded_emit_failed'), {
      source: 'function',
      location: '/api/projects/[id]/references',
    });
  });

  it('EZD-2180 no event when nothing is queued, and 404 for a project the caller cannot read', async () => {
    signedIn();
    fileRow.current = dxf({ kind: 'pdf' });
    expect((await call({ sourceFileId: F, revLabel: 'A' })).status).toBe(409);
    signedIn();
    fileRow.current = dxf();
    projectRow.current = null;
    expect((await call({ sourceFileId: F, revLabel: 'A' })).status).toBe(404);
    expect(enqueueJob).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });
});
