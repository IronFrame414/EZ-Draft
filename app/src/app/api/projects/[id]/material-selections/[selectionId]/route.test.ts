// EZD-3124 AC-EZD-3124-1, AC-EZD-3124-3: reading one selection needs View projects; replacing or deleting it needs
// Edit model; the body is checked per kind before any write; a body of another kind is refused; answers carry no
// cost or price.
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
vi.mock('../../../../../../server/selections/material-selections', () => ({
  getSelection: vi.fn(),
  updateSelection: vi.fn(),
  deleteSelection: vi.fn(),
}));

import { requireApiPermission } from '../../../../../../server/permissions';
import {
  deleteSelection,
  getSelection,
  updateSelection,
} from '../../../../../../server/selections/material-selections';
import { DELETE, GET, PATCH } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const T = '22222222-2222-4222-8222-222222222222';
const S = '44444444-4444-4444-8444-444444444444';
const permitted = () => ({ session: { appUserId: 'u' }, ctx: {} }) as never;
const guard = vi.mocked(requireApiPermission);

const COLOR = {
  kind: 'color',
  name: 'Cabinet white',
  data: { brand: 'Sherwin-Williams', code: 'SW 7008', hex: '#EDEAE0', sheen: 'satin' },
};
const STORED = {
  id: S,
  projectId: P,
  ...COLOR,
  createdAt: '2026-12-23T12:00:00Z',
  updatedAt: '2026-12-23T12:05:00Z',
};
const MONEY = /cost|price|sell|markup|supplier/i;

const url = (id: string, sel: string) =>
  `http://localhost/api/projects/${id}/material-selections/${sel}`;
const ctx = (id = P, selectionId = S) => ({ params: Promise.resolve({ id, selectionId }) });
const patch = (body: unknown, id = P, sel = S) =>
  PATCH(new Request(url(id, sel), { method: 'PATCH', body: JSON.stringify(body) }), ctx(id, sel));

describe('EZD-3124 material-selections/[selectionId] route', () => {
  afterEach(() => vi.clearAllMocks());

  it('AC-EZD-3124-3 GET asks for View projects and answers the selection with no money key', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(getSelection).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      value: STORED as never,
    });
    const res = await GET(new Request(url(P, S)), ctx());
    expect(guard).toHaveBeenCalledWith('view_projects');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ selection: STORED });
    expect(text).not.toMatch(MONEY);

    guard.mockResolvedValueOnce(permitted());
    vi.mocked(getSelection).mockResolvedValueOnce({ ok: false, code: 'selection_not_found' });
    expect((await GET(new Request(url(P, S)), ctx())).status).toBe(404);
    guard.mockResolvedValueOnce(permitted());
    expect((await GET(new Request(url(P, 'nope')), ctx(P, 'nope'))).status).toBe(404);
    expect(getSelection).toHaveBeenCalledTimes(2);
  });

  it('AC-EZD-3124-1 PATCH asks for Edit model and replaces the record', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(updateSelection).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      value: STORED as never,
    });
    const res = await patch(COLOR);
    expect(guard).toHaveBeenCalledWith('edit_model');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ selection: STORED });
    expect(vi.mocked(updateSelection).mock.calls[0]![1]).toEqual({
      projectId: P,
      selectionId: S,
      selection: COLOR,
    });
  });

  it('AC-EZD-3124-1 PATCH refuses a bad body before any write, and a change of kind', async () => {
    for (const body of [
      { ...COLOR, data: { ...COLOR.data, hex: '#EDEAE' } },
      { ...COLOR, data: { ...COLOR.data, price: 30 } },
      { name: 'Only a name' },
    ]) {
      guard.mockResolvedValueOnce(permitted());
      expect((await patch(body)).status, JSON.stringify(body)).toBe(400);
    }
    expect(updateSelection).not.toHaveBeenCalled();
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(updateSelection).mockResolvedValueOnce({ ok: false, code: 'kind_changed' });
    expect((await patch(COLOR)).status).toBe(400);
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(updateSelection).mockResolvedValueOnce({ ok: false, code: 'selection_not_found' });
    expect((await patch(COLOR)).status).toBe(404);
  });

  it('AC-EZD-3124-3 DELETE asks for Edit model; without it the guard answer is returned and nothing goes', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(deleteSelection).mockResolvedValueOnce({ ok: true, tenantId: T, value: null });
    const res = await DELETE(new Request(url(P, S), { method: 'DELETE' }), ctx());
    expect(guard).toHaveBeenCalledWith('edit_model');
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });

    guard.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await DELETE(new Request(url(P, S), { method: 'DELETE' }), ctx())).status).toBe(403);
    guard.mockResolvedValueOnce(new Response(null, { status: 403 }));
    expect((await patch(COLOR)).status).toBe(403);
    expect(deleteSelection).toHaveBeenCalledTimes(1);
    expect(updateSelection).not.toHaveBeenCalled();
  });
});
