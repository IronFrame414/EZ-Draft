// EZD-1116 (S08b Permissions "Download: Export"; S08b Events emitted "render.downloaded (new) on Download"; S08b
// Decision 6; AC-EZD-1116-1; vault/build/assumptions/EZD-1116.md Settled "Download": file name "{code} {name}.{ext}").
// GET needs Export; it answers the labeled full file as an attachment and writes render.downloaded; a render that is
// not this project's answers 404 and writes nothing; a failed emit does not fail the download.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../../server/permissions', async (actual) => ({
  ...(await actual<typeof import('../../../../../../../server/permissions')>()),
  requireApiPermission: vi.fn(),
}));
vi.mock('../../../../../../../server/auth/supabase-server', () => ({ createSessionClient: () => ({}) }));
vi.mock('../../../../../../../server/errors/route-failure', () => ({ reportRouteFailure: vi.fn(async () => {}) }));
vi.mock('../../../../../../../server/errors/report', () => ({ reportError: vi.fn(async () => {}) }));
vi.mock('../../../../../../../server/events', () => ({ emit: vi.fn(async () => ({})) }));
vi.mock('../../../../../../../server/renders/download', async (actual) => ({
  ...(await actual<typeof import('../../../../../../../server/renders/download')>()),
  readRenderDownload: vi.fn(),
  burnLabel: vi.fn(),
}));

import type { PermissionKey } from '../../../../../../../lib/permissions/catalog';
import { reportError } from '../../../../../../../server/errors/report';
import { emit } from '../../../../../../../server/events';
import { requireApiPermission } from '../../../../../../../server/permissions';
import { burnLabel, readRenderDownload } from '../../../../../../../server/renders/download';
import { StorageError } from '../../../../../../../server/storage/objects';
import { GET } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const R = '77777777-7777-4777-8777-777777777777';
const T = '22222222-2222-4222-8222-222222222222';
const guard = vi.mocked(requireApiPermission);

function permitted(keys: PermissionKey[]) {
  return {
    session: { appUserId: 'u' },
    ctx: { permissions: new Set(keys), scope: 'all', listedProjectIds: new Set() },
  } as never;
}

const get = (renderId = R) =>
  GET(new Request(`http://localhost/api/projects/${P}/renders/${renderId}/download`), {
    params: Promise.resolve({ id: P, renderId }),
  });

const LABELED = new Uint8Array([1, 2, 3, 4]);

function stored(code: string | null = 'K01', name: string | null = 'Kitchen from family room') {
  vi.mocked(readRenderDownload).mockResolvedValue({ tenantId: T, code, name, bytes: new Uint8Array([9]) });
  vi.mocked(burnLabel).mockResolvedValue({
    bytes: LABELED,
    format: 'png',
    ext: 'png',
    contentType: 'image/png',
    box: { x: 0, y: 0, width: 1, height: 1 },
  });
}

describe('EZD-1116 render download route', () => {
  afterEach(() => vi.clearAllMocks());

  it('AC-EZD-1116-1: answers the labeled image as "{code} {name}.{ext}" and writes render.downloaded', async () => {
    guard.mockResolvedValueOnce(permitted(['view_projects', 'export']));
    stored();
    const res = await get();
    expect(res.status).toBe(200);
    expect(guard).toHaveBeenCalledWith('export');
    expect(burnLabel).toHaveBeenCalledWith(new Uint8Array([9]));
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(LABELED);
    expect(res.headers.get('Content-Type')).toBe('image/png');
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(res.headers.get('Content-Disposition')).toBe(
      `attachment; filename="K-01 Kitchen from family room.png"; filename*=UTF-8''K-01%20Kitchen%20from%20family%20room.png`,
    );
    expect(emit).toHaveBeenCalledWith('render.downloaded', { renderId: R }, { tenantId: T, projectId: P, actorId: 'u' });
  });

  it('S08b Permissions: without Export the guard refuses and nothing is read', async () => {
    guard.mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied', message_key: 'error.not_authorized' } }, { status: 403 }),
    );
    const res = await get();
    expect(res.status).toBe(403);
    expect(readRenderDownload).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('a project outside the member scope is refused as not found', async () => {
    guard.mockResolvedValueOnce({
      session: { appUserId: 'u' },
      ctx: { permissions: new Set(['view_projects', 'export']), scope: 'listed', listedProjectIds: new Set() },
    } as never);
    const res = await get();
    expect(res.status).toBe(404);
    expect(readRenderDownload).not.toHaveBeenCalled();
  });

  it('a render not in this project, or with no file, is 404 and writes no event', async () => {
    guard.mockResolvedValueOnce(permitted(['view_projects', 'export']));
    vi.mocked(readRenderDownload).mockResolvedValue(null);
    const res = await get();
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('render_not_found');
    expect(emit).not.toHaveBeenCalled();
  });

  it('a malformed render id is 404 before any read', async () => {
    guard.mockResolvedValueOnce(permitted(['view_projects', 'export']));
    const res = await get('nope');
    expect(res.status).toBe(404);
    expect(readRenderDownload).not.toHaveBeenCalled();
  });

  it('Storage not answering is 503', async () => {
    guard.mockResolvedValueOnce(permitted(['view_projects', 'export']));
    vi.mocked(readRenderDownload).mockRejectedValue(new StorageError('storage_unavailable'));
    const res = await get();
    expect(res.status).toBe(503);
  });

  it('a failed emit is reported and the download still answers', async () => {
    guard.mockResolvedValueOnce(permitted(['view_projects', 'export']));
    stored(null, null);
    vi.mocked(emit).mockRejectedValueOnce(new Error('down'));
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Disposition')).toContain('filename="render.png"');
    expect(reportError).toHaveBeenCalled();
  });
});
