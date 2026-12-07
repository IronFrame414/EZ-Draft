// EZD-1010 (S07 Permissions "See option cost deltas: See company costs. Without it, the cost value is hidden; the
// 'Internal' label stays."; S07 Controls "Option cost detail ... See company costs. Internal only."; AC-EZD-1010-2;
// vault/build/assumptions/EZD-1010.md Settled "Cost visibility and editing", "Duplicate option"). The real permission
// check (requirePermission) runs on a stubbed permission context; the database calls are stubbed (their rules are
// proved in server/db/design-option-cost-lines.db.test.ts).
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../server/permissions', async (actual) => ({
  ...(await actual<typeof import('../../../../../../server/permissions')>()),
  requireApiPermission: vi.fn(),
}));
vi.mock('../../../../../../server/auth/supabase-server', () => ({ createSessionClient: () => ({}) }));
vi.mock('../../../../../../server/errors/route-failure', () => ({ reportRouteFailure: vi.fn(async () => {}) }));
vi.mock('../../../../../../server/design-options/cost-lines', async (actual) => ({
  ...(await actual<typeof import('../../../../../../server/design-options/cost-lines')>()),
  listCostLines: vi.fn(),
  setCostLines: vi.fn(),
  copyCostLines: vi.fn(),
  writableLockEpoch: vi.fn(async () => 3),
}));

import { copyCostLines, listCostLines, setCostLines } from '../../../../../../server/design-options/cost-lines';
import { requireApiPermission } from '../../../../../../server/permissions';
import { POST as COPY } from './copy/route';
import { GET, PUT } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const U = '33333333-3333-4333-8333-333333333333';
const OPT_A = '80000000-0000-4000-8000-00000000000a';
const OPT_B = '80000000-0000-4000-8000-00000000000b';
const guard = vi.mocked(requireApiPermission);

const as = (...permissions: string[]) =>
  ({
    session: { appUserId: U },
    ctx: { permissions: new Set(permissions), scope: 'all', listedProjectIds: new Set<string>() },
  }) as never;

const LINES = [
  { id: 'l1', optionId: OPT_B, item: '6x8 box beam', qty: 3, unitCost: 412.5, sort: 0 },
  { id: 'l2', optionId: OPT_B, item: 'Stain', qty: 12.5, unitCost: 8.1, sort: 1 },
];

const url = `http://localhost/api/projects/${P}/design-options/cost-lines`;
const params = { params: Promise.resolve({ id: P }) };
const get = () => GET(new Request(url), params);
const put = (body: unknown) => PUT(new Request(url, { method: 'PUT', body: JSON.stringify(body) }), params);
const copy = (body: unknown) => COPY(new Request(`${url}/copy`, { method: 'POST', body: JSON.stringify(body) }), params);

describe('EZD-1010 design option cost-lines route', () => {
  afterEach(() => vi.clearAllMocks());

  it('GET with See company costs answers the lines, no-store', async () => {
    guard.mockResolvedValueOnce(as('view_projects', 'see_company_costs'));
    vi.mocked(listCostLines).mockResolvedValueOnce(LINES);
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ lines: LINES });
  });

  it('AC-EZD-1010-2: GET without See company costs is 403 and no line, cost or total is read or sent', async () => {
    guard.mockResolvedValueOnce(as('view_projects', 'edit_model'));
    const res = await get();
    expect(res.status).toBe(403);
    const text = await res.text();
    expect(text).not.toMatch(/unitCost|412|qty|item/);
    expect(listCostLines).not.toHaveBeenCalled();
  });

  it('PUT needs Edit model and See company costs; a bad body is 400; a lock held by another is 409', async () => {
    const body = { optionId: OPT_B, lines: [{ item: 'Stain', qty: 12.5, unitCost: 8.1 }] };
    guard.mockResolvedValueOnce(as('view_projects', 'edit_model'));
    expect((await put(body)).status).toBe(403);
    guard.mockResolvedValueOnce(as('view_projects', 'see_company_costs'));
    expect((await put(body)).status).toBe(403);
    expect(setCostLines).not.toHaveBeenCalled();

    for (const bad of [
      { optionId: OPT_B, lines: [{ item: '', qty: 1, unitCost: 1 }] },
      { optionId: OPT_B, lines: [{ item: 'Beam', qty: 0, unitCost: 1 }] },
      { optionId: OPT_B, lines: [{ item: 'Beam', qty: 1, unitCost: -0.01 }] },
      { optionId: 'nope', lines: [] },
    ]) {
      guard.mockResolvedValueOnce(as('edit_model', 'see_company_costs'));
      expect((await put(bad)).status).toBe(400);
    }
    expect(setCostLines).not.toHaveBeenCalled();

    guard.mockResolvedValueOnce(as('edit_model', 'see_company_costs'));
    vi.mocked(setCostLines).mockResolvedValueOnce({ ok: false, code: 'stale_lock_epoch' });
    expect((await put(body)).status).toBe(409);

    guard.mockResolvedValueOnce(as('edit_model', 'see_company_costs'));
    vi.mocked(setCostLines).mockResolvedValueOnce({ ok: true });
    vi.mocked(listCostLines).mockResolvedValueOnce(LINES);
    const ok = await put(body);
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({ lines: LINES });
    expect(setCostLines).toHaveBeenLastCalledWith(
      {},
      { projectId: P, optionId: OPT_B, lines: body.lines, lockEpoch: 3 },
    );
  });

  it('copy (Duplicate option) needs Edit model only and answers no cost', async () => {
    guard.mockResolvedValueOnce(as('view_projects', 'see_company_costs'));
    expect((await copy({ from: OPT_A, to: OPT_B })).status).toBe(403);
    guard.mockResolvedValueOnce(as('edit_model'));
    expect((await copy({ from: OPT_A, to: OPT_A })).status).toBe(400);
    guard.mockResolvedValueOnce(as('edit_model'));
    vi.mocked(copyCostLines).mockResolvedValueOnce({ ok: true });
    const ok = await copy({ from: OPT_A, to: OPT_B });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toEqual({});
    expect(copyCostLines).toHaveBeenCalledWith({}, { projectId: P, from: OPT_A, to: OPT_B, lockEpoch: 3 });
    guard.mockResolvedValueOnce(as('edit_model'));
    vi.mocked(copyCostLines).mockResolvedValueOnce({ ok: false, code: 'not_found' });
    expect((await copy({ from: OPT_A, to: OPT_B })).status).toBe(404);
  });
});
