// EZD-1212 (08 Exports "Selections PDF · Send to client"; Q-0209; vault/build/assumptions/EZD-1212.md Settled "Who
// downloads, and the Q-0209 box": "for members with Send to client, for the newest approved send; this entry takes the
// EZD-736 box"): the contractor's Selections PDF route. Mock pattern of the exports route test (EZD-715, EZD-736); the
// link itself (project_selections_pdf and the member's storage policy) is tested on the local stack in
// server/jobs/handlers/selections-pdf.db.test.ts. Expected values: the route's order (401/403 from the permission
// check with Send to client, 404 malformed id, 400 without exactly { acknowledged: true }, 404 hidden project or no
// approved send), 200 with the link and the tick emitted only when the file is there.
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
vi.mock('../../../../../server/errors/report', () => ({
  reportError: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/events', () => ({
  emit: vi.fn(async () => ({})),
}));
vi.mock('../../../../../server/sends/selections-pdf-file', () => ({
  projectSelectionsPdfLink: vi.fn(),
}));

import { emit } from '../../../../../server/events';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { projectSelectionsPdfLink } from '../../../../../server/sends/selections-pdf-file';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const T = '22222222-2222-4222-8222-222222222222';
const S = '33333333-3333-4333-8333-333333333333';
const U = '55555555-5555-4555-8555-555555555555';

const call = (body: unknown, id = P) =>
  POST(
    new Request(`http://localhost/api/projects/${id}/selections-pdf`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );

const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: { appUserId: U }, ctx: {} } as never);

describe('EZD-1212 contractor Selections PDF route', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('asks for Send to client, for the project', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await call({ acknowledged: true })).status).toBe(403);
    expect(requireApiPermission).toHaveBeenCalledWith('send_to_client');
    signedIn();
    vi.mocked(requirePermission).mockReturnValueOnce(new Response(null, { status: 403 }));
    expect((await call({ acknowledged: true })).status).toBe(403);
    expect(requirePermission).toHaveBeenCalledWith(expect.anything(), 'send_to_client', { projectId: P });
    expect(projectSelectionsPdfLink).not.toHaveBeenCalled();
  });

  it('a malformed id is 404; a body that is not exactly the tick is 400', async () => {
    signedIn();
    expect((await call({ acknowledged: true }, 'nope')).status).toBe(404);
    for (const body of [{}, { acknowledged: false }, { acknowledged: 'yes' }, { acknowledged: true, x: 1 }, 'not json']) {
      signedIn();
      const res = await call(body);
      expect(res.status).toBe(400);
    }
    expect(projectSelectionsPdfLink).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('a hidden project or one with no approved send is 404', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: null, error: null });
    expect((await call({ acknowledged: true })).status).toBe(404);
    signedIn();
    project.mockResolvedValueOnce({ data: { tenant_id: T }, error: null });
    vi.mocked(projectSelectionsPdfLink).mockResolvedValueOnce({ status: 'not_found' });
    const res = await call({ acknowledged: true });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('selections_pdf_not_found');
    expect(emit).not.toHaveBeenCalled();
  });

  it('answers the link and records the tick with the send; while the file is made it says preparing', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: { tenant_id: T }, error: null });
    vi.mocked(projectSelectionsPdfLink).mockResolvedValueOnce({
      status: 'ready',
      url: 'https://storage.test/x.pdf?token=t',
      name: 'Golfview Selections Version 2.pdf',
      sentPackageId: S,
    });
    const res = await call({ acknowledged: true });
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      status: 'ready',
      url: 'https://storage.test/x.pdf?token=t',
      name: 'Golfview Selections Version 2.pdf',
    });
    expect(projectSelectionsPdfLink).toHaveBeenCalledWith(expect.anything(), T, P);
    expect(emit).toHaveBeenCalledWith(
      'export.responsibility_acknowledged',
      { action: 'export', output: 'selections_pdf', sentPackageId: S },
      { tenantId: T, projectId: P, actorId: U },
    );

    vi.clearAllMocks();
    signedIn();
    project.mockResolvedValueOnce({ data: { tenant_id: T }, error: null });
    vi.mocked(projectSelectionsPdfLink).mockResolvedValueOnce({ status: 'preparing' });
    const wait = await call({ acknowledged: true });
    expect(wait.status).toBe(200);
    expect(await wait.json()).toEqual({ status: 'preparing' });
    expect(emit).not.toHaveBeenCalled();
  });

  it('a failed event write does not fail the download', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: { tenant_id: T }, error: null });
    vi.mocked(projectSelectionsPdfLink).mockResolvedValueOnce({ status: 'ready', url: 'u', name: 'n', sentPackageId: S });
    vi.mocked(emit).mockRejectedValueOnce(new Error('sink'));
    expect((await call({ acknowledged: true })).status).toBe(200);
  });
});
