// EZD-1609 (S15e "badge = item count"; board S15eCatalog nav "Catalog 426"; EZD-103a B6 "no Catalog badge" for a
// company with no items): the Catalog nav badge shows the company's item count, and none at 0 items.
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PERMISSION_KEYS, type PermissionKey } from '../../lib/permissions/catalog';
import type { PermissionContext } from '../permissions';

vi.mock('next/navigation', async (orig) => ({
  ...(await orig<typeof import('next/navigation')>()),
  usePathname: () => '/settings/company',
  useRouter: () => ({ push() {}, replace() {}, refresh: vi.fn() }),
}));
vi.mock('next/server', () => ({ connection: async () => {} }));
vi.mock('../auth/session', () => ({
  requireSession: async () => ({ authUserId: 'a1', appUserId: 'u1', email: 'josh@example.com' }),
}));
vi.mock('../permissions', async (orig) => ({
  ...(await orig<typeof import('../permissions')>()),
  getPermissionContext: vi.fn(),
}));
vi.mock('../auth/supabase-server', () => ({ createSessionClient: () => ({}) }));
vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => ({})) }));
vi.mock('./shell-data', async (orig) => ({
  ...(await orig<typeof import('./shell-data')>()),
  loadSettingsShellData: vi.fn(),
}));

import { reportError } from '../errors/report';
import { getPermissionContext } from '../permissions';
import { SettingsRoot } from './settings-root';
import { loadSettingsShellData } from './shell-data';

const getCtx = vi.mocked(getPermissionContext);
const load = vi.mocked(loadSettingsShellData);
const report = vi.mocked(reportError);

const ctxWith = (keys: readonly PermissionKey[]): PermissionContext => ({
  appUserId: 'u1',
  membershipId: 'm1',
  scope: 'all',
  permissions: new Set<PermissionKey>(keys),
  listedProjectIds: new Set(),
});
const DATA = {
  companyName: 'Worth Properties',
  initials: 'JB',
  userName: 'Josh Bishop',
  activeMembers: 3,
};

const render = async () => renderToStaticMarkup(await SettingsRoot({ children: <p data-c="" /> }));
const badge = (html: string) =>
  /data-settings-badge="catalog"[^>]*>([^<]*)</.exec(html)?.[1] ?? null;

describe('EZD-1609 Catalog nav badge', () => {
  afterEach(() => {
    getCtx.mockReset();
    load.mockReset();
    report.mockClear();
  });

  it('426 items: the badge reads 426', async () => {
    getCtx.mockResolvedValue(ctxWith(PERMISSION_KEYS));
    load.mockResolvedValue({ ...DATA, catalogItems: 426 } as never);
    expect(badge(await render())).toBe('426');
  });

  it('no items: no badge', async () => {
    getCtx.mockResolvedValue(ctxWith(PERMISSION_KEYS));
    load.mockResolvedValue({ ...DATA, catalogItems: 0 } as never);
    expect(badge(await render())).toBeNull();
  });
});
