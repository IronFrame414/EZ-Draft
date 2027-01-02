// EZD-2240 (AC-EZD-2240-3 "Where the Render view says no worker is online, a person with the permission has a link to
// that section; others see the message as today"): the tiers read sends workerSetupLink: true only beside
// workerWaiting: true, and only for a member with Settings > Render worker's switch (settings_render_models).
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/permissions')>()),
  requireApiPermission: vi.fn(),
}));
vi.mock('../../../../../server/auth/supabase-server', () => ({ createSessionClient: () => ({}) }));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/renders/tier-estimate', () => ({
  loadTierCards: vi.fn(async () => []),
}));
vi.mock('../../../../../server/renders/allowance', () => ({
  loadAllowanceLeft: vi.fn(async () => null),
}));
vi.mock('../../../../../server/renders/credits', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/renders/credits')>()),
  loadRenderCredits: vi.fn(async () => ({ mode: 'none' })),
}));
vi.mock('../../../../../server/renders/worker', async (actual) => ({
  ...(await actual<typeof import('../../../../../server/renders/worker')>()),
  loadWorkerOffline: vi.fn(async () => false),
  loadWorkerWaiting: vi.fn(async () => false),
}));

import type { PermissionKey } from '../../../../../lib/permissions/catalog';
import { requireApiPermission } from '../../../../../server/permissions';
import { loadWorkerWaiting } from '../../../../../server/renders/worker';
import { GET } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const guard = vi.mocked(requireApiPermission);

function permitted(keys: PermissionKey[]) {
  return {
    session: { appUserId: 'u1' },
    ctx: { permissions: new Set(keys), scope: 'all', listedProjectIds: new Set() },
  } as never;
}

const get = async () =>
  (await GET(new Request(`http://localhost/api/projects/${P}/renders`), {
    params: Promise.resolve({ id: P }),
  })) as Response;

afterEach(() => vi.clearAllMocks());

describe('EZD-2240 the waiting note links to Settings > Render worker', () => {
  it('AC-EZD-2240-3 a member with settings_render_models gets workerSetupLink beside workerWaiting', async () => {
    guard.mockResolvedValueOnce(permitted(['view_projects', 'settings_render_models']));
    vi.mocked(loadWorkerWaiting).mockResolvedValueOnce(true);
    expect(await (await get()).json()).toEqual({
      tiers: [],
      workerWaiting: true,
      workerSetupLink: true,
    });
  });

  it('AC-EZD-2240-3 a member without it sees the note as today (no link key)', async () => {
    guard.mockResolvedValueOnce(permitted(['view_projects']));
    vi.mocked(loadWorkerWaiting).mockResolvedValueOnce(true);
    expect(await (await get()).json()).toEqual({ tiers: [], workerWaiting: true });
  });

  it('no link key while nothing waits, even with the switch', async () => {
    guard.mockResolvedValueOnce(permitted(['view_projects', 'settings_render_models']));
    expect(await (await get()).json()).toEqual({ tiers: [] });
  });
});
