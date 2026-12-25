// EZD-3127 AC-EZD-3127-1, -2: the product image route. Needs Edit model; the record is checked as the EZD-3124 routes
// check it (a real width or height of zero is refused before any write); a file over the catalog item files' limit
// (4,000,000 bytes) is refused before it is read; the server's refusals (file_type, file_too_large, file_required)
// answer 400 with their code; a new one answers 201, a change 200. The store itself is
// server/selections/product-images.db.test.ts.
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
vi.mock('../../../../../../server/selections/product-images', () => ({
  saveProductImage: vi.fn(),
}));

import { requireApiPermission } from '../../../../../../server/permissions';
import { saveProductImage } from '../../../../../../server/selections/product-images';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const T = '22222222-2222-4222-8222-222222222222';
const S = '44444444-4444-4444-8444-444444444444';
const permitted = () => ({ session: { appUserId: 'u' }, ctx: {} }) as never;
const guard = vi.mocked(requireApiPermission);
const save = vi.mocked(saveProductImage);

const RECORD = {
  kind: 'product_image',
  name: 'Oak leaf wallpaper',
  data: { imagePath: null, width: 24, height: 24, productName: 'Oak leaf wallpaper', link: null },
};
const PNG = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const STORED = {
  id: S,
  projectId: P,
  sourceSelectionId: null,
  ...RECORD,
  data: { ...RECORD.data, imagePath: `${T}/${P}/selections/${S}/a.webp` },
  createdAt: '2026-12-23T12:00:00Z',
  updatedAt: '2026-12-23T12:00:00Z',
};

function post(parts: { selection?: unknown; file?: Blob; selectionId?: string }, id = P) {
  const form = new FormData();
  if (parts.selection !== undefined) form.set('selection', JSON.stringify(parts.selection));
  if (parts.file !== undefined) form.set('file', parts.file, 'photo.png');
  if (parts.selectionId !== undefined) form.set('selectionId', parts.selectionId);
  return POST(new Request(`http://localhost/api/projects/${id}/material-selections/product-image`, {
    method: 'POST',
    body: form,
  }), { params: Promise.resolve({ id }) });
}

describe('EZD-3127 product-image route', () => {
  afterEach(() => vi.clearAllMocks());

  it('AC-EZD-3127-1 asks for Edit model, sends the record and the photo, and answers 201 for a new one', async () => {
    guard.mockResolvedValueOnce(permitted());
    save.mockResolvedValueOnce({ ok: true, tenantId: T, value: STORED as never });
    const res = await post({ selection: RECORD, file: new Blob([PNG]) });
    expect(guard).toHaveBeenCalledWith('edit_model');
    expect(res.status).toBe(201);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({ selection: STORED });
    const call = save.mock.calls[0]![1];
    expect(call).toMatchObject({ projectId: P, selectionId: null, selection: RECORD });
    expect(call.bytes).toEqual(PNG);
  });

  it('a change names the selection and answers 200; without a file it sends no bytes', async () => {
    guard.mockResolvedValueOnce(permitted());
    save.mockResolvedValueOnce({ ok: true, tenantId: T, value: STORED as never });
    const res = await post({ selection: RECORD, selectionId: S });
    expect(res.status).toBe(200);
    expect(save.mock.calls[0]![1]).toMatchObject({ selectionId: S, bytes: null });
  });

  it('AC-EZD-3127-2 a real width or height of zero, below zero or missing is refused before any write', async () => {
    for (const data of [
      { ...RECORD.data, width: 0 },
      { ...RECORD.data, height: -24 },
      { ...RECORD.data, width: null },
      { ...RECORD.data, height: '2 ft' },
    ]) {
      guard.mockResolvedValueOnce(permitted());
      const res = await post({ selection: { ...RECORD, data }, file: new Blob([PNG]) });
      expect(res.status).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: 'invalid_input' } });
    }
    for (const selection of [undefined, { ...RECORD, kind: 'color' }]) {
      guard.mockResolvedValueOnce(permitted());
      expect((await post({ selection, file: new Blob([PNG]) })).status).toBe(400);
    }
    expect(save).not.toHaveBeenCalled();
  });

  it('AC-EZD-3127-2 a file over 4,000,000 bytes is refused before it is read', async () => {
    guard.mockResolvedValueOnce(permitted());
    const big = new Uint8Array(4_000_001);
    big.set(PNG);
    const res = await post({ selection: RECORD, file: new Blob([big]) });
    expect(res.status).toBe(400);
    expect(await res.json()).toMatchObject({ error: { code: 'file_too_large' } });
    expect(save).not.toHaveBeenCalled();
  });

  it("AC-EZD-3127-2 the server's refusals answer with their code", async () => {
    for (const [code, status] of [
      ['file_type', 400],
      ['file_too_large', 400],
      ['file_required', 400],
      ['permission_denied', 403],
      ['project_not_found', 404],
      ['selection_not_found', 404],
      ['kind_changed', 400],
    ] as const) {
      guard.mockResolvedValueOnce(permitted());
      save.mockResolvedValueOnce({ ok: false, code });
      const res = await post({ selection: RECORD, file: new Blob([PNG]) });
      expect(res.status, code).toBe(status);
    }
  });

  it('a malformed project or selection id is 404', async () => {
    guard.mockResolvedValueOnce(permitted());
    expect((await post({ selection: RECORD }, 'nope')).status).toBe(404);
    guard.mockResolvedValueOnce(permitted());
    expect((await post({ selection: RECORD, selectionId: 'nope' })).status).toBe(404);
    expect(save).not.toHaveBeenCalled();
  });

  it("EZD-3130 AC-EZD-3130-1 a readId with no file is passed on; a malformed one or a read that is not the caller's is 404", async () => {
    const R = '55555555-5555-4555-8555-555555555555';
    const send = (readId: string) => {
      const form = new FormData();
      form.set('selection', JSON.stringify(RECORD));
      form.set('readId', readId);
      return POST(
        new Request(`http://localhost/api/projects/${P}/material-selections/product-image`, {
          method: 'POST',
          body: form,
        }),
        {
          params: Promise.resolve({ id: P }),
        },
      );
    };
    guard.mockResolvedValue(permitted());
    save.mockResolvedValueOnce({ ok: true, tenantId: T, value: STORED as never });
    expect((await send(R)).status).toBe(201);
    expect(save.mock.calls[0]![1]).toMatchObject({
      projectId: P,
      selectionId: null,
      bytes: null,
      readId: R,
    });
    save.mockResolvedValueOnce({ ok: false, code: 'read_not_found' });
    const gone = await send(R);
    expect(gone.status).toBe(404);
    expect((await gone.json()).error.code).toBe('read_not_found');
    expect((await send('nope')).status).toBe(404);
    expect(save).toHaveBeenCalledTimes(2);
  });
});
