// EZD-737 (AC-EZD-737-1 "Choosing an approved render puts it in the Scope PDF"; Q-0190; vault/build/assumptions/
// EZD-737.md Settled "Which renders can be picked", "Design option pick"): POST { scope } takes a design option and a
// Before and After render; each must be one the member's session reads (an approved or client-ready render of the
// project with a preview, made with the picked option or, with none picked, with no option; a live design option of
// the project), else 404 and nothing is queued. GET ?scope=renders lists the options and renders for the dialog, with
// their captions and no cost. Mock pattern of route.scope.test.ts (EZD-735).
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../../../server/permissions', () => ({
  requireApiPermission: vi.fn(),
  requirePermission: vi.fn(() => null),
}));
const project = vi.fn();
vi.mock('../../../../../server/auth/supabase-server', () => ({
  createSessionClient: () => ({
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: project }) }) }),
  }),
}));
vi.mock('../../../../../server/errors/route-failure', () => ({
  reportRouteFailure: vi.fn(async () => {}),
}));
vi.mock('../../../../../server/events', () => ({ emit: vi.fn(async () => {}) }));
vi.mock('../../../../../server/jobs/enqueue', () => ({
  enqueueJob: vi.fn(async () => ({ id: 'job-1' })),
}));
vi.mock('../../../../../server/jobs/pdf-export/scope-versions', () => ({
  readScopeVersions: vi.fn(),
}));
vi.mock('../../../../../server/jobs/pdf-export/scope-renders', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../../../server/jobs/pdf-export/scope-renders')>()),
  readScopeRenders: vi.fn(),
  readScopeOptions: vi.fn(),
}));

import { enqueueJob } from '../../../../../server/jobs/enqueue';
import { readScopeOptions, readScopeRenders } from '../../../../../server/jobs/pdf-export/scope-renders';
import { requireApiPermission } from '../../../../../server/permissions';
import { GET, POST } from './route';

const P = '11111111-1111-4111-8111-111111111111';
const U = '55555555-5555-4555-8555-555555555555';
const OPT = '66666666-6666-4666-8666-666666666666';
const R1 = '77777777-7777-4777-8777-777777777771';
const R2 = '77777777-7777-4777-8777-777777777772';
const R3 = '77777777-7777-4777-8777-777777777773';

// As readScopeRenders answers: approved or client-ready renders with a preview, newest first.
const RENDERS = [
  { id: R3, code: 'K03', name: 'Island view', renderNo: 3, designOptionId: OPT, previewPath: `t/${P}/${R3}/1600.jpg` },
  { id: R2, code: null, name: 'Pantry view', renderNo: 2, designOptionId: null, previewPath: `t/${P}/${R2}/1600.jpg` },
  { id: R1, code: 'K01', name: 'Kitchen view', renderNo: 1, designOptionId: null, previewPath: `t/${P}/${R1}/1600.jpg` },
];
const OPTIONS = [{ id: OPT, label: 'A', name: 'Island', groupName: 'Kitchen layout' }];

const post = (scope: Record<string, unknown>) =>
  POST(
    new Request(`http://localhost/api/projects/${P}/exports`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ acknowledged: true, scope }),
    }),
    { params: Promise.resolve({ id: P }) },
  );
const get = (id = P) =>
  GET(new Request(`http://localhost/api/projects/${id}/exports?scope=renders`), {
    params: Promise.resolve({ id }),
  });

const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: { appUserId: U }, ctx: {} } as never);
const denied = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce(
    Response.json({ error: { code: 'permission_denied' } }, { status: 403 }) as never,
  );
const found = () => project.mockResolvedValueOnce({ data: { id: P, tenant_id: 't' }, error: null });
// readScopeRenders, asked for some ids, answers those of RENDERS.
const rendersByIds = () =>
  vi.mocked(readScopeRenders).mockImplementationOnce(async (_db, _p, opts) =>
    RENDERS.filter((r) => opts?.ids?.includes(r.id) ?? true),
  );

describe('EZD-737 Scope PDF with renders: export route', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('AC-EZD-737-1 queues the Scope PDF with an approved render as the After image', async () => {
    signedIn();
    found();
    rendersByIds();
    const res = await post({ versionId: null, after: R1 });
    expect(res.status).toBe(202);
    expect(readScopeRenders).toHaveBeenCalledWith(expect.anything(), P, { ids: [R1] });
    expect(enqueueJob).toHaveBeenCalledWith(expect.anything(), {
      kind: 'export',
      projectId: P,
      payload: { scope: { versionId: null, after: R1 } },
    });
  });

  it('queues a design option with its own renders as Before and After', async () => {
    signedIn();
    found();
    vi.mocked(readScopeOptions).mockResolvedValueOnce(OPTIONS);
    rendersByIds();
    const scope = { versionId: null, designOptionId: OPT, before: R3, after: null };
    expect((await post(scope)).status).toBe(202);
    expect(enqueueJob).toHaveBeenCalledWith(expect.anything(), { kind: 'export', projectId: P, payload: { scope } });
  });

  it('is 404 for a render the session cannot read as approved, or of another option, and queues nothing', async () => {
    signedIn();
    found();
    vi.mocked(readScopeRenders).mockResolvedValueOnce([]);
    const res = await post({ versionId: null, before: R1 });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('render_not_found');

    // An option's render on the base model, and a base render with the option picked.
    signedIn();
    found();
    rendersByIds();
    expect((await post({ versionId: null, after: R3 })).status).toBe(404);
    signedIn();
    found();
    vi.mocked(readScopeOptions).mockResolvedValueOnce(OPTIONS);
    rendersByIds();
    expect((await post({ versionId: null, designOptionId: OPT, after: R1 })).status).toBe(404);
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('is 404 for a design option the session cannot read, and 400 for a malformed pick', async () => {
    signedIn();
    found();
    vi.mocked(readScopeOptions).mockResolvedValueOnce([]);
    const res = await post({ versionId: null, designOptionId: OPT });
    expect(res.status).toBe(404);
    expect((await res.json()).error.code).toBe('design_option_not_found');
    signedIn();
    expect((await post({ versionId: null, after: 'nope' })).status).toBe(400);
    signedIn();
    expect((await post({ versionId: null, extra: true })).status).toBe(400);
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('lists the design options and renders for the dialog, with captions and no cost', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: { id: P }, error: null });
    vi.mocked(readScopeOptions).mockResolvedValueOnce(OPTIONS);
    vi.mocked(readScopeRenders).mockResolvedValueOnce(RENDERS);
    const res = await get();
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    expect(await res.json()).toEqual({
      options: [{ id: OPT, caption: 'Kitchen layout · A · Island' }],
      renders: [
        { id: R3, caption: 'K-03 · Island view', designOptionId: OPT },
        { id: R2, caption: 'Pantry view', designOptionId: null },
        { id: R1, caption: 'K-01 · Kitchen view', designOptionId: null },
      ],
    });
  });

  it('the list is 403 without Export and 404 for a project the caller cannot see', async () => {
    denied();
    expect((await get()).status).toBe(403);
    signedIn();
    expect((await get('nope')).status).toBe(404);
    signedIn();
    project.mockResolvedValueOnce({ data: null, error: null });
    expect((await get()).status).toBe(404);
    expect(readScopeRenders).not.toHaveBeenCalled();
  });
});
