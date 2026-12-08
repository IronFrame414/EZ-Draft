// EZD-1106 (S08 Permissions "View setup ...: View projects", "Upload a site photo: any of the three render
// permissions"; S08 Decision 12; "Controls a user lacks permission for are hidden"): the list needs View projects and
// says whether the viewer may upload; an upload needs Run fast, standard or photoreal renders on the project, checks
// its body before any write, and answers 409 until the browser's JPEG is there.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/permissions')>()),
  requireApiPermission: vi.fn(),
}));
vi.mock('../../../../../server/auth/supabase-server', () => ({ createSessionClient: () => ({}) }));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/site-photos/site-photos', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/site-photos/site-photos')>()),
  listSitePhotos: vi.fn(),
  startSitePhoto: vi.fn(),
  completeSitePhoto: vi.fn(),
}));

import type { PermissionKey } from '../../../../../lib/permissions/catalog';
import { requireApiPermission } from '../../../../../server/permissions';
import {
  completeSitePhoto,
  listSitePhotos,
  startSitePhoto,
} from '../../../../../server/site-photos/site-photos';
import { GET, POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const Q = '55555555-5555-4555-8555-555555555555';
const U = '33333333-3333-4333-8333-333333333333';
const F = '44444444-4444-4444-8444-444444444444';
const guard = vi.mocked(requireApiPermission);
const RENDER_KEYS = ['run_fast_renders', 'run_standard_renders', 'run_photoreal_renders'];

function permitted(keys: PermissionKey[], listed?: string[]) {
  return {
    session: { appUserId: U },
    ctx: {
      permissions: new Set(keys),
      scope: listed ? 'listed' : 'all',
      listedProjectIds: new Set(listed ?? []),
    },
  } as never;
}

const post = (body: unknown, id = P) =>
  POST(
    new Request(`http://localhost/api/projects/${id}/site-photos`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
    {
      params: Promise.resolve({ id }),
    },
  );
const get = (id = P) =>
  GET(new Request(`http://localhost/api/projects/${id}/site-photos`), {
    params: Promise.resolve({ id }),
  });

const START = {
  step: 'start',
  originalName: 'IMG_2041.HEIC',
  contentType: 'image/heic',
  size: 1234,
};

describe('EZD-1106 site-photos route', () => {
  afterEach(() => vi.clearAllMocks());

  it('GET asks for View projects, lists the photos and says whether the viewer may upload, no-store', async () => {
    vi.mocked(listSitePhotos).mockResolvedValue({ ok: true, value: [] });
    guard.mockResolvedValueOnce(permitted(['view_projects']));
    const res = await get();
    expect(guard).toHaveBeenCalledWith('view_projects');
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ photos: [], canUpload: false });
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_standard_renders']));
    expect(await (await get()).json()).toEqual({ photos: [], canUpload: true });
  });

  it('POST needs any of the three render permissions, on a project in scope', async () => {
    guard.mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }) as never,
    );
    expect((await post(START)).status).toBe(403);
    expect(guard).toHaveBeenCalledWith(RENDER_KEYS);
    guard.mockResolvedValueOnce(permitted(['run_photoreal_renders'], [Q]));
    expect((await post(START)).status).toBe(404);
    expect(startSitePhoto).not.toHaveBeenCalled();
  });

  it('POST start checks the body (JPG or HEIC only) before any write, then answers both signed uploads', async () => {
    for (const bad of [
      { ...START, contentType: 'image/png' },
      { ...START, size: 0 },
      { ...START, extra: 1 },
      { step: 'other' },
    ]) {
      guard.mockResolvedValueOnce(permitted(['run_fast_renders']));
      expect((await post(bad)).status).toBe(400);
    }
    expect(startSitePhoto).not.toHaveBeenCalled();
    vi.mocked(startSitePhoto).mockResolvedValueOnce({
      sourceFile: { id: F, originalName: 'IMG_2041.HEIC' } as never,
      upload: { bucket: 'sources', path: `t/${P}/${F}`, token: 'a', url: 'u' },
      displayUpload: {
        bucket: 'media',
        path: `t/${P}/photo/${F}.upload.jpg`,
        token: 'b',
        url: 'u',
      },
    });
    guard.mockResolvedValueOnce(permitted(['run_fast_renders']));
    const res = await post(START);
    expect(res.status).toBe(201);
    expect(startSitePhoto).toHaveBeenCalledWith(expect.anything(), {
      projectId: P,
      originalName: 'IMG_2041.HEIC',
      contentType: 'image/heic',
      size: 1234,
      uploadedBy: U,
    });
    expect((await res.json()).displayUpload.path).toBe(`t/${P}/photo/${F}.upload.jpg`);
  });

  it('POST complete queues the display copy job, or answers 409 until the JPEG is there', async () => {
    vi.mocked(completeSitePhoto).mockResolvedValueOnce({ ok: false, code: 'display_missing' });
    guard.mockResolvedValueOnce(permitted(['run_fast_renders']));
    expect((await post({ step: 'complete', sourceFileId: F })).status).toBe(409);
    vi.mocked(completeSitePhoto).mockResolvedValueOnce({
      ok: true,
      value: {
        sourceFile: {
          id: F,
          originalName: 'IMG_2041.HEIC',
          createdAt: '2026-10-02T15:00:00Z',
        } as never,
        jobId: 'j',
      },
    });
    guard.mockResolvedValueOnce(permitted(['run_fast_renders']));
    const res = await post({ step: 'complete', sourceFileId: F });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({
      photo: { id: F, name: 'IMG_2041.HEIC', createdAt: '2026-10-02T15:00:00Z' },
      jobId: 'j',
    });
    expect(completeSitePhoto).toHaveBeenLastCalledWith(expect.anything(), P, F);
  });
});
