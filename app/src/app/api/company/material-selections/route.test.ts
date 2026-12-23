// EZD-3131 AC-EZD-3131-1, AC-EZD-3131-3: the company list needs View projects (every member reads it); Save to company
// catalog needs Edit catalog and the project in the member's scope; the body is { projectId, selectionId } only; a
// refusal from the table is 403; answers carry no cost or price and are never stored.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
vi.mock('../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({}),
}));
vi.mock('../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../server/selections/company-selections', () => ({
  listCompanySelections: vi.fn(),
  saveToCompanyCatalog: vi.fn(),
}));

import { requireApiPermission, requirePermission } from '../../../../server/permissions';
import {
  listCompanySelections,
  saveToCompanyCatalog,
} from '../../../../server/selections/company-selections';
import { GET, POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const T = '22222222-2222-4222-8222-222222222222';
const S = '44444444-4444-4444-8444-444444444444';
const C = '55555555-5555-4555-8555-555555555555';
const permitted = () => ({ session: { appUserId: 'u' }, ctx: { scope: 'all' } }) as never;
const guard = vi.mocked(requireApiPermission);
const MONEY = /cost|price|sell|markup|supplier/i;

const COMPANY = {
  id: C,
  projectId: null,
  sourceSelectionId: null,
  kind: 'color',
  name: 'Cabinet white',
  data: { brand: null, code: null, hex: '#EDEAE0', sheen: null },
  createdAt: '2026-12-23T12:00:00Z',
  updatedAt: '2026-12-23T12:00:00Z',
};

const post = (body: unknown) =>
  POST(
    new Request('http://localhost/api/company/material-selections', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  );

describe('EZD-3131 company material-selections route', () => {
  afterEach(() => vi.clearAllMocks());

  it('AC-EZD-3131-1 GET asks for View projects and lists the company rows, no-store, no money', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(listCompanySelections).mockResolvedValueOnce([COMPANY as never]);
    const res = await GET();
    expect(guard).toHaveBeenCalledWith('view_projects');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ selections: [COMPANY] });
    expect(text).not.toMatch(MONEY);
  });

  it('AC-EZD-3131-3 POST asks for Edit catalog and the project in scope, and answers the new company row', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(saveToCompanyCatalog).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      value: COMPANY as never,
    });
    const res = await post({ projectId: P, selectionId: S });
    expect(guard).toHaveBeenCalledWith('edit_catalog');
    expect(vi.mocked(requirePermission)).toHaveBeenCalledWith(expect.anything(), 'view_projects', {
      projectId: P,
    });
    expect(vi.mocked(saveToCompanyCatalog)).toHaveBeenCalledWith(expect.anything(), {
      projectId: P,
      selectionId: S,
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ selection: COMPANY });
  });

  it('AC-EZD-3131-3 POST without Edit catalog is the guard answer and nothing is saved', async () => {
    guard.mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }),
    );
    const res = await post({ projectId: P, selectionId: S });
    expect(res.status).toBe(403);
    expect(vi.mocked(saveToCompanyCatalog)).not.toHaveBeenCalled();
  });

  it('AC-EZD-3131-1 POST refuses a body that is not { projectId, selectionId } before any write', async () => {
    for (const body of [
      {},
      { projectId: P },
      { projectId: 'x', selectionId: S },
      { projectId: P, selectionId: S, name: 'extra' },
      null,
    ]) {
      guard.mockResolvedValueOnce(permitted());
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: 'invalid_input', message_key: 'error.invalid_input' },
      });
    }
    expect(vi.mocked(saveToCompanyCatalog)).not.toHaveBeenCalled();
  });

  it('AC-EZD-3131-3 POST maps the refusals', async () => {
    const cases = [
      ['permission_denied', 403, 'error.not_authorized'],
      ['selection_not_found', 404, 'error.selection_not_found'],
      ['project_not_found', 404, 'error.project_not_found'],
      ['invalid_input', 400, 'error.invalid_input'],
    ] as const;
    for (const [code, status, key] of cases) {
      guard.mockResolvedValueOnce(permitted());
      vi.mocked(saveToCompanyCatalog).mockResolvedValueOnce({ ok: false, code });
      const res = await post({ projectId: P, selectionId: S });
      expect(res.status).toBe(status);
      expect((await res.json()).error.message_key).toBe(key);
    }
  });
});
