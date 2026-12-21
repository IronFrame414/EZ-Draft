// EZD-3152 (AC-EZD-3152-1..3): PATCH takes a layout import's corrections: a typed wall length { lengthIn, text }, an
// opening's kind { kind }, and a deleted wall or opening (decision rejected). Anything else in those shapes is 400.
// Mock pattern of route.patch.test.ts; the save itself is tested on the local stack in
// server/imports/review-layout.db.test.ts.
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
vi.mock('../../../../../../server/imports/review', () => {
  class ReviewSaveError extends Error {
    constructor(readonly code: string) {
      super(code);
    }
  }
  return {
    importReadsOrderReport: vi.fn(async () => false),
    readImportReview: vi.fn(),
    saveImportReview: vi.fn(),
    ReviewSaveError,
  };
});

import { saveImportReview } from '../../../../../../server/imports/review';
import { requireApiPermission } from '../../../../../../server/permissions';
import { PATCH } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const J = '22222222-2222-4222-8222-222222222222';

const call = (body: unknown) =>
  PATCH(
    new Request(`http://localhost/api/projects/${P}/imports/${J}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id: P, jobId: J }) },
  );
const permitted = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: {}, ctx: {} } as never);

describe('EZD-3152 PATCH layout corrections', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('saves a typed wall length, an opening kind and a deleted wall', async () => {
    const body = {
      mode: null,
      changes: [
        { item_id: 'w3', decision: null, fix: { lengthIn: 120, text: "10'" } },
        { item_id: 'o1', decision: null, fix: { kind: 'cased_opening' } },
        { item_id: 'w4', decision: 'rejected', fix: null },
      ],
    };
    permitted();
    vi.mocked(saveImportReview).mockResolvedValueOnce('saved');
    const res = await call(body);
    expect(res.status).toBe(200);
    expect(saveImportReview).toHaveBeenCalledWith({}, P, J, body);
  });

  it('refuses a length outside a wall length, a kind not read by the sketch read, and extra fields', async () => {
    for (const fix of [
      { lengthIn: 0, text: '0' },
      { lengthIn: 2400.5, text: "200'" },
      { lengthIn: 120, text: '' },
      { lengthIn: 120 },
      { kind: 'garage_door' },
      { kind: 'door', extra: 1 },
    ]) {
      permitted();
      const res = await call({ changes: [{ item_id: 'w1', decision: null, fix }] });
      expect(res.status, JSON.stringify(fix)).toBe(400);
    }
    expect(saveImportReview).not.toHaveBeenCalled();
  });
});
