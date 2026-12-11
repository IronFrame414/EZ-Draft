// EZD-1110 (S08 States "Render failed: row shows error and Retry; not counted against the allowance"; S08 Permissions
// "Generate with <tier>: Run <tier> renders"; vault/build/assumptions/EZD-1101.md Settled "Status flow"): Retry needs a
// Run <tier> renders switch, a render of this project, and puts it back to pending through public.retry_render (which
// checks the render's own tier switch); its refusals map to 403, 404 and 409.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../../server/permissions', async (actual) => ({
  ...(await actual<typeof import('../../../../../../../server/permissions')>()),
  requireApiPermission: vi.fn(),
}));
const OTHER = '99999999-9999-4999-8999-999999999999';
vi.mock('../../../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({
    from: () => ({
      select: () => ({
        eq: () => ({
          eq: (_c: string, id: string) => ({
            maybeSingle: async () => ({ data: id === OTHER ? null : { id }, error: null }),
          }),
        }),
      }),
    }),
  }),
}));
vi.mock('../../../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../../../server/renders/renders', async (actual) => ({
  ...(await actual<typeof import('../../../../../../../server/renders/renders')>()),
  retryRender: vi.fn(),
}));

import type { PermissionKey } from '../../../../../../../lib/permissions/catalog';
import { requireApiPermission } from '../../../../../../../server/permissions';
import { retryRender } from '../../../../../../../server/renders/renders';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const Q = '55555555-5555-4555-8555-555555555555';
const R = '77777777-7777-4777-8777-777777777777';
const J = '22222222-2222-4222-8222-222222222222';
const guard = vi.mocked(requireApiPermission);

function permitted(keys: PermissionKey[], listed?: string[]) {
  return {
    session: { appUserId: 'u' },
    ctx: {
      permissions: new Set(keys),
      scope: listed ? 'listed' : 'all',
      listedProjectIds: new Set(listed ?? []),
    },
  } as never;
}

const post = (renderId = R, id = P) =>
  POST(
    new Request(`http://localhost/api/projects/${id}/renders/${renderId}/retry`, {
      method: 'POST',
    }),
    {
      params: Promise.resolve({ id, renderId }),
    },
  );

describe('EZD-1110 render retry route', () => {
  afterEach(() => vi.clearAllMocks());

  it('S08 States: Retry puts the failed render back to pending with a new job', async () => {
    vi.mocked(retryRender).mockResolvedValue({ ok: true, renderId: R, jobId: J });
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_standard_renders']));
    const res = await post();
    expect(guard).toHaveBeenCalledWith([
      'run_fast_renders',
      'run_standard_renders',
      'run_photoreal_renders',
    ]);
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ renderId: R, jobId: J });
    expect(vi.mocked(retryRender).mock.calls[0]?.[1]).toBe(R);
  });

  it('refusals: the tier switch 403, not failed 409, another project or a malformed id 404', async () => {
    vi.mocked(retryRender).mockResolvedValueOnce({ ok: false, code: 'permission_denied' });
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_fast_renders']));
    expect((await post()).status).toBe(403);

    vi.mocked(retryRender).mockResolvedValueOnce({ ok: false, code: 'render_not_failed' });
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_fast_renders']));
    expect((await post()).status).toBe(409);

    vi.mocked(retryRender).mockClear();
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_fast_renders']));
    expect((await post(OTHER)).status).toBe(404);
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_fast_renders']));
    expect((await post('nope')).status).toBe(404);
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_fast_renders'], [Q]));
    expect((await post(R, P)).status).toBe(404);
    expect(retryRender).not.toHaveBeenCalled();
  });

  it('AC-EZD-1714-2 Retry of a render that would now be an extra is refused 409 render_extra_confirm', async () => {
    vi.mocked(retryRender).mockResolvedValueOnce({ ok: false, code: 'render_extra_confirm' });
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_fast_renders']));
    const res = await post();
    expect(res.status).toBe(409);
    expect(await res.json()).toEqual({
      error: { code: 'render_extra_confirm', message_key: 'office.render_setup.extra.refused' },
    });
  });

  it('AC-EZD-1714-4 Retry by a company in its trial is refused 403 render_trial with the trial notice', async () => {
    vi.mocked(retryRender).mockResolvedValueOnce({ ok: false, code: 'render_trial' });
    guard.mockResolvedValueOnce(permitted(['view_projects', 'run_fast_renders']));
    const res = await post();
    expect(res.status).toBe(403);
    expect(await res.json()).toEqual({
      error: { code: 'render_trial', message_key: 'office.render_setup.trial' },
    });
  });
});
