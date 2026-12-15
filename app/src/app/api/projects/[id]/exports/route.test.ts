// EZD-715: starting a PDF export queues one export job with the set and split asked for and answers 202 { jobId };
// without Export it is 403 and queues nothing; a bad body is 400 and a project RLS hides is 404. Mock pattern of the
// imports route tests (EZD-302).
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
vi.mock('../../../../../server/jobs/enqueue', () => ({
  enqueueJob: vi.fn(async () => ({ id: 'job-1' })),
}));
// EZD-736: the export's responsibility tick is emitted to the event log once the job is queued.
vi.mock('../../../../../server/events', () => ({
  emit: vi.fn(async () => ({})),
}));

import { emit } from '../../../../../server/events';
import { enqueueJob } from '../../../../../server/jobs/enqueue';
import { requireApiPermission } from '../../../../../server/permissions';
import { POST } from './route';


// EZD-736: the body with acknowledged: true added, unless it is not an object or already says.
const ticked = (body: unknown): unknown =>
  typeof body === 'object' && body !== null && !Array.isArray(body) && !('acknowledged' in body)
    ? { acknowledged: true, ...body }
    : body;
const P = '11111111-1111-4111-8111-111111111111';
const U = '55555555-5555-4555-8555-555555555555';

const call = (body: unknown, id = P) =>
  POST(
    new Request(`http://localhost/api/projects/${id}/exports`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      // EZD-736: every export carries the responsibility tick; ticked() leaves a body that is not an object as it is.
      body: JSON.stringify(ticked(body)),
    }),
    { params: Promise.resolve({ id }) },
  );

const signedIn = () =>
  vi.mocked(requireApiPermission).mockResolvedValueOnce({ session: { appUserId: U }, ctx: {} } as never);

describe('EZD-715 export route', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('queues one export job for the permit set, one PDF per sheet when asked', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: { id: P }, error: null });
    const res = await call({ set: 'permit', split: 'sheet' });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ jobId: 'job-1' });
    expect(requireApiPermission).toHaveBeenCalledWith('export');
    expect(enqueueJob).toHaveBeenCalledWith(expect.anything(), {
      kind: 'export',
      projectId: P,
      payload: { set: 'permit', split: 'sheet' },
    });
  });

  it('is 403 without Export and queues nothing', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }) as never,
    );
    expect((await call({ set: 'permit' })).status).toBe(403);
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('is 400 for a set that does not exist or an unknown field', async () => {
    signedIn();
    expect((await call({ set: 'field' })).status).toBe(400);
    signedIn();
    expect((await call({ set: 'permit', password: 'x' })).status).toBe(400);
    expect(enqueueJob).not.toHaveBeenCalled();
  });

  it('is 404 for a malformed id or a project the caller cannot see', async () => {
    signedIn();
    expect((await call({ set: 'permit' }, 'nope')).status).toBe(404);
    signedIn();
    project.mockResolvedValueOnce({ data: null, error: null });
    expect((await call({ set: 'permit' })).status).toBe(404);
    expect(enqueueJob).not.toHaveBeenCalled();
  });
});

