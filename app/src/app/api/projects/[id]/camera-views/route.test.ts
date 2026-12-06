// EZD-1006 (S07 Permissions "Save view ... Edit model. No edit lock needed."; S07 Events "camera_view.saved (new)";
// vault/build/assumptions/EZD-1006.md Settled "Events": saved on create). The list needs View projects; Save view needs
// Edit model and no lock epoch; the body is checked before any write; a thumbnail must be WebP under 40,960 bytes; a
// save emits camera_view.saved { viewId, overwrite: false } once; a failed emit is reported and the save stands.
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
vi.mock('../../../../../server/errors/report', () => ({ reportError: vi.fn(async () => {}) }));
vi.mock('../../../../../server/events', () => ({ emit: vi.fn(async () => ({})) }));
vi.mock('../../../../../server/camera-views/camera-views', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/camera-views/camera-views')>()),
  listCameraViews: vi.fn(),
  createCameraView: vi.fn(),
}));

import { createCameraView, listCameraViews } from '../../../../../server/camera-views/camera-views';
import { reportError } from '../../../../../server/errors/report';
import { emit } from '../../../../../server/events';
import { requireApiPermission } from '../../../../../server/permissions';
import { GET, POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const T = '22222222-2222-4222-8222-222222222222';
const U = '33333333-3333-4333-8333-333333333333';
const V = '44444444-4444-4444-8444-444444444444';
const permitted = () => ({ session: { appUserId: U }, ctx: {} }) as never;
const guard = vi.mocked(requireApiPermission);

const CAMERA = {
  mode: 'orbit',
  position: [-10, -20, 30],
  target: [60, 48, 48],
  up: [0, 0, 1],
  fov: 50,
  halfHeight: null,
  eyeHeight: null,
};
const VIEW = { id: V, name: 'Family room, overview', ...CAMERA, thumbUrl: null };

function webpBase64(size = 64): string {
  const b = Buffer.alloc(size, 1);
  b.write('RIFF', 0, 'latin1');
  b.write('WEBP', 8, 'latin1');
  return b.toString('base64');
}

const post = (body: unknown, id = P) =>
  POST(
    new Request(`http://localhost/api/projects/${id}/camera-views`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
const get = (id = P) =>
  GET(new Request(`http://localhost/api/projects/${id}/camera-views`), {
    params: Promise.resolve({ id }),
  });

describe('EZD-1006 camera-views route', () => {
  afterEach(() => vi.clearAllMocks());

  it('GET asks for View projects and lists the views, no-store', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(listCameraViews).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      value: [VIEW as never],
    });
    const res = await get();
    expect(guard).toHaveBeenCalledWith('view_projects');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ views: [VIEW] });

    guard.mockResolvedValueOnce(permitted());
    vi.mocked(listCameraViews).mockResolvedValueOnce({ ok: false, code: 'project_not_found' });
    expect((await get()).status).toBe(404);

    guard.mockResolvedValueOnce(permitted());
    expect((await get('nope')).status).toBe(404);
  });

  it('POST asks for Edit model (no lock), saves and emits camera_view.saved once', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(createCameraView).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      value: VIEW as never,
    });
    const thumbnail = webpBase64();
    const res = await post({ name: '  Family room, overview ', camera: CAMERA, thumbnail });
    expect(guard).toHaveBeenCalledWith('edit_model');
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ view: VIEW });
    const args = vi.mocked(createCameraView).mock.calls[0]![1];
    expect(args).toMatchObject({
      projectId: P,
      name: 'Family room, overview',
      camera: CAMERA,
      appUserId: U,
    });
    expect(args.thumbnail).toEqual(new Uint8Array(Buffer.from(thumbnail, 'base64')));
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit).toHaveBeenCalledWith(
      'camera_view.saved',
      { viewId: V, overwrite: false },
      { tenantId: T, projectId: P, actorId: U },
    );
  });

  it('POST refuses a bad body before any write', async () => {
    const bad = [
      { name: '', camera: CAMERA, thumbnail: null },
      { name: 'x'.repeat(81), camera: CAMERA, thumbnail: null },
      { name: 'A', camera: { ...CAMERA, mode: 'ortho' }, thumbnail: null },
      { name: 'A', camera: { ...CAMERA, fov: 0 }, thumbnail: null },
      { name: 'A', camera: { ...CAMERA, position: [1, 2] }, thumbnail: null },
      {
        name: 'A',
        camera: CAMERA,
        thumbnail: Buffer.from('not a webp file at all').toString('base64'),
      },
      { name: 'A', camera: CAMERA, thumbnail: webpBase64(40960) },
      { name: 'A', camera: CAMERA, thumbnail: null, lockEpoch: 3 },
    ];
    for (const body of bad) {
      guard.mockResolvedValueOnce(permitted());
      const res = await post(body);
      expect(res.status, JSON.stringify(body).slice(0, 80)).toBe(400);
    }
    expect(createCameraView).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('POST: refused by the database is 403 with no event; a failed emit is reported and the save stands', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(createCameraView).mockResolvedValueOnce({ ok: false, code: 'permission_denied' });
    expect((await post({ name: 'A', camera: CAMERA, thumbnail: null })).status).toBe(403);
    expect(emit).not.toHaveBeenCalled();

    guard.mockResolvedValueOnce(permitted());
    vi.mocked(createCameraView).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      value: VIEW as never,
    });
    vi.mocked(emit).mockRejectedValueOnce(new Error('down'));
    expect((await post({ name: 'A', camera: CAMERA, thumbnail: null })).status).toBe(201);
    expect(reportError).toHaveBeenCalledTimes(1);
  });

  it('without Edit model the guard answer is returned as is', async () => {
    guard.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await post({ name: 'A', camera: CAMERA, thumbnail: null })).status).toBe(403);
    expect(createCameraView).not.toHaveBeenCalled();
  });
});
