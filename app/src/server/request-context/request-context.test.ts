// EZD-2156 U1-U4 (AC-EZD-2156-1; AC-EZD-2156-2: U3, with the existing permission tests). Expected values: the ticket (one request-context call returns app user id,
// tenant id, membership and permissions; requireApiPermission uses the same call) and the rules the replaced
// reads held: no claims or no row is no session; 42501 is no session only once the token's exp has passed
// (EZD-395), any other error rejects (Q-0168 (b)); keys are filtered by isPermissionKey and a scope other than
// `all` narrows to `listed` (EZD-102); 401 not_signed_in, 403 permission_denied, 404 project_not_found with
// Cache-Control: no-store (EZD-349, EZD-102). The client is a fake `{ auth, rpc, from }`; no database.
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Answer = { data: unknown; error: { code: string; message: string } | null };

const state = vi.hoisted(() => ({
  claims: null as null | { sub: string; email: string; exp: number },
  answer: { data: [], error: null } as Answer,
  noSettings: false,
}));
const rpc = vi.hoisted(() => vi.fn());
const from = vi.hoisted(() => vi.fn());
const createClient = vi.hoisted(() => vi.fn());
const note = vi.hoisted(() =>
  vi.fn<(client: unknown, membershipId: string) => Promise<void>>(async () => undefined),
);

vi.mock('../auth/supabase-server', () => ({
  API_GATE_HEADER: 'x-ezd-api-gate',
  createSessionClient: createClient,
}));
vi.mock('./last-active', () => ({ noteLastActive: note }));

const AUTH = '00000000-0000-4000-8000-0000000000a1';
const USER = '00000000-0000-4000-8000-0000000000b1';
const TENANT = '00000000-0000-4000-8000-0000000000c1';
const MEMBERSHIP = '00000000-0000-4000-8000-0000000000d1';
const PROJECT = '00000000-0000-4000-8000-0000000000e1';
const OTHER_PROJECT = '00000000-0000-4000-8000-0000000000e2';
const FUTURE = 4102444800; // 2100-01-01T00:00:00Z in seconds
const PAST = 946684800; // 2000-01-01T00:00:00Z in seconds

const row = (over: Record<string, unknown> = {}) => ({
  app_user_id: USER,
  tenant_id: TENANT,
  membership_id: MEMBERSHIP,
  project_scope: 'listed',
  permission_keys: ['edit_model', 'view_projects', 'bogus'],
  listed_project_ids: [PROJECT],
  ...over,
});

const signedIn = (data: unknown[] = [row()]) => {
  state.claims = { sub: AUTH, email: 'a@example.test', exp: FUTURE };
  state.answer = { data, error: null };
};

beforeEach(() => {
  state.claims = null;
  state.answer = { data: [], error: null };
  state.noSettings = false;
  rpc.mockReset();
  from.mockReset();
  note.mockClear();
  createClient.mockReset();
  rpc.mockImplementation(async () => state.answer);
  createClient.mockImplementation(() => {
    if (state.noSettings) throw new Error('missing settings');
    return {
      auth: {
        getClaims: async () => ({
          data: state.claims ? { claims: state.claims } : null,
          error: null,
        }),
      },
      rpc,
      from,
    };
  });
});

describe('EZD-2156 readRequestContext', () => {
  it('U1 one request_context call gives the session, the company and the permission context', async () => {
    const { readRequestContext } = await import('./request-context');
    signedIn();
    const ctx = await readRequestContext();
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0]).toEqual(['request_context']);
    expect(from).not.toHaveBeenCalled();
    expect(ctx).toEqual({
      session: { authUserId: AUTH, appUserId: USER, email: 'a@example.test' },
      tenantId: TENANT,
      permissions: {
        appUserId: USER,
        membershipId: MEMBERSHIP,
        scope: 'listed',
        permissions: new Set(['edit_model', 'view_projects']),
        listedProjectIds: new Set([PROJECT]),
      },
    });
    expect(note).toHaveBeenCalledTimes(1);
    expect(note.mock.calls[0]?.[1]).toBe(MEMBERSHIP);
  });

  it('U2 no session, no membership and failures', async () => {
    const { readRequestContext } = await import('./request-context');

    // Missing settings, or no verified claims: no session and no database call.
    state.noSettings = true;
    expect(await readRequestContext()).toBeNull();
    state.noSettings = false;
    expect(await readRequestContext()).toBeNull();
    expect(rpc).not.toHaveBeenCalled();

    // No row (an unlinked user or an ended session): no session.
    signedIn([]);
    expect(await readRequestContext()).toBeNull();

    // Signed in without an active membership: a session, no company, no permissions, no touch.
    signedIn([
      row({
        tenant_id: null,
        membership_id: null,
        project_scope: null,
        permission_keys: [],
        listed_project_ids: [],
      }),
    ]);
    expect(await readRequestContext()).toEqual({
      session: { authUserId: AUTH, appUserId: USER, email: 'a@example.test' },
      tenantId: null,
      permissions: null,
    });
    expect(note).not.toHaveBeenCalled();

    // A scope other than `all` narrows to `listed`; `all` stays.
    signedIn([row({ project_scope: 'all' })]);
    expect((await readRequestContext())?.permissions?.scope).toBe('all');
    signedIn([row({ project_scope: 'other' })]);
    expect((await readRequestContext())?.permissions?.scope).toBe('listed');

    // 42501 with a live token rejects; once the token's exp has passed it is no session (EZD-395).
    state.claims = { sub: AUTH, email: 'a@example.test', exp: FUTURE };
    state.answer = { data: null, error: { code: '42501', message: 'denied' } };
    await expect(readRequestContext()).rejects.toMatchObject({ code: '42501' });
    state.claims = { sub: AUTH, email: 'a@example.test', exp: PAST };
    expect(await readRequestContext()).toBeNull();

    // Any other database error rejects (Q-0168 (b)).
    state.claims = { sub: AUTH, email: 'a@example.test', exp: PAST };
    state.answer = { data: null, error: { code: 'XX000', message: 'internal' } };
    await expect(readRequestContext()).rejects.toMatchObject({ code: 'XX000' });
  });
});

