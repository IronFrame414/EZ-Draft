// EZD-723 (08 Submittal profile settings 2 "Download options: one PDF per set (default) or one page at a time";
// assumptions EZD-723 Settled "Default follows the profile's file split"): GET /api/projects/[id]/exports with no job
// answers the Output default { split }: 'sheet' for a profile that splits one PDF per sheet, 'set' for a combined or
// per-discipline profile or none; the project's own profile, else the company default. 403 without Export, 404 for a
// malformed or hidden project. Mock pattern of route.test.ts (EZD-715).
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
const project = vi.fn();
const profile = vi.fn();
const filters: [string, string, unknown][] = [];
vi.mock('../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({
    from: (table: string) => {
      if (table === 'project') return { select: () => ({ eq: () => ({ maybeSingle: project }) }) };
      const q = {
        eq: (c: string, v: unknown) => (filters.push(['eq', c, v]), q),
        is: (c: string, v: unknown) => (filters.push(['is', c, v]), q),
        order: () => ({ limit: profile }),
      };
      return { select: () => q };
    },
  }),
}));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));

import { requireApiPermission, requirePermission } from '../../../../../server/permissions';
import { GET } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const PROFILE = '66666666-6666-4666-8666-666666666666';
const U = '55555555-5555-4555-8555-555555555555';

const call = (id = P) =>
  GET(new Request(`http://localhost/api/projects/${id}/exports`), { params: Promise.resolve({ id }) });
const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: { appUserId: U }, ctx: {} } as never);

describe('EZD-723 export Output default', () => {
  afterEach(() => {
    vi.clearAllMocks();
    filters.length = 0;
  });

  it("answers 'sheet' for the project's per-sheet profile", async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: { submittal_profile_id: PROFILE }, error: null });
    profile.mockResolvedValueOnce({ data: [{ file_split: 'per_sheet' }], error: null });
    const res = await call();
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ split: 'sheet' });
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(requireApiPermission).toHaveBeenCalledWith('export');
    expect(filters).toEqual([['eq', 'id', PROFILE]]);
  });

  it("answers 'set' for a combined or per-discipline profile, or none", async () => {
    for (const rows of [[{ file_split: 'combined' }], [{ file_split: 'per_discipline' }], []]) {
      signedIn();
      project.mockResolvedValueOnce({ data: { submittal_profile_id: null }, error: null });
      profile.mockResolvedValueOnce({ data: rows, error: null });
      expect(await (await call()).json()).toEqual({ split: 'set' });
    }
    // No profile of its own: the company default, not archived.
    expect(filters.slice(0, 2)).toEqual([
      ['eq', 'is_default', true],
      ['is', 'archived_at', null],
    ]);
  });

  it('is 403 without Export and reads nothing', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }),
    );
    expect((await call()).status).toBe(403);
    expect(project).not.toHaveBeenCalled();
  });

  it('is 403 outside the caller scope, 404 for a malformed or hidden project', async () => {
    signedIn();
    vi.mocked(requirePermission).mockReturnValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }) as never,
    );
    expect((await call()).status).toBe(403);
    signedIn();
    expect((await call('nope')).status).toBe(404);
    expect(project).not.toHaveBeenCalled();
    signedIn();
    project.mockResolvedValueOnce({ data: null, error: null });
    expect((await call()).status).toBe(404);
    expect(profile).not.toHaveBeenCalled();
  });

  it('is 500 when the database read fails', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: null, error: new Error('down') });
    expect((await call()).status).toBe(500);
  });
});
