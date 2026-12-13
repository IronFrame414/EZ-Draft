// EZD-1407 (AC-EZD-1407-1 "A flagged conflict notifies the office"; AC-EZD-1407-2 "a sent measurement does not change
// the model"; S17 Permissions "Flag conflict to office: Flag conflict. Send measurement: Send field measurement";
// Events "field.conflict_flagged: project, room, object, measured, drawing, delta, photo, note, user",
// field.measurement_submitted). Members sign in as in route.pdf-saved.test.ts. Expected values come from the action
// sent: measured 36.25 against the drawing's 36 is a delta of 0.25; the route order (server/outbox/
// field-action-route.ts) answers 403 without the kind's switch, 404 for a project out of scope, 400 for ops that are
// not a measurement; a recorded action answers synced, a resend duplicate, and its event is logged once.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedFieldPack } from '../../../../../../e2e/fixtures/field-pack';
import { setPermissions } from '../../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../../../../test-harness/rls/fixtures';
import {
  createSessionClient,
  type SessionCookieJar,
} from '../../../../../server/auth/supabase-server';
import { holdJobQueueSharedForFile } from '../../../../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

const state = vi.hoisted(() => ({ store: new Map<string, string>() }));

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

async function call(id: string, body: unknown, membership: string | null, path = '') {
  const route = path === '/photo' ? await import('./photo/route') : await import('./route');
  const req = new Request(`http://localhost/api/projects/${id}/field-actions${path}`, {
    method: 'POST',
    headers: membership === null ? {} : { 'x-ezdraft-membership': membership },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });
  const res = await route.POST(req, { params: Promise.resolve({ id }) });
  return { res, body: (await res.json()) as Record<string, unknown> };
}

const DEVICE = '22222222-2222-4222-8222-222222222222';
const action = (over: Record<string, unknown> = {}) => ({
  id: crypto.randomUUID(),
  deviceId: DEVICE,
  kind: 'task_check',
  ops: { taskId: 'T1', done: true },
  baseVersionId: null,
  queuedAt: Date.UTC(2026, 10, 21, 14, 30, 0),
  photo: null,
  ...over,
});

