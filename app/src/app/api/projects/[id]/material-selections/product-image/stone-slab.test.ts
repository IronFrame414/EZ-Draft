// EZD-3129 (2.5D build spec "Selection types", row Stone or slab: "Slab image, real size, vein direction";
// vault/build/assumptions/EZD-3129.md): the product image route also takes a stone_slab record with its slab photo,
// checked as the EZD-3124 routes check it: a real width or height of zero and a vein that is not horizontal or vertical
// are refused before any write. The store itself is server/selections/stone-slab-images.db.test.ts.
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
  kind: 'stone_slab',
  name: 'Calacatta slab',
  data: { imagePath: null, width: 126, height: 63, vein: 'vertical' },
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

describe('EZD-3129 product-image route takes a stone or slab', () => {
  afterEach(() => vi.clearAllMocks());

  it('a new slab with its photo is sent on and answers 201', async () => {
    guard.mockResolvedValueOnce(permitted());
    save.mockResolvedValueOnce({ ok: true, tenantId: T, value: STORED as never });
    const res = await post({ selection: RECORD, file: new Blob([PNG]) });
    expect(guard).toHaveBeenCalledWith('edit_model');
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ selection: STORED });
    expect(save.mock.calls[0]![1]).toMatchObject({ projectId: P, selectionId: null, selection: RECORD });
  });

  it('a size of zero, a missing size or an unknown vein is refused before any write', async () => {
    for (const data of [
      { ...RECORD.data, width: 0 },
      { ...RECORD.data, height: -63 },
      { ...RECORD.data, height: null },
      { ...RECORD.data, vein: 'diagonal' },
      { imagePath: null, width: 126, height: 63 },
    ]) {
      guard.mockResolvedValueOnce(permitted());
      const res = await post({ selection: { ...RECORD, data }, file: new Blob([PNG]) });
      expect(res.status, JSON.stringify(data)).toBe(400);
      expect(await res.json()).toMatchObject({ error: { code: 'invalid_input' } });
    }
    expect(save).not.toHaveBeenCalled();
  });
});
