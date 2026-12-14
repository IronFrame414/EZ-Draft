// EZD-2156 D1-D6 (AC-EZD-2156-4: D1-D5; AC-EZD-2156-3: D6). Local stack; fresh companies, projects and members from the EZD-006
// fixtures, removed in afterAll; switches set with setPermissions; tokens from signIn (no email sent).
// Expected values come from the ticket and its acceptance criteria: public.request_context() returns only the
// caller's own app user, company and permissions (the values the fixtures wrote for that caller), nothing to a
// signed-out caller, no row for an ended session (Q-0052 (c)), 42501 without the API gate header (Q-0087 (ii)),
// authenticated only, security invoker. D6: last_active_at is written by the callback handed to after(), not
// during the request, and not again inside the 15-minute interval (Q-0695).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setPermissions } from '../../../test-harness/permissions/grant';
import { withRollback } from '../../../test-harness/rls/db';
import {
  adminDb,
  anonDb,
  claimsOf,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  createUnlinkedAuthUser,
  harnessSql,
  signIn,
  type Member,
} from '../../../test-harness/rls/fixtures';
import { createSessionClient, type SessionCookieJar } from '../auth/supabase-server';

const state = vi.hoisted(() => ({
  store: new Map<string, string>(),
  afterCallbacks: [] as (() => unknown)[],
}));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => [...state.store].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, options: unknown) => {
      const maxAge = (options as { maxAge?: number } | undefined)?.maxAge;
      if (value === '' || maxAge === 0) state.store.delete(name);
      else state.store.set(name, value);
    },
  }),
  headers: async () => new Headers(),
}));
// after(): the callbacks are kept and run by the test, as Next.js runs them once the response is sent.
vi.mock('next/server', () => ({
  after: (callback: () => unknown) => {
    state.afterCallbacks.push(callback);
  },
}));

function jarOver(store: Map<string, string>): SessionCookieJar {
  return {
    getAll: () => [...store].map(([name, value]) => ({ name, value })),
    set: (name, value, options) => {
      if (value === '' || options?.maxAge === 0) store.delete(name);
      else store.set(name, value);
    },
    isHttps: () => false,
  };
}

async function cookiesFor(email: string): Promise<Map<string, string>> {
  const { data: link, error: linkError } = await adminDb().auth.admin.generateLink({
    type: 'magiclink',
    email,
  });
  if (linkError || !link.properties) throw new Error(`generateLink failed: ${linkError?.message}`);
  const store = new Map<string, string>();
  const { error } = await createSessionClient(jarOver(store)).auth.verifyOtp({
    token_hash: link.properties.hashed_token,
    type: 'magiclink',
  });
  if (error) throw new Error(`verifyOtp failed: ${error.message}`);
  await new Promise<void>((resolve) => setTimeout(resolve, 0));
  return store;
}

// request_context() as role authenticated with the given claims, rolled back.
async function withClaims(claims: Record<string, unknown>) {
  return withRollback(harnessSql(), async (tx) => {
    await tx.unsafe('set local role authenticated');
    await tx`select set_config('request.jwt.claims', ${JSON.stringify(claims)}, true)`;
    return tx`select * from public.request_context()`;
  });
}

async function lastActiveOf(membershipId: string): Promise<string | null> {
  const rows = await harnessSql()`
    select last_active_at from public.membership where id = ${membershipId}::uuid`;
  return rows[0].last_active_at as string | null;
}

