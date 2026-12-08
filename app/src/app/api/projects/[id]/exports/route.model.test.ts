// EZD-1014 (vault/build/assumptions/EZD-1014.md Settled "Which version and where the files go", "model.exported payload
// and download"): POST /api/projects/[id]/exports/model signs the uploads of one saved version's model.glb and
// model.usdz at exports/<tenant>/<project>/model/<version>/; POST .../model/complete checks both are stored and within
// 52,428,800 bytes, emits model.exported { projectId, modelVersionId, glbPath, usdzPath } (paths, not URLs) and answers
// both files as signed downloads. Both need Export. Mock pattern of route.files.test.ts (EZD-721).
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
vi.mock('../../../../../server/auth/supabase-server', () => ({ createSessionClient: () => ({}) }));
vi.mock('../../../../../server/errors/route-failure', () => ({ reportRouteFailure: vi.fn(async () => {}) }));
vi.mock('../../../../../server/errors/report', () => ({ reportError: vi.fn(async () => {}) }));
vi.mock('../../../../../server/events', () => ({ emit: vi.fn(async () => {}) }));
vi.mock('../../../../../server/exports/model-export', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/exports/model-export')>()),
  readModelProject: vi.fn(),
  resolveModelVersion: vi.fn(),
  signModelUploads: vi.fn(),
  checkModelFiles: vi.fn(),
  modelFileLinks: vi.fn(),
}));

import { reportError } from '../../../../../server/errors/report';
import { emit } from '../../../../../server/events';
import {
  checkModelFiles,
  modelFileLinks,
  readModelProject,
  resolveModelVersion,
  signModelUploads,
} from '../../../../../server/exports/model-export';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { POST as complete } from './model/complete/route';
import { POST as start } from './model/route';

const P = '11111111-1111-4111-8111-111111111111';
const T = '33333333-3333-4333-8333-333333333333';
const V = '44444444-4444-4444-8444-444444444444';
const U = '55555555-5555-4555-8555-555555555555';
const GLB_PATH = `${T}/${P}/model/${V}/model.glb`;
const USDZ_PATH = `${T}/${P}/model/${V}/model.usdz`;

const post = (fn: typeof start, body: unknown, id = P) =>
  fn(
    new Request(`http://localhost/api/projects/${id}/exports/model`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );

const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: { appUserId: U }, ctx: {} } as never);
const project = () =>
  vi.mocked(readModelProject).mockResolvedValueOnce({ id: P, tenantId: T, name: '336 Golfview Rd' });

describe('EZD-1014 model export start', () => {
  afterEach(() => vi.clearAllMocks());

  it('signs an upload of each file of the version, under exports/<tenant>/<project>/model/<version>/', async () => {
    signedIn();
    project();
    vi.mocked(resolveModelVersion).mockResolvedValueOnce(V);
    const up = (path: string) => ({ bucket: 'exports' as const, path, token: 't', url: 'https://st.example/upload' });
    vi.mocked(signModelUploads).mockResolvedValueOnce({ glb: up(GLB_PATH), usdz: up(USDZ_PATH) });
    const res = await post(start, { versionId: V });
    expect(res.status).toBe(200);
    expect(requireApiPermission).toHaveBeenCalledWith('export');
    expect(requirePermission).toHaveBeenCalledWith({}, 'export', { projectId: P });
    expect(resolveModelVersion).toHaveBeenCalledWith(expect.anything(), P, V);
    expect(signModelUploads).toHaveBeenCalledWith(expect.anything(), { glb: GLB_PATH, usdz: USDZ_PATH });
    const body = (await res.json()) as { versionId: string; uploads: { glb: { path: string }; usdz: { path: string } } };
    expect(body.versionId).toBe(V);
    expect(body.uploads.glb.path).toBe(GLB_PATH);
    expect(body.uploads.usdz.path).toBe(USDZ_PATH);
  });

  it('takes the newest version for a null versionId (a member without Edit model makes no checkpoint)', async () => {
    signedIn();
    project();
    vi.mocked(resolveModelVersion).mockResolvedValueOnce(V);
    vi.mocked(signModelUploads).mockResolvedValueOnce({ glb: null, usdz: null });
    const res = await post(start, { versionId: null });
    expect(res.status).toBe(200);
    expect(resolveModelVersion).toHaveBeenCalledWith(expect.anything(), P, null);
  });

  it('is refused without Export, and 404 for a malformed id, a hidden project or another project version', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }),
    );
    expect((await post(start, { versionId: V })).status).toBe(403);
    signedIn();
    expect((await post(start, { versionId: V }, 'not-a-uuid')).status).toBe(404);
    signedIn();
    vi.mocked(readModelProject).mockResolvedValueOnce(null);
    expect((await post(start, { versionId: V })).status).toBe(404);
    signedIn();
    project();
    vi.mocked(resolveModelVersion).mockResolvedValueOnce(null);
    const res = await post(start, { versionId: V });
    expect(res.status).toBe(404);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('version_not_found');
    expect(signModelUploads).not.toHaveBeenCalled();
  });

  it('is 400 for an unreadable body', async () => {
    for (const body of ['{', { versionId: 'x' }, { versionId: V, extra: 1 }, {}]) {
      signedIn();
      expect((await post(start, body)).status).toBe(400);
    }
  });
});

