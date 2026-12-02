// EZD-1713 (AC-EZD-1713-1; vault/build/assumptions/EZD-1713.md Settled "Onboarding steps": Company, then Invite
// your team, which can be skipped, then Projects). The route with stubbed session, permissions and database
// answer. Expected: 401 no session; 403 without the Company settings switch; 400 for a body that names no step;
// 200 with the step now current; the database's own refusal (42501) is 403; any other failure is 500, reported.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PermissionKey } from '../../../lib/permissions/catalog';

const h = vi.hoisted(() => ({
  session: true,
  keys: [] as string[],
  answer: { data: { step: 'team' } as unknown, error: null as null | { code: string } },
  calls: [] as { fn: string; args: unknown }[],
}));

vi.mock('../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({
    rpc: async (fn: string, args: unknown) => {
      h.calls.push({ fn, args });
      return h.answer;
    },
  }),
}));
vi.mock('../../../server/permissions', () => ({
  requireApiPermission: async (p: PermissionKey) => {
    if (!h.session) return Response.json({ error: { code: 'not_signed_in' } }, { status: 401 });
    return h.keys.includes(p)
      ? { session: {}, ctx: { permissions: new Set(h.keys) } }
      : Response.json({ error: { code: 'permission_denied' } }, { status: 403 });
  },
}));
vi.mock('../../../server/auth/ended-session', () => ({ endedSessionResponse: async () => null }));
vi.mock('../../../server/errors/route-failure', () => ({ reportRouteFailure: vi.fn() }));

import { reportRouteFailure } from '../../../server/errors/route-failure';
import { POST } from './route';

const post = (body: unknown) =>
  POST(
    new Request('http://localhost:3000/api/onboarding', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
  );

describe('EZD-1713 POST /api/onboarding', () => {
  beforeEach(() => {
    h.session = true;
    h.keys = ['settings_company'];
    h.answer = { data: { step: 'team' }, error: null };
    h.calls = [];
  });
  afterEach(() => vi.clearAllMocks());

  it('401 with no session and 403 without the Company settings switch; nothing is written', async () => {
    h.session = false;
    expect((await post({ step: 'company' })).status).toBe(401);
    h.session = true;
    h.keys = ['view_projects', 'settings_users'];
    expect((await post({ step: 'company' })).status).toBe(403);
    expect(h.calls).toEqual([]);
  });

  it('400 for a body that is not JSON or names no step; nothing is written', async () => {
    for (const body of ['{', {}, { step: 'billing' }, { step: 1 }, null]) {
      const res = await post(body);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: 'invalid_input', message_key: 'error.invalid_input' },
      });
    }
    expect(h.calls).toEqual([]);
  });

  it('finishing Company answers the next step, Invite your team', async () => {
    const res = await post({ step: 'company' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ step: 'team' });
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(h.calls).toEqual([{ fn: 'onboarding_advance', args: { p_step: 'company' } }]);
  });

  it('finishing or skipping Invite your team answers no step left', async () => {
    h.answer = { data: { step: null }, error: null };
    const res = await post({ step: 'team' });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ step: null });
    expect(h.calls).toEqual([{ fn: 'onboarding_advance', args: { p_step: 'team' } }]);
  });

  it('the database refusing the member is 403; any other failure is 500 and reported', async () => {
    h.answer = { data: null, error: { code: '42501' } };
    const refused = await post({ step: 'company' });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({
      error: { code: 'permission_denied', message_key: 'error.not_authorized' },
    });
    expect(reportRouteFailure).not.toHaveBeenCalled();

    h.answer = { data: null, error: { code: 'XX000' } };
    const failed = await post({ step: 'company' });
    expect(failed.status).toBe(500);
    expect(await failed.json()).toEqual({
      error: { code: 'db_unavailable', message_key: 'error.db_unavailable' },
    });
    expect(reportRouteFailure).toHaveBeenCalledTimes(1);
  });
});
