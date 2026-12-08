// EZD-1019 (vault/spikes/EZD-1018.md Decision "Viewing" items 1 and 5; vault/build/assumptions/EZD-1019.md Settled
// "Parts that do not wait on the spike": "View projects only ... Uses the newest EZD-1014 USDZ for the current version,
// else builds one in the browser"): GET /api/projects/[id]/exports/model answers { url } for View in AR: a signed link
// to the newest version's model.usdz, with no download name, only when that version is not older than the model's
// last saved change and the session can read the file; else { url: null }. Needs View projects, not Export. Mock
// pattern of route.model.test.ts (EZD-1014).
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
vi.mock('../../../../../server/errors/route-failure', () => ({ reportRouteFailure: vi.fn(async () => {}) }));
vi.mock('../../../../../server/storage/objects', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/storage/objects')>()),
  statObject: vi.fn(),
  signedDownloadUrl: vi.fn(),
}));
vi.mock('../../../../../server/exports/model-export', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/exports/model-export')>()),
  readModelProject: vi.fn(),
}));

// The session client: the newest model_version row and the newest model_object updated_at, as the route reads them.
const rows: { version: { id: string; created_at: string }[]; object: { updated_at: string }[] } = {
  version: [],
  object: [],
};
const queried: string[] = [];
vi.mock('../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({
    from(table: string) {
      queried.push(table);
      const data = table === 'model_version' ? rows.version : rows.object;
      const q = {
        select: () => q,
        eq: () => q,
        order: () => q,
        limit: async () => ({ data, error: null }),
      };
      return q;
    },
  }),
}));

import { readModelProject } from '../../../../../server/exports/model-export';
import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { StorageError, signedDownloadUrl, statObject } from '../../../../../server/storage/objects';
import { GET } from './model/route';

const P = '11111111-1111-4111-8111-111111111111';
const T = '33333333-3333-4333-8333-333333333333';
const V = '44444444-4444-4444-8444-444444444444';
const USDZ_PATH = `${T}/${P}/model/${V}/model.usdz`;
const SIGNED = `https://st.example/storage/v1/object/sign/exports/${USDZ_PATH}?token=t`;

const get = (id = P) =>
  GET(new Request(`http://localhost/api/projects/${id}/exports/model`), { params: Promise.resolve({ id }) });

const signedIn = () => vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: {}, ctx: {} } as never);
const project = () =>
  vi.mocked(readModelProject).mockResolvedValueOnce({ id: P, tenantId: T, name: '336 Golfview Rd' });
const urlOf = async (res: Response) => ((await res.json()) as { url: string | null }).url;

describe('EZD-1019 the AR link of the model', () => {
  afterEach(() => {
    vi.clearAllMocks();
    rows.version = [];
    rows.object = [];
    queried.length = 0;
  });

  it('answers a signed link to the newest version\'s model.usdz, with View projects', async () => {
    signedIn();
    project();
    rows.version = [{ id: V, created_at: '2026-12-08T10:00:00.000Z' }];
    rows.object = [{ updated_at: '2026-12-08T09:59:59.000Z' }];
    vi.mocked(statObject).mockResolvedValueOnce({ size: 1000 });
    vi.mocked(signedDownloadUrl).mockResolvedValueOnce(SIGNED);
    const res = await get();
    expect(res.status).toBe(200);
    expect(requireApiPermission).toHaveBeenCalledWith('view_projects');
    expect(requirePermission).toHaveBeenCalledWith({}, 'view_projects', { projectId: P });
    expect(statObject).toHaveBeenCalledWith(expect.anything(), { bucket: 'exports', path: USDZ_PATH });
    expect(signedDownloadUrl).toHaveBeenCalledWith(expect.anything(), { bucket: 'exports', path: USDZ_PATH });
    const url = await urlOf(res);
    expect(url).toBe(SIGNED);
    // Served inline for AR Quick Look: no download name.
    expect(new URL(url!).searchParams.has('download')).toBe(false);
    expect(new URL(url!).pathname.endsWith('/model.usdz')).toBe(true);
  });

  it('answers null when the model changed after the newest version (the browser builds the USDZ)', async () => {
    signedIn();
    project();
    rows.version = [{ id: V, created_at: '2026-12-08T10:00:00.000Z' }];
    rows.object = [{ updated_at: '2026-12-08T10:00:00.001Z' }];
    const res = await get();
    expect(res.status).toBe(200);
    expect(await urlOf(res)).toBeNull();
    expect(statObject).not.toHaveBeenCalled();
    expect(signedDownloadUrl).not.toHaveBeenCalled();
  });

  it('answers null with no saved version', async () => {
    signedIn();
    project();
    expect(await urlOf(await get())).toBeNull();
    expect(signedDownloadUrl).not.toHaveBeenCalled();
  });

  it('answers null when the version was not exported', async () => {
    signedIn();
    project();
    rows.version = [{ id: V, created_at: '2026-12-08T10:00:00.000Z' }];
    vi.mocked(statObject).mockResolvedValueOnce(null);
    expect(await urlOf(await get())).toBeNull();
    expect(signedDownloadUrl).not.toHaveBeenCalled();
  });

  it('answers null when the session cannot read the file (a member without Export)', async () => {
    signedIn();
    project();
    rows.version = [{ id: V, created_at: '2026-12-08T10:00:00.000Z' }];
    vi.mocked(statObject).mockRejectedValueOnce(new StorageError('storage_unavailable'));
    const res = await get();
    expect(res.status).toBe(200);
    expect(await urlOf(res)).toBeNull();
  });

  it('is 404 for a malformed id or a project RLS hides, and refuses without View projects', async () => {
    signedIn();
    expect((await get('nope')).status).toBe(404);
    signedIn();
    vi.mocked(readModelProject).mockResolvedValueOnce(null);
    expect((await get()).status).toBe(404);
    vi.mocked(requireApiPermission).mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }),
    );
    expect((await get()).status).toBe(403);
  });
});