describe('EZD-1014 model export complete', () => {
  afterEach(() => vi.clearAllMocks());

  const files = [
    { name: '336 Golfview Rd.glb', url: 'https://st.example/a' },
    { name: '336 Golfview Rd.usdz', url: 'https://st.example/b' },
  ];

  it('answers both files and emits model.exported with the two Storage paths', async () => {
    signedIn();
    project();
    vi.mocked(resolveModelVersion).mockResolvedValueOnce(V);
    vi.mocked(checkModelFiles).mockResolvedValueOnce('ok');
    vi.mocked(modelFileLinks).mockResolvedValueOnce(files);
    const res = await post(complete, { versionId: V });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { files: unknown }).files).toEqual(files);
    expect(modelFileLinks).toHaveBeenCalledWith(expect.anything(), { glb: GLB_PATH, usdz: USDZ_PATH }, '336 Golfview Rd');
    expect(emit).toHaveBeenCalledWith(
      'model.exported',
      { projectId: P, modelVersionId: V, glbPath: GLB_PATH, usdzPath: USDZ_PATH },
      { tenantId: T, projectId: P, actorId: U },
    );
  });

  it('still answers the files when the event cannot be written, and reports it', async () => {
    signedIn();
    project();
    vi.mocked(resolveModelVersion).mockResolvedValueOnce(V);
    vi.mocked(checkModelFiles).mockResolvedValueOnce('ok');
    vi.mocked(modelFileLinks).mockResolvedValueOnce(files);
    vi.mocked(emit).mockRejectedValueOnce(new Error('down'));
    expect((await post(complete, { versionId: V })).status).toBe(200);
    expect(reportError).toHaveBeenCalled();
  });

  it('is 413 model_too_large over 52,428,800 bytes and 404 for a missing file, with no event', async () => {
    signedIn();
    project();
    vi.mocked(resolveModelVersion).mockResolvedValueOnce(V);
    vi.mocked(checkModelFiles).mockResolvedValueOnce('too_large');
    const big = await post(complete, { versionId: V });
    expect(big.status).toBe(413);
    expect(((await big.json()) as { error: { code: string; message_key: string } }).error).toEqual({
      code: 'model_too_large',
      message_key: 'office.export_menu.model_too_large',
    });
    signedIn();
    project();
    vi.mocked(resolveModelVersion).mockResolvedValueOnce(V);
    vi.mocked(checkModelFiles).mockResolvedValueOnce('missing');
    expect((await post(complete, { versionId: V })).status).toBe(404);
    expect(emit).not.toHaveBeenCalled();
  });

  it('needs Export and a version id', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }),
    );
    expect((await post(complete, { versionId: V })).status).toBe(403);
    signedIn();
    expect((await post(complete, { versionId: null })).status).toBe(400);
  });
});
