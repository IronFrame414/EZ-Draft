// EZD-3130 AC-EZD-3130-1, -3: the selection forms' Read route. Needs Edit model on the project; POST queues the read
// through startCatalogLinkRead and answers 202 { jobId }, or 400 invalid_url when the server refused the address
// before any job; GET answers the read's fill or 404 read_not_found. The reads themselves are
// server/selections/link-read.db.test.ts.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
vi.mock('../../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({}),
}));
vi.mock('../../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../../server/catalog/read-link', () => ({
  startCatalogLinkRead: vi.fn(),
}));
vi.mock('../../../../../../server/selections/link-read', () => ({
  readSelectionLink: vi.fn(),
}));

import { requireApiPermission, requirePermission } from '../../../../../../server/permissions';
import { startCatalogLinkRead } from '../../../../../../server/catalog/read-link';
import { readSelectionLink } from '../../../../../../server/selections/link-read';
import { GET, POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const J = '33333333-3333-4333-8333-333333333333';
const R = '44444444-4444-4444-8444-444444444444';
const PAGE = 'https://shop.example.com/kitchen/faucets/pull-down-kitchen-faucet-7594-mb';
const permitted = () => ({ session: { appUserId: 'u' }, ctx: {} }) as never;
const guard = vi.mocked(requireApiPermission);
const scope = vi.mocked(requirePermission);
const start = vi.mocked(startCatalogLinkRead);
const read = vi.mocked(readSelectionLink);

const post = (body: unknown, id = P) =>
  POST(
    new Request(`http://localhost/api/projects/${id}/material-selections/read-link`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
const get = (q: string, id = P) =>
  GET(new Request(`http://localhost/api/projects/${id}/material-selections/read-link${q}`), {
    params: Promise.resolve({ id }),
  });

describe('EZD-3130 read-link route', () => {
  afterEach(() => vi.clearAllMocks());

  it('AC-EZD-3130-1 asks for Edit model on the project and answers 202 with the job', async () => {
    guard.mockResolvedValueOnce(permitted());
    start.mockResolvedValueOnce({ jobId: J });
    const res = await post({ url: ` ${PAGE} ` });
    expect(guard).toHaveBeenCalledWith('edit_model');
    expect(scope).toHaveBeenCalledWith({}, 'edit_model', { projectId: P });
    expect(res.status).toBe(202);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ jobId: J });
    expect(start.mock.calls[0]!.slice(1)).toEqual([P, PAGE]);
  });

  it('AC-EZD-3130-3 an address the server refuses answers 400 invalid_url; a bad body or project queues nothing', async () => {
    guard.mockResolvedValue(permitted());
    start.mockResolvedValueOnce({ refused: 'invalid_url' });
    const refused = await post({ url: 'ftp://shop.example.com/p' });
    expect(refused.status).toBe(400);
    expect((await refused.json()).error.code).toBe('invalid_url');
    expect((await post({ url: PAGE, price: 1 })).status).toBe(400);
    expect((await post({ url: '' })).status).toBe(400);
    expect((await post({ url: PAGE }, 'not-a-project')).status).toBe(404);
    expect(start).toHaveBeenCalledTimes(1);
  });

  it('without Edit model nothing is read or queued', async () => {
    guard.mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }),
    );
    expect((await post({ url: PAGE })).status).toBe(403);
    guard.mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }),
    );
    expect((await get(`?id=${R}`)).status).toBe(403);
    expect(start).not.toHaveBeenCalled();
    expect(read).not.toHaveBeenCalled();
  });

  it('AC-EZD-3130-1 GET answers the read of this project; a malformed or unknown id is 404 read_not_found', async () => {
    guard.mockResolvedValue(permitted());
    const fill = {
      readId: R,
      sourceUrl: PAGE,
      name: 'Pull-down kitchen faucet, 1 handle',
      width: 2.25,
      height: 17.5,
      imageUrl: null,
    };
    read.mockResolvedValueOnce(fill);
    const res = await get(`?id=${R}`);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ read: fill });
    expect(read.mock.calls[0]!.slice(1)).toEqual([P, R]);
    read.mockResolvedValueOnce(null);
    const gone = await get(`?id=${R}`);
    expect(gone.status).toBe(404);
    expect((await gone.json()).error.code).toBe('read_not_found');
    expect((await get('?id=nope')).status).toBe(404);
    expect((await get('')).status).toBe(404);
    expect(read).toHaveBeenCalledTimes(2);
  });
});
