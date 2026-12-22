// EZD-3152 (decision "Spec Q3. Layout import"; EZD-3073 "Nothing is imported from a plan image: the editor stays
// open"): a plan image is read for a layout only when the import start names it in layoutIds; uploaded without it, it
// stays an underlay and no job is queued. A layoutIds entry that is not one of this import's plan images is 400.
// Mock pattern of import-job.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
vi.mock('../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({}),
}));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/events', () => ({ emit: vi.fn(async () => ({})) }));
vi.mock('../../../../../server/imports/start-import', () => ({ checkImportFiles: vi.fn() }));
vi.mock('../../../../../server/jobs/enqueue', () => ({
  enqueueJob: vi.fn(async () => ({ id: 'j' })),
}));

import { checkImportFiles } from '../../../../../server/imports/start-import';
import { enqueueJob } from '../../../../../server/jobs/enqueue';
import { requireApiPermission } from '../../../../../server/permissions';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const IMG = '22222222-2222-4222-8222-222222222222';
const OTHER = '33333333-3333-4333-8333-333333333333';
const T = '44444444-4444-4444-8444-444444444444';
const U = '55555555-5555-4555-8555-555555555555';

const call = (body: unknown) =>
  POST(
    new Request(`http://localhost/api/projects/${P}/imports`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: P }) },
  );
const permitted = () => {
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: { appUserId: U }, ctx: {} } as never);
  vi.mocked(checkImportFiles).mockResolvedValueOnce({
    ok: true,
    tenantId: T,
    scanIds: [],
    meshIds: [],
    layoutIds: [IMG],
  });
};

describe('EZD-3152 a layout read starts only when asked', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('a plan image uploaded as an underlay queues no job', async () => {
    permitted();
    const res = await call({ sourceFileIds: [IMG] });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ projectId: P, sourceFileIds: [IMG], jobId: null });
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('a plan image named in layoutIds queues the import job that reads it', async () => {
    permitted();
    const res = await call({ sourceFileIds: [IMG], layoutIds: [IMG] });
    expect(res.status).toBe(202);
    expect(enqueueJob).toHaveBeenCalledWith({}, { kind: 'import', projectId: P, payload: { sourceFileIds: [IMG] } });
  });

  it('a layoutIds entry that is not one of the import plan images is 400', async () => {
    permitted();
    expect((await call({ sourceFileIds: [IMG], layoutIds: [OTHER] })).status).toBe(400);
    permitted();
    expect((await call({ sourceFileIds: [IMG], layoutIds: [IMG, IMG] })).status).toBe(400);
    expect(enqueueJob).not.toHaveBeenCalled();
  });
});