// EZD-736 (Q-0209 "Before every PDF export ... the user ticks ... Name and time are saved in the project history";
// assumptions EZD-736 Settled "an event_log row per tick (actor, time, IP, issue or export, which output)"): with the
// tick the job's payload is unchanged (the tick is not part of it) and the tick is emitted with the output and the job;
// a value other than true is refused. EZD-2119 (AC-EZD-2119-1, AC-EZD-2119-3): a Permit set or Scope PDF body without
// the tick is 400 and queues nothing; a CAD (DXF) body without it is still queued. The dialogs keep Export disabled
// until the box is ticked (AC-EZD-736-1).
// AC-EZD-2119-4 ("The gate passes.") is the gate itself, `node scripts/check.mjs`: its test step runs this file,
// route.acknowledged.db.test.ts and the money-scan cases, and its e2e step runs e2e/billing.spec.ts.
describe('EZD-736 export responsibility tick', () => {
  const T = '22222222-2222-4222-8222-222222222222';
  const raw = (body: unknown) =>
    POST(
      new Request(`http://localhost/api/projects/${P}/exports`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: P }) },
    );

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('a tick other than true is 400 and queues nothing', async () => {
    for (const body of [
      { acknowledged: false, set: 'permit' },
      { acknowledged: 'yes', set: 'permit' },
      { acknowledged: 1, scope: { versionId: null } },
    ]) {
      signedIn();
      const res = await raw(body);
      expect(res.status).toBe(400);
    }
    expect(enqueueJob).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  // AC-EZD-2119-2, the route's half: with the tick the job is queued and the event is emitted with the member as
  // actor; route.acknowledged.db.test.ts proves the event log row with the member and time.
  it('AC-EZD-2119-2 with the tick the job payload is the export alone, and the tick is emitted with the output and job', async () => {
    for (const [body, output, payload] of [
      [{ acknowledged: true, set: 'permit' }, 'permit_set', { set: 'permit' }],
      [{ acknowledged: true, set: 'client', split: 'set' }, 'client_set', { set: 'client', split: 'set' }],
      [{ acknowledged: true, scope: { versionId: null } }, 'scope_pdf', { scope: { versionId: null } }],
    ] as const) {
      vi.clearAllMocks();
      signedIn();
      project.mockResolvedValueOnce({ data: { id: P, tenant_id: T }, error: null });
      const res = await raw(body);
      expect(res.status).toBe(202);
      expect(enqueueJob).toHaveBeenCalledWith(expect.anything(), { kind: 'export', projectId: P, payload });
      expect(emit).toHaveBeenCalledTimes(1);
      expect(emit).toHaveBeenCalledWith(
        'export.responsibility_acknowledged',
        { action: 'export', output, jobId: 'job-1' },
        { tenantId: T, projectId: P, actorId: U },
      );
    }
  });

  it('a Permit set, client set or Scope PDF body without the tick is 400 invalid_input and queues nothing', async () => {
    for (const body of [
      { set: 'permit' },
      { set: 'client', split: 'sheet' },
      { scope: { versionId: null } },
    ]) {
      signedIn();
      project.mockResolvedValueOnce({ data: { id: P, tenant_id: T }, error: null });
      const res = await raw(body);
      expect(res.status).toBe(400);
      expect(await res.json()).toEqual({ error: { code: 'invalid_input', message_key: 'error.invalid_input' } });
    }
    expect(enqueueJob).not.toHaveBeenCalled();
    expect(emit).not.toHaveBeenCalled();
  });

  it('a CAD (DXF) body without the tick is still queued and emits nothing', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: { id: P, tenant_id: T }, error: null });
    const res = await raw({ cad: { level: null } });
    expect(res.status).toBe(202);
    expect(enqueueJob).toHaveBeenCalledWith(expect.anything(), {
      kind: 'export',
      projectId: P,
      payload: { cad: { level: null } },
    });
    expect(emit).not.toHaveBeenCalled();
  });

  it('a failed event write does not fail the export', async () => {
    signedIn();
    project.mockResolvedValueOnce({ data: { id: P, tenant_id: T }, error: null });
    vi.mocked(emit).mockRejectedValueOnce(new Error('sink'));
    const res = await raw({ acknowledged: true, set: 'permit' });
    expect(res.status).toBe(202);
    expect(await res.json()).toEqual({ jobId: 'job-1' });
  });
});

// EZD-913 (08 Exports "CAD | DXF | Model and sheets as DXF | Export"; assumptions EZD-913 Settled "Export menu entry,
// permission, tick box, event": "It runs as an `export` job ... No responsibility tick: Q-0209 names PDF exports and
// issue only. No event"): POST { cad: { level } } queues the CAD run of the export job with the open floor (or null),
// needs Export, refuses a floor that is not an id, and emits nothing even with the tick the menu sends.
describe('EZD-913 CAD (DXF) export', () => {
  const T = '22222222-2222-4222-8222-222222222222';
  const F = '33333333-3333-4333-8333-333333333333';

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('queues one export job with the open floor, or null for the lowest, and emits no event', async () => {
    for (const level of [F, null]) {
      vi.clearAllMocks();
      signedIn();
      project.mockResolvedValueOnce({ data: { id: P, tenant_id: T }, error: null });
      const res = await call({ cad: { level } });
      expect(res.status).toBe(202);
      expect(await res.json()).toEqual({ jobId: 'job-1' });
      expect(requireApiPermission).toHaveBeenCalledWith('export');
      expect(enqueueJob).toHaveBeenCalledWith(expect.anything(), { kind: 'export', projectId: P, payload: { cad: { level } } });
      expect(emit).not.toHaveBeenCalled();
    }
  });

  it('is 403 without Export and 400 for a floor that is not an id or an unknown field', async () => {
    vi.mocked(requireApiPermission).mockResolvedValueOnce(
      Response.json({ error: { code: 'permission_denied' } }, { status: 403 }) as never,
    );
    expect((await call({ cad: { level: null } })).status).toBe(403);
    for (const body of [{ cad: { level: 'first' } }, { cad: {} }, { cad: { level: null }, set: 'permit' }]) {
      signedIn();
      expect((await call(body)).status).toBe(400);
    }
    expect(enqueueJob).not.toHaveBeenCalled();
  });
});
