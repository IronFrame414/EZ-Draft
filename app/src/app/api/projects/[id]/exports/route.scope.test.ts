// EZD-735 (AC-EZD-735-1; vault/build/assumptions/EZD-735.md Settled "Pick the working copy or any sent Version N or
// Rev N"; "needing Export permission"): POST { scope: { versionId } } queues the Scope PDF run of the export job, for
// the working copy (null) or a sent version or issued revision of the project as the member's session reads them;
// any other version is 404 and queues nothing; without Export it is 403. GET ?scope=versions lists those versions,
// newest first, for the dialog's Version select. Mock pattern of route.test.ts (EZD-715).
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
const project = vi.fn();
vi.mock('../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: project }) }) }),
  }),
}));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/jobs/enqueue', () => ({
  enqueueJob: vi.fn(async () => ({ id: 'job-1' })),
}));
vi.mock('../../../../../server/jobs/pdf-export/scope-versions', () => ({
  readScopeVersions: vi.fn(),
}));

import { enqueueJob } from '../../../../../server/jobs/enqueue';
import { readScopeVersions } from '../../../../../server/jobs/pdf-export/scope-versions';
import { requireApiPermission } from '../../../../../server/permissions';
import { GET, POST } from './route';


// EZD-736: the body with acknowledged: true added, unless it is not an object or already says.
const ticked = (body: unknown): unknown =>
  typeof body === 'object' && body !== null && !Array.isArray(body) && !('acknowledged' in body)
    ? { acknowledged: true, ...body }
    : body;
const P = '11111111-1111-4111-8111-111111111111';
const U = '55555555-5555-4555-8555-555555555555';
const V1 = '22222222-2222-4222-8222-222222222222';
const R0 = '33333333-3333-4333-8333-333333333333';
const OTHER = '44444444-4444-4444-8444-444444444444';

// Oldest first, as readScopeVersions answers.
const VERSIONS = [
  { id: R0, kind: 'revision', no: 0, description: null, createdAt: '2026-11-20T10:00:00Z' },
  { id: V1, kind: 'version', no: 1, description: null, createdAt: '2026-11-22T10:00:00Z' },
];

const post = (body: unknown, id = P) =>
  POST(
    new Request(`http://localhost/api/projects/${id}/exports`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // EZD-736: every export carries the responsibility tick; ticked() leaves a body that is not an object as it is.
      body: JSON.stringify(ticked(body)),
    }),
    { params: Promise.resolve({ id }) },
  );
const get = (id = P) =>
  GET(new Request(`http://localhost/api/projects/${id}/exports?scope=versions`), {
    params: Promise.resolve({ id }),
  });

const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: { appUserId: U }, ctx: {} } as never);
const denied = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce(
    Response.json({ error: { code: 'permission_denied' } }, { status: 403 }) as never,
  );

describe('EZD-735 Scope PDF export route', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('AC-EZD-735-1 queues the Scope PDF of a revision of the project', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: { id: P }, error: null });
    vi.mocked(readScopeVersions).mockResolvedValueOnce(VERSIONS as never);
    const res = await post({ scope: { versionId: R0 } });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ jobId: 'job-1' });
    expect(requireApiPermission).toHaveBeenCalledWith('export');
    expect(enqueueJob).toHaveBeenCalledWith(expect.anything(), {
      kind: 'export',
      projectId: P,
      payload: { scope: { versionId: R0 } },
    });
  });

  it('queues the working copy without reading the versions', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: { id: P }, error: null });
    expect((await post({ scope: { versionId: null } })).status).toBe(202);
    expect(readScopeVersions).not.toHaveBeenCalled();
    expect(enqueueJob).toHaveBeenCalledWith(expect.anything(), {
      kind: 'export',
      projectId: P,
      payload: { scope: { versionId: null } },
    });
  });

  it('is 404 for a version that is not a sent version or revision of the project', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: { id: P }, error: null });
    vi.mocked(readScopeVersions).mockResolvedValueOnce(VERSIONS as never);
    const res = await post({ scope: { versionId: OTHER } });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('version_not_found');
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('is 403 without Export and 400 for a malformed body', async () => {
    denied();
    expect((await post({ scope: { versionId: null } })).status).toBe(403);
    signedIn();
    expect((await post({ scope: { versionId: 'nope' } })).status).toBe(400);
    signedIn();
    expect((await post({ scope: { versionId: null }, set: 'permit' })).status).toBe(400);
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('lists the versions newest first for the Version select', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: { id: P }, error: null });
    vi.mocked(readScopeVersions).mockResolvedValueOnce(VERSIONS.map((v) => ({ ...v })) as never);
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({
      versions: [
        { id: V1, kind: 'version', no: 1 },
        { id: R0, kind: 'revision', no: 0 },
      ],
    });
  });

  it('the list is 403 without Export and 404 for a project the caller cannot see', async () => {
    denied();
    expect((await get()).status).toBe(403);
    signedIn();
    expect((await get('nope')).status).toBe(404);
    signedIn();
    project.mockResolvedValueOnce({ data: null, error: null });
    expect((await get()).status).toBe(404);
    expect(readScopeVersions).not.toHaveBeenCalled();
  });
});
