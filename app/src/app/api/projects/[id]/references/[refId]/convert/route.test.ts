// EZD-906 (S11 Permissions "Convert needs Edit model"; S11 Convert layer "Sends recognized objects on the layer ... to
// Import review"; vault/build/assumptions/EZD-906.md Settled "How a conversion starts", "Who may convert"): the convert
// route. Edit model is checked first; a malformed id is 404 and a body that does not parse 400, before anything starts;
// startReferenceConversion's refusals map to 404, 409 and 400; a started conversion emits import.started and queues
// one import job, answering 202 with its id. Mock pattern of the alignment route test.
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
vi.mock('../../../../../../../server/events', () => ({ emit: vi.fn(async () => {}) }));
vi.mock('../../../../../../../server/jobs/enqueue', () => ({ enqueueJob: vi.fn() }));
vi.mock('../../../../../../../server/jobs/db', () => ({
  createJobsDbClient: () => ({ secret: true }),
}));
vi.mock('../../../../../../../server/storage/objects', () => ({
  uploadObject: vi.fn(async () => {}),
}));
vi.mock('../../../../../../../server/references/reference-convert', async (orig) => ({
  ...(await orig<typeof import('../../../../../../../server/references/reference-convert')>()),
  startReferenceConversion: vi.fn(),
}));

import { emit } from '../../../../../../../server/events';
import { enqueueJob } from '../../../../../../../server/jobs/enqueue';
import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import { startReferenceConversion } from '../../../../../../../server/references/reference-convert';
import { uploadObject } from '../../../../../../../server/storage/objects';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const R = '22222222-2222-4222-8222-222222222222';
const T = '33333333-3333-4333-8333-333333333333';
const F = '44444444-4444-4444-8444-444444444444';
const J = '55555555-5555-4555-8555-555555555555';
const U = '66666666-6666-4666-8666-666666666666';
const WALLS = { layers: [{ name: 'A-WALL', role: 'walls' }] };

const call = (body: unknown, id = P, refId = R) =>
  POST(
    new Request(`http://localhost/api/projects/${id}/references/${refId}/convert`, {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id, refId }) },
  );
const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({
    session: { appUserId: U },
    ctx: {},
  } as never);

describe('EZD-906 reference convert route', () => {
  afterEach(() => vi.clearAllMocks());

  it('EZD-906 starts the import: import.started, one import job, 202 with its id, not stored', async () => {
    signedIn();
    const payload = {
      sourceFileIds: [F],
      reference: { sourceFileId: F, referenceDrawingId: R, layers: WALLS.layers, picks: [] },
    };
    vi.mocked(startReferenceConversion).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      sourceFileId: F,
      payload: payload as never,
    });
    vi.mocked(enqueueJob).mockResolvedValueOnce({ id: J });
    const res = await call(WALLS);
    expect(res.status).toBe(202);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ projectId: P, jobId: J });
    expect(requireApiPermission).toHaveBeenCalledWith('edit_model');
    expect(requirePermission).toHaveBeenCalledWith({}, 'edit_model', { projectId: P });
    expect(startReferenceConversion).toHaveBeenCalledWith(
      { member: true },
      P,
      R,
      { layers: WALLS.layers, picks: [] },
      expect.any(Function),
    );
    expect(emit).toHaveBeenCalledWith(
      'import.started',
      { projectId: P, sourceFileIds: [F] },
      { tenantId: T, projectId: P, actorId: U },
    );
    expect(enqueueJob).toHaveBeenCalledWith(
      { member: true },
      { kind: 'import', projectId: P, payload },
    );
  });

  it('EZD-906 picks alone are a conversion (Tool: Convert)', async () => {
    signedIn();
    vi.mocked(startReferenceConversion).mockResolvedValueOnce({
      ok: false,
      code: 'reference_not_found',
    });
    const picks = [{ layer: 'A-WALL', role: 'walls', ranges: [[0, 3]] }];
    await call({ picks });
    expect(startReferenceConversion).toHaveBeenCalledWith(
      { member: true },
      P,
      R,
      { layers: [], picks },
      expect.any(Function),
    );
  });

  it('EZD-906 a selection too large for the payload is written to the jobs bucket with the secret key', async () => {
    signedIn();
    vi.mocked(startReferenceConversion).mockResolvedValueOnce({
      ok: false,
      code: 'reference_not_found',
    });
    await call(WALLS);
    const store = vi.mocked(startReferenceConversion).mock.calls[0][4]!;
    const bytes = new TextEncoder().encode('[]');
    await store(`${T}/${P}/${J}/out/selections/x.json`, bytes);
    expect(uploadObject).toHaveBeenCalledWith(
      { secret: true },
      { bucket: 'jobs', path: `${T}/${P}/${J}/out/selections/x.json` },
      bytes,
      'application/json',
    );
  });

  it('EZD-906 a malformed id is 404 and a bad body 400, before anything starts', async () => {
    signedIn();
    expect((await call(WALLS, 'nope')).status).toBe(404);
    signedIn();
    expect((await call(WALLS, P, 'nope')).status).toBe(404);
    for (const body of [
      'not json',
      {},
      { layers: [] },
      { layers: [{ name: 'A-WALL', role: 'furniture' }] },
      { layers: [{ name: '', role: 'walls' }] },
      {
        layers: [
          { name: 'A-WALL', role: 'walls' },
          { name: 'A-WALL', role: 'doors' },
        ],
      },
      { picks: [{ layer: 'A-WALL', role: 'walls', ranges: [] }] },
      { picks: [{ layer: 'A-WALL', role: 'walls', ranges: [[3, 1]] }] },
      { picks: [{ layer: 'A-WALL', role: 'walls', ranges: [[-1, 0]] }] },
      { ...WALLS, more: true },
    ]) {
      signedIn();
      expect((await call(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(startReferenceConversion).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('EZD-906 refusals: 404 not found, 409 not ready, 400 unknown layer or a selection too large to store', async () => {
    for (const [code, status] of [
      ['reference_not_found', 404],
      ['reference_not_ready', 409],
      ['invalid_input', 400],
      ['too_large', 400],
    ] as const) {
      signedIn();
      vi.mocked(startReferenceConversion).mockResolvedValueOnce({ ok: false, code });
      expect((await call(WALLS)).status, code).toBe(status);
    }
    expect(emit).not.toHaveBeenCalled();
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('EZD-906 without Edit model the refusal is answered as is', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await call(WALLS)).status).toBe(403);
    expect(startReferenceConversion).not.toHaveBeenCalled();
  });
});
