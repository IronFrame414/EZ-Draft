// EZD-104 U6 (vault/plans/EZD-104.md section 4; AC-EZD-104-7), as changed by EZD-2156 (AC-EZD-2156-1, -3).
// Expected values: getPermissionContext reads the shared request context with one request_context call and no
// touch_last_active call during the request (the touch runs after the response, at most once per interval:
// app/src/server/request-context/last-active.test.ts); a touch that cannot be scheduled never changes the
// context; no session means null and no rpc. The fake client follows app/src/server/permissions/context.test.ts.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  claims: null as null | { sub: string; email: string; exp: number },
  afterThrows: false,
}));
const rpc = vi.hoisted(() => vi.fn());
const createClient = vi.hoisted(() => vi.fn());
const afterCallbacks = vi.hoisted(() => [] as (() => unknown)[]);

vi.mock('../auth/supabase-server', () => ({
  createSessionClient: createClient,
  createTokenClient: () => ({ rpc }),
}));
vi.mock('next/server', () => ({
  after: (callback: () => unknown) => {
    if (state.afterThrows) throw new Error('after() outside a request');
    afterCallbacks.push(callback);
  },
}));
vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => ({})) }));

const M = '11111111-1111-4111-8111-111111111111';
const ROW = {
  app_user_id: 'u1',
  tenant_id: 't1',
  membership_id: M,
  project_scope: 'all',
  permission_keys: ['view_projects', 'settings_users'],
  listed_project_ids: [],
};

describe('EZD-104 getPermissionContext and last active', () => {
  beforeEach(() => {
    vi.resetModules();
    rpc.mockReset();
    createClient.mockReset();
    afterCallbacks.length = 0;
    createClient.mockImplementation(() => ({
      auth: {
        getClaims: async () => ({
          data: state.claims ? { claims: state.claims } : null,
          error: null,
        }),
        getSession: async () => ({ data: { session: { access_token: 'token-1' } } }),
      },
      rpc,
    }));
    rpc.mockImplementation(async () => ({ data: [ROW], error: null }));
  });

  const expected = {
    appUserId: 'u1',
    membershipId: M,
    scope: 'all',
    permissions: new Set(['view_projects', 'settings_users']),
    listedProjectIds: new Set(),
  };

  it('U6 with a session: one rpc call, no touch during the request, and the context is unchanged when the touch cannot be scheduled', async () => {
    for (const afterThrows of [false, true]) {
      vi.resetModules();
      rpc.mockClear();
      createClient.mockClear();
      afterCallbacks.length = 0;
      state.claims = { sub: 'a1', email: 'u1@example.test', exp: 4102444800 };
      state.afterThrows = afterThrows;
      const { getPermissionContext } = await import('./context');
      const ctx = await getPermissionContext();
      expect(ctx, String(afterThrows)).toEqual(expected);
      expect(rpc, String(afterThrows)).toHaveBeenCalledTimes(1);
      expect(
        rpc.mock.calls.map((c) => c[0]),
        String(afterThrows),
      ).toEqual(['request_context']);
      expect(createClient, String(afterThrows)).toHaveBeenCalledTimes(1);
      expect(afterCallbacks, String(afterThrows)).toHaveLength(afterThrows ? 0 : 1);
    }
  });

  it('U6 without a session: null and no rpc', async () => {
    state.claims = null;
    state.afterThrows = false;
    const { getPermissionContext } = await import('./context');
    expect(await getPermissionContext()).toBeNull();
    expect(rpc).not.toHaveBeenCalled();
    expect(afterCallbacks).toHaveLength(0);
  });
});
