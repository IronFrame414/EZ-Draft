// EZD-1609 (S15e Entry points "Settings nav 'Catalog' (badge = item count)"; board S15eCatalog nav "Catalog 426"): with
// settings_catalog the shell loader reads the company's live item count (catalog_settings_counts, kind 'total'); without
// it there is no count and no read.
import { describe, expect, it } from 'vitest';
import type { PermissionKey } from '../../lib/permissions/catalog';
import type { Session } from '../auth/session';
import type { PermissionContext } from '../permissions';
import { loadSettingsShellData } from './shell-data';

function fakeClient(total: number) {
  const rpcCalls: string[] = [];
  const from = (table: string) => {
    const data = table === 'tenant' ? { id: 't1', name: 'Worth Properties' } : { name: 'Josh Bishop' };
    const builder = {
      select: () => builder,
      eq: () => builder,
      maybeSingle: () => Promise.resolve({ data, error: null }),
    };
    return builder;
  };
  const rpc = (fn: string) => {
    rpcCalls.push(fn);
    return Promise.resolve({
      data: [
        { kind: 'category', key: 'cabinets', items: 118 },
        { kind: 'total', key: '', items: total },
      ],
      error: null,
    });
  };
  return { client: { from, rpc } as never, rpcCalls };
}

const session: Session = { authUserId: 'a1', appUserId: 'u1', email: 'josh@example.com' };
const ctxWith = (keys: PermissionKey[]): PermissionContext => ({
  appUserId: 'u1',
  membershipId: 'm1',
  scope: 'all',
  permissions: new Set<PermissionKey>(keys),
  listedProjectIds: new Set(),
});

describe('EZD-1609 Catalog nav badge', () => {
  it('with settings_catalog: the item count', async () => {
    const { client, rpcCalls } = fakeClient(426);
    const data = await loadSettingsShellData(client, session, ctxWith(['view_projects', 'settings_catalog']));
    expect(data?.catalogItems).toBe(426);
    expect(rpcCalls).toEqual(['catalog_settings_counts']);
  });

  it('without settings_catalog: no count, no read', async () => {
    const { client, rpcCalls } = fakeClient(426);
    const data = await loadSettingsShellData(client, session, ctxWith(['view_projects']));
    expect(data?.catalogItems).toBeUndefined();
    expect(rpcCalls).toEqual([]);
  });
});
