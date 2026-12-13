// EZD-1413 (S21 Permissions "View the list: View projects. Approve or reject: Approve field measurements, plus edit
// lock ... Controls the user lacks are hidden"; Controls "Reject with note ... Note required"; Events
// field.measurement_approved, field.measurement_rejected; AC-EZD-1413-1, -2). Members sign in as in the field-actions
// route tests. Expected values: a lone 12' (144") wall measured 143 3/4" (143.75) is approved to 143.75 with no
// conflicts (no room, no opening); the event carries the field value and the model value before the change; the
// route order is 401/403/404/400 before the decision; a decided measurement answers 409 already_decided.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createWallData, CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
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
  signIn,
} from '../../../../../../test-harness/rls/fixtures';
import { createSessionClient, type SessionCookieJar } from '../../../../../server/auth/supabase-server';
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
  const { data: link, error: linkError } = await adminDb().auth.admin.generateLink({ type: 'magiclink', email });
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

type Who = { cookies: Map<string, string>; membershipId: string; appUserId: string; email: string };

async function get(id: string, who: Who) {
  state.store = new Map(who.cookies);
  const route = await import('./route');
  const res = await route.GET(
    new Request(`http://localhost/api/projects/${id}/field-measurements`, {
      headers: { 'x-ezdraft-membership': who.membershipId },
    }),
    { params: Promise.resolve({ id }) },
  );
  return { res, body: (await res.json()) as Record<string, unknown> };
}

async function post(id: string, measurementId: string, body: unknown, who: Who) {
  state.store = new Map(who.cookies);
  const route = await import('./[measurementId]/route');
  const res = await route.POST(
    new Request(`http://localhost/api/projects/${id}/field-measurements/${measurementId}`, {
      method: 'POST',
      headers: { 'x-ezdraft-membership': who.membershipId },
      body: JSON.stringify(body),
    }),
    { params: Promise.resolve({ id, measurementId }) },
  );
  return { res, body: (await res.json()) as Record<string, unknown> };
}

