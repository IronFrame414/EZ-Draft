// EZD-721: GET /api/projects/[id]/exports?job=<id> answers a signed link per file of a finished export job of this
// project, named for download; without Export it is 403; a job of another project or kind, not done, or with a file
// outside its own folder is 404 and signs nothing. Mock pattern of route.test.ts (EZD-715).
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
const job = vi.fn();
const from = vi.fn();
vi.mock('../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({
    from: (table: string) => {
      from(table);
      return { select: () => ({ eq: () => ({ maybeSingle: job }) }) };
    },
  }),
}));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/storage/objects', () => ({
  signedDownloadUrl: vi.fn(async (_c: unknown, t: { path: string }) => `https://st.example/sign/exports/${t.path}?token=t`),
}));

import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { signedDownloadUrl } from '../../../../../server/storage/objects';
import { GET } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const T = '33333333-3333-4333-8333-333333333333';
const J = '44444444-4444-4444-8444-444444444444';
const U = '55555555-5555-4555-8555-555555555555';

const call = (jobId: string = J, id = P) =>
  GET(new Request(`http://localhost/api/projects/${id}/exports?job=${jobId}`), {
    params: Promise.resolve({ id }),
  });

const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: { appUserId: U }, ctx: {} } as never);

const done = (over: Record<string, unknown> = {}) => ({
  data: {
    id: J,
    tenant_id: T,
    project_id: P,
    kind: 'export',
    status: 'done',
    created_by: U,
    result: {
      files: [
        { name: '336 Golfview Rd buildingplans.pdf', key: 'combined', sheets: ['A1.0'], bucket: 'exports', path: `${T}/${P}/${J}/combined.pdf` },
      ],
    },
    ...over,
  },
  error: null,
});

describe('EZD-721 export files route', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('answers a signed link per file of a finished export, with the file name to save as', async () => {
    signedIn();
    job.mockResolvedValueOnce(done());
    const res = await call();
    expect(res.status).toBe(200);
    expect(requireApiPermission).toHaveBeenCalledWith('export');
    expect(requirePermission).toHaveBeenCalledWith({}, 'export', { projectId: P });
    expect(from).toHaveBeenCalledWith('job');
    const body = (await res.json()) as { files: { name: string; url: string }[] };
    expect(body.files).toHaveLength(1);
    expect(body.files[0]!.name).toBe('336 Golfview Rd buildingplans.pdf');
    const url = new URL(body.files[0]!.url);
    expect(url.pathname).toBe(`/sign/exports/${T}/${P}/${J}/combined.pdf`);
    expect(url.searchParams.get('download')).toBe('336 Golfview Rd buildingplans.pdf');
    expect(res.headers.get('cache-control')).toBe('no-store');
  });

  it('is 403 without Export and reads nothing', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }) as never,
    );
    expect((await call()).status).toBe(403);
    expect(job).not.toHaveBeenCalled();
  });

  it('is 403 for a project outside the caller scope', async () => {
    signedIn();
    vi.mocked(requirePermission).mockReturnValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }) as never,
    );
    expect((await call()).status).toBe(403);
    expect(job).not.toHaveBeenCalled();
  });

  it('is 404 for a malformed project or job id', async () => {
    signedIn();
    expect((await call(J, 'nope')).status).toBe(404);
    signedIn();
    expect((await call('nope')).status).toBe(404);
    expect(job).not.toHaveBeenCalled();
  });

  it('is 404 and signs nothing for a hidden job, another project, another kind, one another member started, or one not done', async () => {
    for (const row of [
      { data: null, error: null },
      done({ project_id: OTHER }),
      done({ kind: 'render' }),
      done({ created_by: '66666666-6666-4666-8666-666666666666' }),
      done({ status: 'running' }),
      done({ status: 'failed' }),
    ]) {
      signedIn();
      job.mockResolvedValueOnce(row);
      const res = await call();
      expect(res.status).toBe(404);
      expect(((await res.json()) as { error: { code: string } }).error.code).toBe('job_not_found');
    }
    expect(signedDownloadUrl).not.toHaveBeenCalled();
  });

  it('is 404 and signs nothing when a file lies outside the job folder', async () => {
    for (const path of [`${T}/${OTHER}/${J}/combined.pdf`, `${T}/${P}/${J}/../x.pdf`]) {
      signedIn();
      job.mockResolvedValueOnce(
        done({ result: { files: [{ name: 'a.pdf', key: 'combined', sheets: [], bucket: 'exports', path }] } }),
      );
      expect((await call()).status).toBe(404);
    }
    expect(signedDownloadUrl).not.toHaveBeenCalled();
  });

  it('is 500 when the database read fails', async () => {
    signedIn();
    job.mockResolvedValueOnce({ data: null, error: new Error('down') });
    expect((await call()).status).toBe(500);
  });
});
