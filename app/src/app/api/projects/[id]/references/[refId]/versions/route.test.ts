// EZD-908 (S11 Permissions "Upload reference, upload new version ...: Upload references"; S11 Upload new version;
// S11 Decisions 1 "Neither changes model objects"; vault/build/assumptions/EZD-908.md Settled "Upload new version",
// "From [Architect]"): the new-version route. Upload references is checked first; a malformed id is 404 and a body
// that is not exactly `{ sourceFileId, revLabel, sourceName? }` 400, before any read; a reference or file the caller
// cannot see here is 404, a file not finished or not a DXF drawing 409; otherwise only the reference_convert job is
// queued, naming the reference (versionOf), the letter and the From name. Mock pattern of the alignment route test.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
const rows: { reference: unknown; file: unknown } = { reference: null, file: null };
vi.mock('../../../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({
    from: (table: string) => {
      const chain = {
        select: () => chain,
        eq: () => chain,
        maybeSingle: async () => ({
          data: table === 'reference_drawing' ? rows.reference : null,
          error: null,
        }),
      };
      return chain;
    },
  }),
}));
vi.mock('../../../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
// The file is read through the source_file helper (EZD-322 U1 (g)).
vi.mock('../../../../../../../server/storage/source-files', () => ({
  readSourceFileRefs: vi.fn(async (_db: unknown, ids: string[]) => {
    const f = rows.file as {
      id: string;
      kind: string;
      uploaded_at: string | null;
      project?: string;
    } | null;
    const map = new Map<string, { projectId: string; kind: string; uploaded: boolean }>();
    if (f && ids.includes(f.id))
      map.set(f.id.toLowerCase(), {
        projectId: f.project ?? '11111111-1111-4111-8111-111111111111',
        kind: f.kind,
        uploaded: f.uploaded_at !== null,
      });
    return map;
  }),
}));
vi.mock('../../../../../../../server/jobs/enqueue', () => ({
  enqueueJob: vi.fn(async () => ({ id: 'job-1' })),
}));

import { enqueueJob } from '../../../../../../../server/jobs/enqueue';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const R = '22222222-2222-4222-8222-222222222222';
const S = '33333333-3333-4333-8333-333333333333';

const call = (body: unknown, id = P, refId = R) =>
  POST(
    new Request(`http://localhost/api/projects/${id}/references/${refId}/versions`, {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id, refId }) },
  );
const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: {}, ctx: {} } as never);

describe('EZD-908 reference versions route', () => {
  afterEach(() => {
    vi.clearAllMocks();
    rows.reference = null;
    rows.file = null;
  });

  it('EZD-908 queues the conversion of the uploaded DXF as the next version, not stored', async () => {
    signedIn();
    rows.reference = { id: R };
    rows.file = { id: S, kind: 'dxf', uploaded_at: '2026-12-02T10:00:00Z' };
    const res = await call({ sourceFileId: S, revLabel: 'C', sourceName: ' Smith Architects ' });
    expect(res.status).toBe(202);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ jobId: 'job-1' });
    expect(requireApiPermission).toHaveBeenCalledWith('upload_references');
    expect(requirePermission).toHaveBeenCalledWith({}, 'upload_references', { projectId: P });
    expect(enqueueJob).toHaveBeenCalledTimes(1);
    expect(vi.mocked(enqueueJob).mock.calls[0]![1]).toEqual({
      kind: 'reference_convert',
      projectId: P,
      payload: { sourceFileId: S, revLabel: 'C', versionOf: R, sourceName: 'Smith Architects' },
    });
  });

  it('EZD-908 a blank From name is left out', async () => {
    signedIn();
    rows.reference = { id: R };
    rows.file = { id: S, kind: 'dxf', uploaded_at: '2026-12-02T10:00:00Z' };
    expect((await call({ sourceFileId: S, revLabel: 'C', sourceName: '  ' })).status).toBe(202);
    expect(vi.mocked(enqueueJob).mock.calls[0]![1].payload).toEqual({
      sourceFileId: S,
      revLabel: 'C',
      versionOf: R,
    });
  });

  it('EZD-908 without Upload references the route answers the refusal and queues nothing', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }),
    );
    expect((await call({ sourceFileId: S, revLabel: 'C' })).status).toBe(403);
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('EZD-908 a malformed id is 404 and a bad body 400, before any job', async () => {
    signedIn();
    expect((await call({ sourceFileId: S, revLabel: 'C' }, 'nope')).status).toBe(404);
    signedIn();
    expect((await call({ sourceFileId: S, revLabel: 'C' }, P, 'nope')).status).toBe(404);
    for (const body of [
      'not json',
      { sourceFileId: S },
      { sourceFileId: 'nope', revLabel: 'C' },
      { sourceFileId: S, revLabel: 'c' },
      { sourceFileId: S, revLabel: '' },
      { sourceFileId: S, revLabel: 'ABCD' },
      { sourceFileId: S, revLabel: 'C', sourceName: 'x'.repeat(121) },
      { sourceFileId: S, revLabel: 'C', layers: [] },
    ]) {
      signedIn();
      expect((await call(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('EZD-908 a reference or file not seen here is 404; a file not finished or not a drawing is 409', async () => {
    signedIn();
    rows.file = { id: S, kind: 'dxf', uploaded_at: '2026-12-02T10:00:00Z' };
    expect((await call({ sourceFileId: S, revLabel: 'C' })).status).toBe(404);
    signedIn();
    rows.reference = { id: R };
    rows.file = null;
    expect((await call({ sourceFileId: S, revLabel: 'C' })).status).toBe(404);
    signedIn();
    rows.file = { id: S, kind: 'dxf', uploaded_at: '2026-12-02T10:00:00Z', project: R };
    expect((await call({ sourceFileId: S, revLabel: 'C' })).status).toBe(404);
    signedIn();
    rows.file = { id: S, kind: 'dxf', uploaded_at: null };
    expect((await call({ sourceFileId: S, revLabel: 'C' })).status).toBe(409);
    signedIn();
    rows.file = { id: S, kind: 'pdf', uploaded_at: '2026-12-02T10:00:00Z' };
    expect((await call({ sourceFileId: S, revLabel: 'C' })).status).toBe(409);
    expect(enqueueJob).not.toHaveBeenCalled();
  });
});