describe('EZD-2156 requireApiPermission and the outbox actor use the one call', () => {
  it('U3 AC-EZD-2156-2 an allowed, a denied and a signed-out API check: one context call, or none when signed out', async () => {
    const { requireApiPermission } = await import('../permissions');

    signedIn();
    const allowed = await requireApiPermission('edit_model', { projectId: PROJECT });
    expect(allowed).not.toBeInstanceOf(Response);
    if (allowed instanceof Response) throw new Error('expected an allowed check');
    expect(allowed.session).toEqual({ authUserId: AUTH, appUserId: USER, email: 'a@example.test' });
    expect(allowed.ctx.membershipId).toBe(MEMBERSHIP);
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc.mock.calls[0]).toEqual(['request_context']);
    expect(from).not.toHaveBeenCalled();

    rpc.mockClear();
    const denied = await requireApiPermission('settings_users');
    expect(denied).toBeInstanceOf(Response);
    if (!(denied instanceof Response)) throw new Error('expected a denied check');
    expect(denied.status).toBe(403);
    expect(denied.headers.get('Cache-Control')).toBe('no-store');
    expect(await denied.json()).toEqual({
      error: { code: 'permission_denied', message_key: 'error.not_authorized' },
    });
    expect(rpc).toHaveBeenCalledTimes(1);

    // A scoped member outside the listed projects: 404, saying nothing about the project (Q-0202).
    rpc.mockClear();
    const hidden = await requireApiPermission('edit_model', { projectId: OTHER_PROJECT });
    if (!(hidden instanceof Response)) throw new Error('expected a hidden project');
    expect(hidden.status).toBe(404);
    expect(await hidden.json()).toEqual({
      error: { code: 'project_not_found', message_key: 'error.project_not_found' },
    });
    expect(rpc).toHaveBeenCalledTimes(1);

    // Signed in without a membership: 403.
    rpc.mockClear();
    signedIn([
      row({ membership_id: null, tenant_id: null, permission_keys: [], listed_project_ids: [] }),
    ]);
    const none = await requireApiPermission('view_projects');
    if (!(none instanceof Response)) throw new Error('expected no membership to be denied');
    expect(none.status).toBe(403);
    expect(rpc).toHaveBeenCalledTimes(1);

    // Signed out: 401 and no database call.
    rpc.mockClear();
    state.claims = null;
    const out = await requireApiPermission('view_projects');
    if (!(out instanceof Response)) throw new Error('expected a signed-out check');
    expect(out.status).toBe(401);
    expect(out.headers.get('Cache-Control')).toBe('no-store');
    expect(await out.json()).toEqual({
      error: { code: 'not_signed_in', message_key: 'error.not_signed_in' },
    });
    expect(rpc).not.toHaveBeenCalled();
  });

  it('U4 the outbox actor is read with one call and is null without a company or a membership', async () => {
    const { loadOutboxActor } = await import('../outbox/actor');
    signedIn();
    expect(await loadOutboxActor()).toEqual({
      appUserId: USER,
      tenantId: TENANT,
      membershipId: MEMBERSHIP,
    });
    expect(rpc).toHaveBeenCalledTimes(1);
    expect(from).not.toHaveBeenCalled();

    signedIn([row({ tenant_id: null })]);
    expect(await loadOutboxActor()).toBeNull();
    signedIn([row({ membership_id: null })]);
    expect(await loadOutboxActor()).toBeNull();
    state.claims = null;
    expect(await loadOutboxActor()).toBeNull();
  });
});