describe('EZD-2156 request_context() (AC-EZD-2156-4)', () => {
  let tenantA = '';
  let tenantB = '';
  let projectA = '';
  let otherA = '';
  let a: Member;
  let b: Member;

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    [projectA, otherA] = await createProjects(tenantA, 2);
    a = await createMember({ tenantId: tenantA, scope: 'listed', listed: [projectA] });
    b = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantA, a.membershipId, ['view_projects', 'edit_model']);
    await setPermissions(tenantB, b.membershipId, ['view_projects', 'settings_users']);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    state.afterCallbacks = [];
    vi.resetModules();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  }, 60000);

  it('D1 each member gets their own user, company, membership and permissions, and none of the other company', async () => {
    const sa = await signIn(a.email);
    const sb = await signIn(b.email);
    const ra = await sa.serverDb.rpc('request_context');
    const rb = await sb.serverDb.rpc('request_context');
    expect(ra.error).toBeNull();
    expect(rb.error).toBeNull();
    expect(ra.data).toEqual([
      {
        app_user_id: a.appUserId,
        tenant_id: tenantA,
        membership_id: a.membershipId,
        project_scope: 'listed',
        permission_keys: ['edit_model', 'view_projects'],
        listed_project_ids: [projectA],
      },
    ]);
    expect(rb.data).toEqual([
      {
        app_user_id: b.appUserId,
        tenant_id: tenantB,
        membership_id: b.membershipId,
        project_scope: 'all',
        permission_keys: ['settings_users', 'view_projects'],
        listed_project_ids: [],
      },
    ]);
    const textA = JSON.stringify(ra.data);
    for (const foreign of [tenantB, b.membershipId, b.appUserId, 'settings_users', otherA]) {
      expect(textA).not.toContain(foreign);
    }
  }, 60000);

  it("D2 a claim naming another company's membership gives no membership and no permissions", async () => {
    const sa = await signIn(a.email);
    const own = claimsOf(sa.accessToken);

    // Own company, the other company's membership: RLS hides the row.
    const cross = await withClaims({ ...own, membership_id: b.membershipId });
    expect(cross).toHaveLength(1);
    expect(cross[0].app_user_id).toBe(a.appUserId);
    expect(cross[0].tenant_id).toBe(tenantA);
    expect(cross[0].membership_id).toBeNull();
    expect(cross[0].permission_keys).toEqual([]);
    expect(cross[0].listed_project_ids).toEqual([]);

    // Both claims the other company's (a signed token never holds this): the membership is not the caller's own,
    // so the function itself returns none of it.
    const both = await withClaims({ ...own, membership_id: b.membershipId, tenant_id: tenantB });
    expect(both).toHaveLength(1);
    expect(both[0].app_user_id).toBe(a.appUserId);
    expect(both[0].membership_id).toBeNull();
    expect(both[0].project_scope).toBeNull();
    expect(both[0].permission_keys).toEqual([]);
    expect(both[0].listed_project_ids).toEqual([]);
  }, 60000);

  it('D3 a signed-out caller gets nothing, with or without the gate header; a signed-in call without the header is 42501', async () => {
    for (const gate of [true, false]) {
      const res = await anonDb({ gate }).rpc('request_context');
      expect(res.data, String(gate)).toBeNull();
      expect(res.error?.code, String(gate)).toBe('42501');
    }
    const sa = await signIn(a.email);
    const noGate = await sa.browserDb.rpc('request_context');
    expect(noGate.data).toBeNull();
    expect(noGate.error?.code).toBe('42501');
  }, 60000);

  it('D4 an ended session and an unlinked user get no row', async () => {
    const m = await createMember({ tenantId: tenantA, scope: 'all' });
    const s = await signIn(m.email);
    const live = await s.serverDb.rpc('request_context');
    expect(live.data).toHaveLength(1);
    await harnessSql()`delete from auth.sessions where user_id = ${m.authUserId}::uuid`;
    const ended = await s.serverDb.rpc('request_context');
    expect(ended.error).toBeNull();
    expect(ended.data).toEqual([]);

    const stranger = await createUnlinkedAuthUser();
    const ss = await signIn(stranger.email);
    const unlinked = await ss.serverDb.rpc('request_context');
    expect(unlinked.error).toBeNull();
    expect(unlinked.data).toEqual([]);
  }, 60000);

  it('D5 grants: authenticated only, security invoker', async () => {
    const sql = harnessSql();
    const [g] = await sql`
      select
        has_function_privilege('authenticated', 'public.request_context()', 'execute') as authenticated,
        has_function_privilege('anon', 'public.request_context()', 'execute') as anon,
        has_function_privilege('service_role', 'public.request_context()', 'execute') as service_role`;
    expect(g.authenticated).toBe(true);
    expect(g.anon).toBe(false);
    expect(g.service_role).toBe(false);
    const procs = await sql`
      select p.prosecdef
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = 'public' and p.proname = 'request_context'`;
    expect(procs).toHaveLength(1);
    expect(procs[0].prosecdef).toBe(false);
  });

  it('D6 last active: written by the after() callback, not during the request, and once per interval', async () => {
    const m = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, m.membershipId, ['view_projects']);
    state.store = await cookiesFor(m.email);
    expect(await lastActiveOf(m.membershipId)).toBeNull();

    const { getPermissionContext } = await import('../permissions');
    const first = await getPermissionContext();
    expect(first?.membershipId).toBe(m.membershipId);
    // The request is answered; nothing is written yet.
    expect(state.afterCallbacks).toHaveLength(1);
    expect(await lastActiveOf(m.membershipId)).toBeNull();

    await state.afterCallbacks[0]();
    expect(await lastActiveOf(m.membershipId)).not.toBeNull();

    // A second request inside the interval schedules nothing.
    const second = await getPermissionContext();
    expect(second?.membershipId).toBe(m.membershipId);
    expect(state.afterCallbacks).toHaveLength(1);
  }, 120000);
});