describe('EZD-1413 field measurements routes', () => {
  let tenant = '';
  let project = '';
  let wallId = '';
  let office: Who;
  let viewer: Who;
  let foreman: Who;
  let otherTenant: Who;

  const member = async (t: string, permissions: string[]): Promise<Who> => {
    const m = await createMember({ tenantId: t, scope: 'all' });
    await setPermissions(t, m.membershipId, permissions as never);
    return { cookies: await cookiesFor(m.email), membershipId: m.membershipId, appUserId: m.appUserId, email: m.email };
  };

  const measurement = async (measured: number): Promise<string> => {
    const [row] = await harnessSql()<{ id: string }[]>`
      insert into public.field_measurement
        (tenant_id, project_id, object_id, point_a, point_b, measured_value, drawing_value, submitted_by, submitted_at)
      values (${tenant}::uuid, ${project}::uuid, ${wallId}::uuid, '{"x":0,"y":0}', ${harnessSql().json({ x: measured, y: 0 })},
        ${measured}, 144, ${foreman.appUserId}::uuid, now())
      returning id`;
    await harnessSql()`
      insert into public.review_item (tenant_id, project_id, source, source_ref)
      values (${tenant}::uuid, ${project}::uuid, 'field_measure', ${'measurement:' + row!.id})`;
    return row!.id;
  };

  const logged = async (name: string) =>
    (
      await harnessSql()<{ details: Record<string, unknown> }[]>`
        select details from public.event_log where tenant_id = ${tenant}::uuid and action = ${name}`
    ).map((r) => r.details);

  beforeAll(async () => {
    tenant = await createTenant();
    [project] = (await createProjects(tenant, 1)) as [string];
    const level = crypto.randomUUID();
    await seedFieldPack(harnessSql(), { tenantId: tenant, projectId: project, rooms: [], floor: level });
    const wall = createWallData({ start: { x: 0, y: 0 }, end: { x: 144, y: 0 }, level });
    if (!wall.ok) throw new Error(wall.reason);
    wallId = crypto.randomUUID();
    await harnessSql()`
      insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq)
      values (${project}::uuid, ${level}::uuid, ${tenant}::uuid, 'floor',
          ${harnessSql().json({ name: 'Floor 1', order: 1 })}, ${CURRENT_SCHEMA_VERSION}, 1),
        (${project}::uuid, ${wallId}::uuid, ${tenant}::uuid, 'wall', ${harnessSql().json(wall.data as never)},
          ${CURRENT_SCHEMA_VERSION}, 1)`;
    office = await member(tenant, ['view_projects', 'edit_model', 'approve_field_measurements']);
    viewer = await member(tenant, ['view_projects']);
    foreman = await member(tenant, ['view_projects', 'send_field_measurement']);
    const tB = await createTenant();
    otherTenant = await member(tB, ['view_projects', 'edit_model', 'approve_field_measurements']);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('GET answers the list to View projects, with canDecide only for Approve field measurements', async () => {
    const id = await measurement(143.75);
    const a = await get(project, office);
    expect(a.res.status).toBe(200);
    expect(a.res.headers.get('cache-control')).toBe('no-store');
    expect(a.body.canDecide).toBe(true);
    expect(a.body.sentRooms).toEqual([]);
    const row = (a.body.measurements as { id: string }[]).find((m) => m.id === id);
    expect(row).toMatchObject({ status: 'pending', measured: 143.75, model: 144, object: { kind: 'wall' } });

    const v = await get(project, viewer);
    expect(v.res.status).toBe(200);
    expect(v.body.canDecide).toBe(false);

    expect((await get(project, otherTenant)).res.status).toBe(404);
    expect((await get('not-a-uuid', office)).res.status).toBe(404);
  });

  it('AC-EZD-1413-2 POST reject: 403 without the switch, 400 without a note, then 200 and the event with the note', async () => {
    const id = await measurement(143.5);
    expect((await post(project, id, { decision: 'reject', note: 'n' }, viewer)).res.status).toBe(403);
    expect((await post(project, id, { decision: 'reject', note: '   ' }, office)).res.status).toBe(400);
    expect((await post(project, id, { decision: 'reject' }, office)).res.status).toBe(400);
    expect((await post(project, id, { decision: 'maybe' }, office)).res.status).toBe(400);
    expect((await post(project, id, { decision: 'reject', note: 'n' }, otherTenant)).res.status).toBe(404);

    const r = await post(project, id, { decision: 'reject', note: 'Keep the plan value.' }, office);
    expect(r.res.status).toBe(200);
    expect(r.body).toEqual({ status: 'rejected' });
    expect(await logged('field.measurement_rejected')).toEqual([
      expect.objectContaining({ projectId: project, measurementId: id, objectId: wallId, note: 'Keep the plan value.' }),
    ]);
    const again = await post(project, id, { decision: 'reject', note: 'again' }, office);
    expect(again.res.status).toBe(409);
    expect((again.body.error as { code: string }).code).toBe('already_decided');
  });

  it('AC-EZD-1413-1 POST approve: 409 without the lock, then 200 with the conflict list and the event', async () => {
    const id = await measurement(143.75);
    const session = await signIn(office.email);
    const lock = await session.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'ezd-1413-route' });
    if (lock.error) throw new Error(lock.error.message);
    const epoch = Number((lock.data as { lock_epoch: number }).lock_epoch);

    const stale = await post(project, id, { decision: 'approve', lockEpoch: epoch + 3 }, office);
    expect(stale.res.status).toBe(409);
    expect((stale.body.error as { code: string }).code).toBe('stale_lock_epoch');

    const ok = await post(project, id, { decision: 'approve', lockEpoch: epoch }, office);
    expect(ok.res.status).toBe(200);
    expect(ok.body).toEqual({ status: 'approved', conflicts: [] });
    const [end] = await harnessSql()<{ x: number }[]>`
      select (data -> 'geometry' -> 'end' ->> 'x')::float8 as x from public.model_object
      where project_id = ${project}::uuid and object_id = ${wallId}::uuid`;
    expect(end!.x).toBeCloseTo(143.75, 9);
    expect(await logged('field.measurement_approved')).toEqual([
      expect.objectContaining({ projectId: project, measurementId: id, objectId: wallId, measured: 143.75, model: 144 }),
    ]);
  });
});
