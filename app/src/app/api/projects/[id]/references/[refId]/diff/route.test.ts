// EZD-909b (S11 Permissions "View: View projects"; AC-EZD-909b-2; vault/build/assumptions/EZD-909b.md Settled "A pair
// still building, or failed"): the reference diff route. View projects is checked first; a malformed id is 404 and a
// bad query or body 400, before any read; a pair that is not two ready versions of this reference is 404 and queues
// nothing. GET reads only; POST asks for the pair (request_reference_diff) and then reads it. Mock pattern of the
// alignment route test.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
vi.mock('../../../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({ member: true }),
}));
vi.mock('../../../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../../../server/references/reference-diff', () => ({
  isReferencePair: vi.fn(),
  readReferenceDiff: vi.fn(),
  requestReferenceDiff: vi.fn(),
}));

import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import {
  isReferencePair,
  readReferenceDiff,
  requestReferenceDiff,
} from '../../../../../../../server/references/reference-diff';
import { GET, POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const R = '22222222-2222-4222-8222-222222222222';
const B = '33333333-3333-4333-8333-333333333333';
const C = '44444444-4444-4444-8444-444444444444';
const READ = {
  id: '55555555-5555-4555-8555-555555555555',
  status: 'ready',
  error: null,
  changes: [],
  affectedMarkupIds: [],
  affectedObjectIds: [],
  toleranceUsed: 0.5,
  builtAt: '2026-12-04T10:00:00Z',
  jobId: null,
  toleranceSet: true,
};

const params = (id = P, refId = R) => ({ params: Promise.resolve({ id, refId }) });
const get = (query: string, id = P, refId = R) =>
  GET(
    new Request(`http://localhost/api/projects/${id}/references/${refId}/diff${query}`),
    params(id, refId),
  );
const post = (body: unknown, id = P, refId = R) =>
  POST(
    new Request(`http://localhost/api/projects/${id}/references/${refId}/diff`, {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    params(id, refId),
  );
const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: {}, ctx: {} } as never);

describe('EZD-909b reference diff route', () => {
  afterEach(() => vi.clearAllMocks());

  it('GET reads the pair (Compared from, Current to) under the member session and never queues', async () => {
    signedIn();
    vi.mocked(isReferencePair).mockResolvedValueOnce(true);
    vi.mocked(readReferenceDiff).mockResolvedValueOnce(READ as never);
    const res = await get(`?from=${B}&to=${C}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ diff: READ });
    expect(requireApiPermission).toHaveBeenCalledWith('view_projects');
    expect(requirePermission).toHaveBeenCalledWith({}, 'view_projects', { projectId: P });
    expect(readReferenceDiff).toHaveBeenCalledWith(
      { member: true },
      { projectId: P, referenceId: R, fromVersionId: B, toVersionId: C },
    );
    expect(requestReferenceDiff).not.toHaveBeenCalled();
  });

  it('GET of a pair never asked for answers diff null', async () => {
    signedIn();
    vi.mocked(isReferencePair).mockResolvedValueOnce(true);
    vi.mocked(readReferenceDiff).mockResolvedValueOnce(null);
    expect(await (await get(`?from=${B}&to=${C}`)).json()).toEqual({ diff: null });
  });

  it('POST asks for the pair, then answers the read', async () => {
    signedIn();
    vi.mocked(isReferencePair).mockResolvedValueOnce(true);
    vi.mocked(requestReferenceDiff).mockResolvedValueOnce({
      ok: true,
      diffId: READ.id,
      status: 'queued',
      queued: true,
    });
    vi.mocked(readReferenceDiff).mockResolvedValueOnce({
      ...READ,
      status: 'queued',
      jobId: 'job-1',
    } as never);
    const res = await post({ fromVersionId: B, toVersionId: C });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { diff: { jobId: string } }).diff.jobId).toBe('job-1');
    expect(requestReferenceDiff).toHaveBeenCalledWith(
      { member: true },
      { projectId: P, fromVersionId: B, toVersionId: C },
    );
  });

  it('a malformed id is 404 and a bad query or body 400, before any read', async () => {
    signedIn();
    expect((await get(`?from=${B}&to=${C}`, 'nope')).status).toBe(404);
    signedIn();
    expect((await get(`?from=${B}&to=${C}`, P, 'nope')).status).toBe(404);
    for (const q of ['', `?from=${B}`, `?from=nope&to=${C}`]) {
      signedIn();
      expect((await get(q)).status).toBe(400);
    }
    for (const body of [
      'not json',
      { fromVersionId: B },
      { fromVersionId: B, toVersionId: C, extra: 1 },
    ]) {
      signedIn();
      expect((await post(body)).status).toBe(400);
    }
    expect(isReferencePair).not.toHaveBeenCalled();
    expect(readReferenceDiff).not.toHaveBeenCalled();
    expect(requestReferenceDiff).not.toHaveBeenCalled();
  });

  it('a pair that is not two ready versions of this reference is 404 and queues nothing', async () => {
    signedIn();
    vi.mocked(isReferencePair).mockResolvedValueOnce(false);
    expect((await post({ fromVersionId: B, toVersionId: C })).status).toBe(404);
    expect(requestReferenceDiff).not.toHaveBeenCalled();
  });

  it('without View projects or outside the scope it is refused', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await get(`?from=${B}&to=${C}`)).status).toBe(403);
    signedIn();
    vi.mocked(requirePermission).mockReturnValueOnce(new Response(null, { status: 403 }) as never);
    expect((await post({ fromVersionId: B, toVersionId: C })).status).toBe(403);
    expect(readReferenceDiff).not.toHaveBeenCalled();
  });

  it("the request function's refusals map to 403 and 404", async () => {
    signedIn();
    vi.mocked(isReferencePair).mockResolvedValueOnce(true);
    vi.mocked(requestReferenceDiff).mockResolvedValueOnce({ ok: false, code: 'permission_denied' });
    expect((await post({ fromVersionId: B, toVersionId: C })).status).toBe(403);
    signedIn();
    vi.mocked(isReferencePair).mockResolvedValueOnce(true);
    vi.mocked(requestReferenceDiff).mockResolvedValueOnce({
      ok: false,
      code: 'reference_not_found',
    });
    expect((await post({ fromVersionId: B, toVersionId: C })).status).toBe(404);
  });
});
