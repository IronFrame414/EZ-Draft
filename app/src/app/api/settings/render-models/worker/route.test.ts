// EZD-1714 (AC-EZD-1714-5 "provider cost is never shown to company members"; AC-EZD-1714-4 Worth Properties is not on
// credits): the worker card's cloudUsd (the sum of cloud renders' provider cost) never reaches a company on credits or
// in its trial, on GET or after PATCH; a company not on credits keeps it.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/permissions')>()),
  requireApiPermission: vi.fn(async () => ({ session: { appUserId: 'u' }, ctx: {} })),
}));
vi.mock('../../../../../server/auth/supabase-server', () => ({ createSessionClient: () => ({}) }));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/renders/worker', () => ({
  connectWorker: vi.fn(),
  loadWorkerSummary: vi.fn(),
  setLocalFirst: vi.fn(async () => ({ ok: true })),
  // EZD-2240: Revoke.
  revokeWorker: vi.fn(async () => ({ ok: true, revoked: true })),
}));
vi.mock('../../../../../server/renders/credits', () => ({ loadRenderCredits: vi.fn() }));

import { loadRenderCredits } from '../../../../../server/renders/credits';
import { requireApiPermission } from '../../../../../server/permissions';
import {
  connectWorker,
  loadWorkerSummary,
  revokeWorker,
  setLocalFirst,
} from '../../../../../server/renders/worker';
import { DELETE, GET, PATCH, POST } from './route';

const SUMMARY = { worker: null, company: 'Acme', localFirst: true, cloudRuns: 4 };
const patch = () =>
  PATCH(
    new Request('http://localhost/api/settings/render-models/worker', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ localFirst: true }),
    }),
  );

describe('EZD-1714 worker route: no cloud dollars for a company on credits', () => {
  afterEach(() => vi.clearAllMocks());

  it('AC-EZD-1714-5 on credits or in the trial: GET and PATCH answer without cloudUsd', async () => {
    for (const mode of ['credits', 'trial'] as const) {
      // EZD-2240: DELETE (Revoke) answers the card as GET does.
      for (const call of [GET, patch, DELETE]) {
        vi.mocked(loadWorkerSummary).mockResolvedValueOnce({ ...SUMMARY, cloudUsd: 1.5 } as never);
        vi.mocked(loadRenderCredits).mockResolvedValueOnce({ mode } as never);
        const res = await call();
        expect(res.status, mode).toBe(200);
        expect(await res.json(), mode).toEqual(SUMMARY);
      }
    }
  });

  it('AC-EZD-1714-4 a company not on credits keeps cloudUsd', async () => {
    for (const call of [GET, patch, DELETE]) {
      vi.mocked(loadWorkerSummary).mockResolvedValueOnce({ ...SUMMARY, cloudUsd: 1.5 } as never);
      vi.mocked(loadRenderCredits).mockResolvedValueOnce({ mode: 'none' });
      expect(await (await call()).json()).toEqual({ ...SUMMARY, cloudUsd: 1.5 });
    }
  });
});

// EZD-2240 (AC-EZD-2240-1 Revoke; AC-EZD-2240-4 "a member without the permission ... can neither see nor issue nor
// revoke a token"): every method needs settings_render_models and stops at the guard's 403 before any read or write.
describe('EZD-2240 worker route: Revoke, and the permission on every method', () => {
  afterEach(() => vi.clearAllMocks());

  it('AC-EZD-2240-1 DELETE revokes through revokeWorker and answers the card, no-store', async () => {
    vi.mocked(loadWorkerSummary).mockResolvedValueOnce({ ...SUMMARY } as never);
    vi.mocked(loadRenderCredits).mockResolvedValueOnce({ mode: 'none' });
    const res = await DELETE();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual(SUMMARY);
    expect(revokeWorker).toHaveBeenCalledTimes(1);
  });

  it('AC-EZD-2240-4 the database refusal (another company, or no switch) is 403 on DELETE', async () => {
    vi.mocked(revokeWorker).mockResolvedValueOnce({ ok: false, code: 'permission_denied' });
    const res = await DELETE();
    expect(res.status).toBe(403);
    expect(loadWorkerSummary).not.toHaveBeenCalled();
  });

  it('AC-EZD-2240-4 without the permission GET, POST, PATCH and DELETE are 403 and nothing is read or written', async () => {
    const guard = vi.mocked(requireApiPermission);
    for (const call of [GET, POST, patch, DELETE]) {
      guard.mockResolvedValueOnce(
        Response.json({ error: { code: 'permission_denied' } }, { status: 403 }) as never,
      );
      expect((await call()).status).toBe(403);
    }
    expect(guard.mock.calls.every((c) => c[0] === 'settings_render_models')).toBe(true);
    expect(loadWorkerSummary).not.toHaveBeenCalled();
    expect(connectWorker).not.toHaveBeenCalled();
    expect(setLocalFirst).not.toHaveBeenCalled();
    expect(revokeWorker).not.toHaveBeenCalled();
  });
});
