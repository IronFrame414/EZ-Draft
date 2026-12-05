// EZD-910 (S11 Decisions 5 "Keep/Accept need Upload references"; vault/build/assumptions/EZD-910.md Settled "What the
// buttons act on", "Permission and lock"): the Keep / Accept route. Upload references is checked first; a malformed id
// is 404 and a bad body 400, before any read; a version that is not this reference's is 404 and decides nothing; an
// already current version is 409. Mock pattern of the diff route test.
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
vi.mock('../../../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({ member: true }),
}));
vi.mock('../../../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../../../server/references/reference-decision', () => ({
  isVersionOf: vi.fn(),
  decideReferenceVersion: vi.fn(),
}));

import { requireApiPermission, requirePermission } from '../../../../../../../server/permissions';
import {
  decideReferenceVersion,
  isVersionOf,
} from '../../../../../../../server/references/reference-decision';
import { POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const R = '22222222-2222-4222-8222-222222222222';
const C = '44444444-4444-4444-8444-444444444444';

const post = (body: unknown, id = P, refId = R) =>
  POST(
    new Request(`http://localhost/api/projects/${id}/references/${refId}/decision`, {
      method: 'POST',
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id, refId }) },
  );
const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: {}, ctx: {} } as never);

describe('EZD-910 reference decision route', () => {
  afterEach(() => vi.clearAllMocks());

  for (const decision of ['kept', 'accepted'] as const) {
    it(`${decision}: decides the version under the member session with Upload references`, async () => {
      signedIn();
      vi.mocked(isVersionOf).mockResolvedValueOnce(true);
      vi.mocked(decideReferenceVersion).mockResolvedValueOnce({ ok: true });
      const res = await post({ versionId: C, decision });
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(await res.json()).toEqual({ ok: true });
      expect(requireApiPermission).toHaveBeenCalledWith('upload_references');
      expect(requirePermission).toHaveBeenCalledWith({}, 'upload_references', { projectId: P });
      expect(isVersionOf).toHaveBeenCalledWith(
        { member: true },
        { projectId: P, referenceId: R, versionId: C },
      );
      expect(decideReferenceVersion).toHaveBeenCalledWith(
        { member: true },
        { projectId: P, versionId: C, decision },
      );
    });
  }

  it('answers the permission refusal as it is, before reading anything', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }),
    );
    const res = await post({ versionId: C, decision: 'accepted' });
    expect(res.status).toBe(403);
    expect(isVersionOf).not.toHaveBeenCalled();
    expect(decideReferenceVersion).not.toHaveBeenCalled();
  });

  it('refuses outside the scope (403) before reading', async () => {
    signedIn();
    vi.mocked(requirePermission).mockReturnValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }) as never,
    );
    const res = await post({ versionId: C, decision: 'accepted' });
    expect(res.status).toBe(403);
    expect(isVersionOf).not.toHaveBeenCalled();
  });

  it('a malformed project or reference id is 404', async () => {
    signedIn();
    expect((await post({ versionId: C, decision: 'kept' }, 'nope')).status).toBe(404);
    signedIn();
    expect((await post({ versionId: C, decision: 'kept' }, P, 'nope')).status).toBe(404);
    expect(isVersionOf).not.toHaveBeenCalled();
  });

  for (const body of [
    'not json',
    {},
    { versionId: C },
    { versionId: 'x', decision: 'kept' },
    { versionId: C, decision: 'keep' },
    { versionId: C, decision: 'accepted', extra: 1 },
  ]) {
    it(`a bad body is 400: ${JSON.stringify(body)}`, async () => {
      signedIn();
      const res = await post(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({
        error: { code: 'invalid_input', message_key: 'error.invalid_input' },
      });
      expect(isVersionOf).not.toHaveBeenCalled();
      expect(decideReferenceVersion).not.toHaveBeenCalled();
    });
  }

  it('a version not of this reference is 404 and decides nothing', async () => {
    signedIn();
    vi.mocked(isVersionOf).mockResolvedValueOnce(false);
    const res = await post({ versionId: C, decision: 'accepted' });
    expect(res.status).toBe(404);
    expect(decideReferenceVersion).not.toHaveBeenCalled();
  });

  it('the function refusals: already current 409, not found 404, no permission 403', async () => {
    const cases = [
      ['already_current', 409],
      ['reference_not_found', 404],
      ['permission_denied', 403],
      ['invalid_input', 400],
    ] as const;
    for (const [code, status] of cases) {
      signedIn();
      vi.mocked(isVersionOf).mockResolvedValueOnce(true);
      vi.mocked(decideReferenceVersion).mockResolvedValueOnce({ ok: false, code });
      const res = await post({ versionId: C, decision: 'accepted' });
      expect(res.status).toBe(status);
      expect(res.headers.get('cache-control')).toBe('no-store');
    }
  });

  it('a failed read is 500 db_unavailable', async () => {
    signedIn();
    vi.mocked(isVersionOf).mockRejectedValueOnce(new Error('down'));
    const res = await post({ versionId: C, decision: 'accepted' });
    expect(res.status).toBe(500);
    expect((await res.json()).error.code).toBe('db_unavailable');
  });
});
