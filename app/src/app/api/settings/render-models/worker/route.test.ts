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
}));
vi.mock('../../../../../server/renders/credits', () => ({ loadRenderCredits: vi.fn() }));

import { loadRenderCredits } from '../../../../../server/renders/credits';
import { loadWorkerSummary } from '../../../../../server/renders/worker';
import { GET, PATCH } from './route';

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
      for (const call of [GET, patch]) {
        vi.mocked(loadWorkerSummary).mockResolvedValueOnce({ ...SUMMARY, cloudUsd: 1.5 } as never);
        vi.mocked(loadRenderCredits).mockResolvedValueOnce({ mode } as never);
        const res = await call();
        expect(res.status, mode).toBe(200);
        expect(await res.json(), mode).toEqual(SUMMARY);
      }
    }
  });

  it('AC-EZD-1714-4 a company not on credits keeps cloudUsd', async () => {
    for (const call of [GET, patch]) {
      vi.mocked(loadWorkerSummary).mockResolvedValueOnce({ ...SUMMARY, cloudUsd: 1.5 } as never);
      vi.mocked(loadRenderCredits).mockResolvedValueOnce({ mode: 'none' });
      expect(await (await call()).json()).toEqual({ ...SUMMARY, cloudUsd: 1.5 });
    }
  });
});
