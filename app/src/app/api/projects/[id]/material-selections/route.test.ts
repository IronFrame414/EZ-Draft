// EZD-3124 AC-EZD-3124-1, AC-EZD-3124-3: the list needs View projects; a new selection needs Edit model (no lock);
// the body is checked per kind before any write (a hex that is not six digits, a size of zero or less, a pattern
// outside stack, offset, herringbone and diagonal, a negative grout width, a cost or price key); answers carry no
// cost or price.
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
vi.mock('../../../../../server/selections/material-selections', () => ({
  listSelections: vi.fn(),
  createSelection: vi.fn(),
}));

// EZD-3131: choosing a company selection.
vi.mock('../../../../../server/selections/company-selections', () => ({
  chooseCompanySelection: vi.fn(),
}));

import { requireApiPermission } from '../../../../../server/permissions';
import { chooseCompanySelection } from '../../../../../server/selections/company-selections';
import {
  createSelection,
  listSelections,
} from '../../../../../server/selections/material-selections';
import { GET, POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const T = '22222222-2222-4222-8222-222222222222';
const S = '44444444-4444-4444-8444-444444444444';
const permitted = () => ({ session: { appUserId: 'u' }, ctx: {} }) as never;
const guard = vi.mocked(requireApiPermission);

const TILE = {
  kind: 'tile_plank',
  name: 'Floor tile',
  data: {
    imagePath: null,
    width: 12,
    length: 24,
    pattern: 'herringbone',
    groutWidth: 0.125,
    groutColor: '#808080',
  },
};
const STORED = {
  id: S,
  projectId: P,
  ...TILE,
  createdAt: '2026-12-23T12:00:00Z',
  updatedAt: '2026-12-23T12:00:00Z',
};
const MONEY = /cost|price|sell|markup|supplier/i;

const post = (body: unknown, id = P) =>
  POST(
    new Request(`http://localhost/api/projects/${id}/material-selections`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
const get = (id = P) =>
  GET(new Request(`http://localhost/api/projects/${id}/material-selections`), {
    params: Promise.resolve({ id }),
  });

describe('EZD-3124 material-selections route', () => {
  afterEach(() => vi.clearAllMocks());

  it('AC-EZD-3124-3 GET asks for View projects and lists the selections with no money key, no-store', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(listSelections).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      value: [STORED as never],
    });
    const res = await get();
    expect(guard).toHaveBeenCalledWith('view_projects');
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const text = await res.text();
    expect(JSON.parse(text)).toEqual({ selections: [STORED] });
    expect(text).not.toMatch(MONEY);

    guard.mockResolvedValueOnce(permitted());
    vi.mocked(listSelections).mockResolvedValueOnce({ ok: false, code: 'project_not_found' });
    expect((await get()).status).toBe(404);

    guard.mockResolvedValueOnce(permitted());
    expect((await get('nope')).status).toBe(404);
  });

  it('AC-EZD-3124-1 POST asks for Edit model and saves the checked body', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(createSelection).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      value: STORED as never,
    });
    const res = await post({ ...TILE, name: '  Floor tile ' });
    expect(guard).toHaveBeenCalledWith('edit_model');
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ selection: STORED });
    expect(vi.mocked(createSelection).mock.calls[0]![1]).toEqual({ projectId: P, selection: TILE });
  });

  it('AC-EZD-3124-1 POST refuses each bad value with 400 before any write', async () => {
    const color = {
      kind: 'color',
      name: 'White',
      data: { brand: null, code: null, hex: '#FFFFFF', sheen: null },
    };
    const slab = {
      kind: 'stone_slab',
      name: 'Quartz',
      data: { imagePath: null, width: 126, height: 63, vein: 'vertical' },
    };
    const bad = [
      { ...color, data: { ...color.data, hex: '#FFF' } },
      { ...color, data: { ...color.data, hex: 'FFFFFF' } },
      { ...slab, data: { ...slab.data, width: 0 } },
      { ...slab, data: { ...slab.data, height: -12 } },
      { ...TILE, data: { ...TILE.data, length: 0 } },
      { ...TILE, data: { ...TILE.data, pattern: 'basketweave' } },
      { ...TILE, data: { ...TILE.data, groutWidth: -0.125 } },
      { ...TILE, data: { ...TILE.data, unitCost: 4.5 } },
      { ...TILE, price: 4.5 },
      { ...TILE, name: '' },
      null,
    ];
    for (const body of bad) {
      guard.mockResolvedValueOnce(permitted());
      const res = await post(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
    }
    expect(createSelection).not.toHaveBeenCalled();
  });

  it('AC-EZD-3124-3 without Edit model the guard answer is returned as is and nothing is written', async () => {
    guard.mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }),
    );
    expect((await post(TILE)).status).toBe(403);
    expect(guard).toHaveBeenCalledWith('edit_model');
    expect(createSelection).not.toHaveBeenCalled();
  });

  it('POST: refused by the database is 403, a path outside the company is 400', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(createSelection).mockResolvedValueOnce({ ok: false, code: 'permission_denied' });
    expect((await post(TILE)).status).toBe(403);
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(createSelection).mockResolvedValueOnce({ ok: false, code: 'invalid_input' });
    expect((await post(TILE)).status).toBe(400);
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(createSelection).mockResolvedValueOnce({ ok: false, code: 'project_not_found' });
    expect((await post(TILE)).status).toBe(404);
  });
});

// EZD-3131 AC-EZD-3131-2: POST { sourceSelectionId } copies a company selection into the project (Edit model, project
// scope) and answers the copy, whose sourceSelectionId names the company row.
describe('EZD-3131 choosing a company selection', () => {
  afterEach(() => vi.clearAllMocks());
  const C = '55555555-5555-4555-8555-555555555555';
  const COPY = { ...STORED, sourceSelectionId: C };

  it('AC-EZD-3131-2 POST { sourceSelectionId } asks for Edit model and answers the project copy', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(chooseCompanySelection).mockResolvedValueOnce({
      ok: true,
      tenantId: T,
      value: COPY as never,
    });
    const res = await post({ sourceSelectionId: C });
    expect(guard).toHaveBeenCalledWith('edit_model');
    expect(vi.mocked(chooseCompanySelection)).toHaveBeenCalledWith(expect.anything(), {
      projectId: P,
      companySelectionId: C,
    });
    expect(createSelection).not.toHaveBeenCalled();
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ selection: COPY });
  });

  it('AC-EZD-3131-2 a company selection that is not in the catalog is 404, a bad id is 400', async () => {
    guard.mockResolvedValueOnce(permitted());
    vi.mocked(chooseCompanySelection).mockResolvedValueOnce({
      ok: false,
      code: 'selection_not_found',
    });
    const res = await post({ sourceSelectionId: C });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('selection_not_found');
    guard.mockResolvedValueOnce(permitted());
    expect((await post({ sourceSelectionId: 'nope' })).status).toBe(400);
    guard.mockResolvedValueOnce(permitted());
    expect((await post({ sourceSelectionId: C, name: 'extra' })).status).toBe(400);
    expect(vi.mocked(chooseCompanySelection)).toHaveBeenCalledTimes(1);
  });
});
