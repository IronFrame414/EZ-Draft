// EZD-3131 AC-EZD-3131-2, AC-EZD-3131-3: one company selection. GET needs View projects; PATCH and DELETE need Edit
// catalog; PATCH takes the whole record checked per kind; a refusal from the table is 403; never stored.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
}));
vi.mock('../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({}),
}));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/selections/company-selections', () => ({
  getCompanySelection: vi.fn(),
  updateCompanySelection: vi.fn(),
  deleteCompanySelection: vi.fn(),
}));

import { requireApiPermission } from '../../../../../server/permissions';
import {
  deleteCompanySelection,
  getCompanySelection,
  updateCompanySelection,
} from '../../../../../server/selections/company-selections';
import { DELETE, GET, PATCH } from './route';

const T = '22222222-2222-4222-8222-222222222222';
const C = '55555555-5555-4555-8555-555555555555';
const permitted = () => ({ session: { appUserId: 'u' }, ctx: {} }) as never;
const guard = vi.mocked(requireApiPermission);

const COLOR = {
  kind: 'color',
  name: 'Cabinet white',
  data: { brand: null, code: null, hex: '#EDEAE0', sheen: null },
};
const COMPANY = {
  id: C,
  projectId: null,
  sourceSelectionId: null,
  ...COLOR,
  createdAt: '2026-12-23T12:00:00Z',
  updatedAt: '2026-12-23T12:00:00Z',
};
const url = `http://localhost/api/company/material-selections/${C}`;
const params = (selectionId = C) => ({ params: Promise.resolve({ selectionId }) });

describe('EZD-3131 company material-selections [selectionId] route', () => {
  afterEach(() => vi.clearAllMocks());

  it('AC-EZD-3131-3 GET asks for View projects; a row outside the catalog is 404', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(getCompanySelection).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      value: COMPANY as never,
    });
    const res = await GET(new Request(url), params());
    expect(guard).toHaveBeenCalledWith('view_projects');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ selection: COMPANY });

    guard.mockResolvedValueOnce(permitted());
    vi.mocked(getCompanySelection).mockResolvedValueOnce({
      ok: false,
      code: 'selection_not_found',
    });
    expect((await GET(new Request(url), params())).status).toBe(404);

    guard.mockResolvedValueOnce(permitted());
    expect((await GET(new Request(url), params('nope'))).status).toBe(404);
    expect(vi.mocked(getCompanySelection)).toHaveBeenCalledTimes(2);
  });

  it('AC-EZD-3131-2 PATCH asks for Edit catalog and replaces the whole record', async () => {
    guard.mockResolvedValueOnce(permitted());
    const next = { ...COLOR, name: 'Cabinet white, warm', data: { ...COLOR.data, hex: '#F0EBDD' } };
    vi.mocked(updateCompanySelection).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      value: { ...COMPANY, ...next } as never,
    });
    const res = await PATCH(
      new Request(url, { method: 'PATCH', body: JSON.stringify(next) }),
      params(),
    );
    expect(guard).toHaveBeenCalledWith('edit_catalog');
    expect(vi.mocked(updateCompanySelection)).toHaveBeenCalledWith(expect.anything(), {
      selectionId: C,
      selection: next,
    });
    expect(res.status).toBe(200);
    expect((await res.json()).selection.name).toBe('Cabinet white, warm');
  });

  it('AC-EZD-3131-3 PATCH refuses a bad body, a kind change and a table refusal', async () => {
    guard.mockResolvedValueOnce(permitted());
    const bad = await PATCH(
      new Request(url, {
        method: 'PATCH',
        body: JSON.stringify({ ...COLOR, data: { ...COLOR.data, hex: '#FFF' } }),
      }),
      params(),
    );
    expect(bad.status).toBe(400);
    expect(vi.mocked(updateCompanySelection)).not.toHaveBeenCalled();
    for (const [code, status] of [
      ['kind_changed', 400],
      ['permission_denied', 403],
      ['selection_not_found', 404],
    ] as const) {
      guard.mockResolvedValueOnce(permitted());
      vi.mocked(updateCompanySelection).mockResolvedValueOnce({ ok: false, code });
      const res = await PATCH(
        new Request(url, { method: 'PATCH', body: JSON.stringify(COLOR) }),
        params(),
      );
      expect(res.status).toBe(status);
    }
  });

  it('AC-EZD-3131-3 DELETE asks for Edit catalog; without it nothing is deleted', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(deleteCompanySelection).mockResolvedValueOnce({ ok: true, tenantId: T, value: null });
    const res = await DELETE(new Request(url, { method: 'DELETE' }), params());
    expect(guard).toHaveBeenCalledWith('edit_catalog');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    guard.mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }),
    );
    expect((await DELETE(new Request(url, { method: 'DELETE' }), params())).status).toBe(403);
    expect(vi.mocked(deleteCompanySelection)).toHaveBeenCalledTimes(1);
  });
});