describe('EZD-1407 measurement and conflict_flag field actions', () => {
  let tenantA = '';
  let project = '';
  let issueId = '';
  let roomId = '';
  let crew: { cookies: Map<string, string>; membershipId: string; appUserId: string };
  let foreman: { cookies: Map<string, string>; membershipId: string; appUserId: string };
  let office: { cookies: Map<string, string>; membershipId: string; appUserId: string };
  let otherCrew: { cookies: Map<string, string>; membershipId: string; appUserId: string };
  let crewB: { cookies: Map<string, string>; membershipId: string; appUserId: string };

  const member = async (tenant: string, permissions: string[], listed: string[]) => {
    const m = await createMember({ tenantId: tenant, scope: 'listed', listed });
    await setPermissions(tenant, m.membershipId, permissions as never);
    return { cookies: await cookiesFor(m.email), membershipId: m.membershipId, appUserId: m.appUserId };
  };

  const CREW = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'];

  beforeAll(async () => {
    tenantA = await createTenant();
    const tenantB = await createTenant();
    let other = '';
    [project, other] = (await createProjects(tenantA, 2)) as [string, string];
    const [projectB] = (await createProjects(tenantB, 1)) as [string];
    const seeded = await seedFieldPack(harnessSql(), { tenantId: tenantA, projectId: project });
    issueId = seeded.issueId;
    roomId = seeded.rooms[0]!.id;
    crew = await member(tenantA, CREW, [project]);
    foreman = await member(tenantA, [...CREW, 'send_field_measurement'], [project]);
    office = await member(tenantA, ['view_projects', 'edit_model', 'approve_field_measurements'], [project]);
    otherCrew = await member(tenantA, [...CREW, 'send_field_measurement'], [other]);
    crewB = await member(tenantB, [...CREW, 'send_field_measurement'], [projectB]);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  const ops = () => ({
    issueId,
    roomId,
    objectId: null,
    a: { x: 15, y: 24 },
    b: { x: 51, y: 24 },
    measured: 36.25,
    drawing: 36,
    note: 'Wide at the top',
  });
  const measure = (kind: 'measurement' | 'conflict_flag', over: Record<string, unknown> = {}) =>
    action({ kind, ops: ops(), ...over });

  const notes = async (userId: string, kind: string) =>
    (
      await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.notification
        where project_id = ${project}::uuid and user_id = ${userId}::uuid and kind = ${kind}`
    )[0]!.n;

  const logged = async (name: string) =>
    (
      await harnessSql()<{ details: Record<string, unknown> }[]>`
        select details from public.event_log where tenant_id = ${tenantA}::uuid and action = ${name}`
    ).map((r) => r.details);

  it('each kind needs its switch; a project out of scope is 404; ops that are not a measurement are 400', async () => {
    // Crew holds Flag conflict, not Send field measurement (S17 Decision 5).
    state.store = new Map(crew.cookies);
    expect((await call(project, measure('measurement'), crew.membershipId)).res.status).toBe(403);
    state.store = new Map(office.cookies);
    expect((await call(project, measure('conflict_flag'), office.membershipId)).res.status).toBe(403);
    state.store = new Map(otherCrew.cookies);
    expect((await call(project, measure('conflict_flag'), otherCrew.membershipId)).res.status).toBe(404);
    state.store = new Map(crewB.cookies);
    expect((await call(project, measure('measurement'), crewB.membershipId)).res.status).toBe(404);
    state.store = new Map(foreman.cookies);
    for (const bad of [
      {},
      { ...ops(), measured: 0 },
      { ...ops(), a: { x: 1 } },
      { ...ops(), issueId: 'x' },
      { ...ops(), note: '' },
      { ...ops(), more: 1 },
    ]) {
      for (const kind of ['measurement', 'conflict_flag'] as const) {
        expect((await call(project, measure(kind, { ops: bad }), foreman.membershipId)).res.status).toBe(400);
      }
    }
    // An issue that is not this project's is refused by the database (400).
    const r = await call(project, measure('measurement', { ops: { ...ops(), issueId: crypto.randomUUID() } }), foreman.membershipId);
    expect(r.res.status).toBe(400);
    expect(await logged('field.measurement_submitted')).toEqual([]);
    expect(await logged('field.conflict_flagged')).toEqual([]);
  });

  it('AC-EZD-1407-1 Flag conflict notifies the office and logs field.conflict_flagged once', async () => {
    state.store = new Map(crew.cookies);
    const a = measure('conflict_flag');
    const first = await call(project, a, crew.membershipId);
    expect(first.res.status).toBe(200);
    expect(first.body.status).toBe('synced');
    expect(await notes(office.appUserId, 'field_conflict')).toBe(1);
    expect(await notes(crew.appUserId, 'field_conflict')).toBe(0);
    const again = await call(project, a, crew.membershipId);
    expect(again.res.status).toBe(200);
    expect(again.body.status).toBe('duplicate');
    expect(await notes(office.appUserId, 'field_conflict')).toBe(1);
    const [pin] = await harnessSql()<{ id: string }[]>`
      select id from public.field_pin where change_id = ${a.id}::uuid`;
    expect(await logged('field.conflict_flagged')).toEqual([
      expect.objectContaining({
        projectId: project,
        pinId: pin!.id,
        changeId: a.id,
        roomId,
        objectId: null,
        measured: 36.25,
        drawing: 36,
        delta: 0.25,
        photo: null,
        note: 'Wide at the top',
        by: crew.appUserId,
      }),
    ]);
  });

  it('AC-EZD-1407-2 Send measurement is recorded pending, logs field.measurement_submitted once, model unchanged', async () => {
    const model = async () => ({
      objects: await harnessSql()`
        select object_id, data, updated_seq, deleted from public.model_object
        where project_id = ${project}::uuid order by object_id`,
      versions: await harnessSql()`
        select id, model_json from public.model_version where project_id = ${project}::uuid order by id`,
    });
    const before = await model();
    state.store = new Map(foreman.cookies);
    const a = measure('measurement');
    const first = await call(project, a, foreman.membershipId);
    expect(first.res.status).toBe(200);
    expect(first.body.status).toBe('synced');
    expect((await call(project, a, foreman.membershipId)).body.status).toBe('duplicate');
    const rows = await harnessSql()<{ id: string; status: string }[]>`
      select id, status from public.field_measurement where change_id = ${a.id}::uuid`;
    expect(rows).toEqual([{ id: expect.any(String), status: 'pending' }]);
    expect(await model()).toEqual(before);
    expect(await notes(office.appUserId, 'field_measurements_received')).toBe(1);
    expect(await logged('field.measurement_submitted')).toEqual([
      expect.objectContaining({
        projectId: project,
        measurementId: rows[0]!.id,
        changeId: a.id,
        measured: 36.25,
        drawing: 36,
        delta: 0.25,
        note: 'Wide at the top',
        by: foreman.appUserId,
      }),
    ]);
  });
});
