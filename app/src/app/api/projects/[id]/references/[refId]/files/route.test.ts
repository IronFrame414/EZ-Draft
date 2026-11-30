// EZD-901b (S11 Permissions "View: View projects"; docs/architecture.md Architect references "EZD-901b serves the
// objects through a server route"): the reference files route. The member's own client reads the row first; a
// reference the caller cannot see is 404 and the secret-key client signs nothing. Mock pattern of the export route
// test (EZD-715).
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
vi.mock('../../../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({ member: true }),
}));
vi.mock('../../../../../../../server/jobs/db', () => ({
  createJobsDbClient: () => ({ secret: true }),
}));
vi.mock('../../../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../../../server/references/reference-read', async (orig) => {
  const real = await orig<typeof import('../../../../../../../server/references/reference-read')>();
  return { ReferenceReadFailure: real.ReferenceReadFailure, referenceFiles: vi.fn() };
});

import { requireApiPermission } from '../../../../../../../server/permissions';
import {
  ReferenceReadFailure,
  referenceFiles,
} from '../../../../../../../server/references/reference-read';
import { GET } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const R = '22222222-2222-4222-8222-222222222222';
const call = (id = P, refId = R) =>
  GET(new Request(`http://localhost/api/projects/${id}/references/${refId}/files`), {
    params: Promise.resolve({ id, refId }),
  });
const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: {}, ctx: {} } as never);

describe('EZD-901b reference files route', () => {
  afterEach(() => vi.clearAllMocks());

  it('EZD-901b answers the signed files, read with the member client first, not stored', async () => {
    signedIn();
    const reference = {
      id: R,
      units: { name: 'inches', inchesPerUnit: 1 },
      space: 0,
      spaces: [{ space: 0, name: 'Model', count: 0 }],
      origin: { x: 0, y: 0 },
      layers: [],
    };
    vi.mocked(referenceFiles).mockResolvedValueOnce(reference);
    const res = await call();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ reference });
    expect(requireApiPermission).toHaveBeenCalledWith('view_projects');
    expect(referenceFiles).toHaveBeenCalledWith({ member: true }, { secret: true }, P, R);
  });

  it('EZD-901b a malformed id is 404 before any read; a reference the caller cannot see is 404', async () => {
    signedIn();
    expect((await call('nope')).status).toBe(404);
    signedIn();
    expect((await call(P, 'nope')).status).toBe(404);
    expect(referenceFiles).not.toHaveBeenCalled();
    signedIn();
    vi.mocked(referenceFiles).mockRejectedValueOnce(
      new ReferenceReadFailure('reference_not_found'),
    );
    const res = await call();
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: 'reference_not_found', message_key: 'error.file_not_found' },
    });
  });

  it('EZD-901b storage trouble is 500', async () => {
    signedIn();
    vi.mocked(referenceFiles).mockRejectedValueOnce(
      new ReferenceReadFailure('storage_unavailable'),
    );
    expect((await call()).status).toBe(500);
  });

  // EZD-905: one layout's files by `?space=n`; a malformed space is 404 before any read.
  it('EZD-905 answers a layout by its space; a malformed space is 404', async () => {
    signedIn();
    const reference = {
      id: R,
      units: { name: 'inches', inchesPerUnit: 1 },
      space: 2,
      spaces: [
        { space: 0, name: 'Model', count: 3 },
        { space: 2, name: 'A2.0 Notes', count: 5 },
      ],
      origin: { x: 0, y: 0 },
      layers: [],
    };
    vi.mocked(referenceFiles).mockResolvedValueOnce(reference);
    const res = await GET(new Request(`http://localhost/api/projects/${P}/references/${R}/files?space=2`), {
      params: Promise.resolve({ id: P, refId: R }),
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ reference });
    expect(referenceFiles).toHaveBeenCalledWith({ member: true }, { secret: true }, P, R, 2);

    signedIn();
    const bad = await GET(new Request(`http://localhost/api/projects/${P}/references/${R}/files?space=-1`), {
      params: Promise.resolve({ id: P, refId: R }),
    });
    expect(bad.status).toBe(404);
    expect((await bad.json()).error.code).toBe('reference_not_found');
    expect(referenceFiles).toHaveBeenCalledTimes(1);
  });
});
