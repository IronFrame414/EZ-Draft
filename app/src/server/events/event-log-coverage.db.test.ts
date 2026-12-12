// EZD-1706 (AC-EZD-1706-1; 11 Security and audit "Event log for approvals, issues, lock changes, permission changes,
// deletes: actor, action, object, time, IP"; vault/build/assumptions/EZD-1706.md Settled "Each action type", "Where the
// IP comes from in SQL-written rows", "System and client actors"; Q-0697 decisions 10 row 66: a system action has actor
// and IP null; 06 workflows "name, date and IP are logged" for the client's signature). Local database.
// Each action of the Settled list is performed the way the app performs it: through its route, signed in by session
// cookies (next/headers is mocked to answer them and the request's x-forwarded-for), so the IP on the row is the one the
// request carried. Two issues go through the server function their route calls, with the IP the route passes
// (requestIp()): the permit set issue's route first runs the code check and the issue checklist, which an empty test
// model does not pass. Each test finds the action's event_log row and checks actor, action, object, time and IP.
// FIXTURE_IP is an RFC 5737 documentation address (a fixture choice, Settled "Where the IP comes from").
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { SupabaseClient } from '@supabase/supabase-js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createOpeningData, createWallData, CURRENT_SCHEMA_VERSION, newRoomAttributes } from '@ezdraft/geometry';

const state = vi.hoisted(() => ({ store: new Map<string, string>() }));

// Routes start the job runner after the answer (next/server after(), no request scope here).
vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));

vi.mock('next/headers', () => ({
  cookies: async () => ({
    getAll: () => [...state.store].map(([name, value]) => ({ name, value })),
    set: (name: string, value: string, options: unknown) => {
      const maxAge = (options as { maxAge?: number } | undefined)?.maxAge;
      if (value === '' || maxAge === 0) state.store.delete(name);
      else state.store.set(name, value);
    },
  }),
  headers: async () => new Headers({ 'x-forwarded-for': '203.0.113.10' }),
}));

import { seedFieldPack } from '../../../e2e/fixtures/field-pack';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { addUser, PRESET_KEYS, roleId } from '../../../test-harness/users/fixtures';
import { POST as APPROVE_CLIENT } from '../../app/api/c/[token]/approve/route';
import { POST as DELETE_PROJECT } from '../../app/api/projects/[id]/delete/route';
import { POST as FIELD_MEASUREMENT } from '../../app/api/projects/[id]/field-measurements/[measurementId]/route';
import { POST as ISSUE_FIELD_PACK } from '../../app/api/projects/[id]/field-pack/issue/route';
import { GET as READ_LOCK, POST as ACQUIRE_LOCK } from '../../app/api/projects/[id]/lock/route';
import { POST as RELEASE_LOCK } from '../../app/api/projects/[id]/lock/release/route';
import { DELETE as CANCEL_REQUEST, POST as REQUEST_EDIT } from '../../app/api/projects/[id]/lock/request/route';
import { POST as RESPOND_REQUEST } from '../../app/api/projects/[id]/lock/respond/route';
import { POST as RENDER_APPROVAL } from '../../app/api/projects/[id]/renders/[renderId]/approval/route';
import { POST as SAVE_CLEANUP } from '../../app/api/projects/[id]/versions/cleanup/route';
import { DELETE as DELETE_LIBRARY_ITEM } from '../../app/api/settings/libraries/[id]/route';
import { POST as CREATE_ROLE } from '../../app/api/settings/roles/route';
import { DELETE as DELETE_ROLE, PATCH as UPDATE_ROLE } from '../../app/api/settings/roles/[id]/route';
import { DELETE as DELETE_PROFILE } from '../../app/api/settings/sheet-presets/[id]/route';
import { DELETE as REMOVE_MEMBER, PATCH as SAVE_MEMBER } from '../../app/api/settings/users/[id]/route';
import { PUT as SAVE_SCOPE } from '../../app/api/settings/users/[id]/scope/route';
import { createSessionClient, type SessionCookieJar } from '../auth/supabase-server';
import type { Database } from '../db/database.types';
import { syncFieldAction, type SyncBody } from '../outbox/field-actions';
import { createProject } from '../projects/projects';
import { newClientToken } from '../sends/token';
import { issuePermitSet } from '../sheets/issue-revision';
import type { DbClient } from '../storage/objects';
import { requestIp } from './event-log';

const FIXTURE_IP = '203.0.113.10';
const BASE = 'http://localhost:3000';

type LogRow = {
  actor_app_user_id: string | null;
  actor_name: string | null;
  action: string;
  object_type: string;
  object_id: string;
  ip: string | null;
  at: Date;
};

type Handler = (req: Request, ctx: { params: Promise<Record<string, string>> }) => Promise<Response>;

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

/** The session cookies of a signed-in member, as the browser would send them. */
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

type Person = { member: Member; name: string; cookies: Map<string, string>; session: Session };

async function person(tenant: string, name: string, o: { preset?: 'owner' | 'crew'; granted?: string[] } = {}) {
  const member = o.granted
    ? await createMember({ tenantId: tenant, scope: 'all' })
    : await addUser(tenant, { preset: o.preset ?? 'owner', name });
  if (o.granted) {
    await setPermissions(tenant, member.membershipId, o.granted as never);
    await harnessSql()`update public.app_user set name = ${name} where id = ${member.appUserId}::uuid`;
  }
  return { member, name, cookies: await cookiesFor(member.email), session: await signIn(member.email) } as Person;
}

/** Calls a route as `who`, with the fixture IP on the request. */
async function call(
  who: Person | null,
  handler: unknown,
  method: string,
  path: string,
  params: Record<string, string>,
  body?: unknown,
): Promise<Response> {
  state.store = who ? who.cookies : new Map();
  const headers: Record<string, string> = { 'x-forwarded-for': FIXTURE_IP };
  if (body !== undefined) headers['content-type'] = 'application/json';
  const req = new Request(`${BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return (handler as Handler)(req, { params: Promise.resolve(params) });
}

const rowsOf = (tenant: string, action: string, objectId: string) =>
  harnessSql()<LogRow[]>`
    select actor_app_user_id, actor_name, action, object_type, object_id, host(ip) as ip, at
    from public.event_log
    where tenant_id = ${tenant}::uuid and action = ${action} and object_id = ${objectId}::uuid
    order by at, id`;

/** The one row for the action on the object, written between `since` and now. */
async function logged(tenant: string, action: string, objectId: string, since: number): Promise<LogRow> {
  const rows = (await rowsOf(tenant, action, objectId)).filter((r) => r.at.getTime() >= since - 1000);
  expect(rows, `${action} on ${objectId}`).toHaveLength(1);
  const row = rows[0]!;
  expect(row.at.getTime()).toBeLessThanOrEqual(Date.now() + 1000);
  return row;
}

/** A person's action: the actor, their name, the object and the request IP. */
async function expectPersonRow(
  tenant: string,
  action: string,
  object: { type: string; id: string },
  who: Person,
  since: number,
): Promise<void> {
  const row = await logged(tenant, action, object.id, since);
  expect(row).toMatchObject({
    actor_app_user_id: who.member.appUserId,
    actor_name: who.name,
    action,
    object_type: object.type,
    object_id: object.id,
    ip: FIXTURE_IP,
  });
}

/** A system action: actor and IP null. */
async function expectSystemRow(
  tenant: string,
  action: string,
  object: { type: string; id: string },
  since: number,
): Promise<void> {
  const row = await logged(tenant, action, object.id, since);
  expect(row).toMatchObject({
    actor_app_user_id: null,
    actor_name: null,
    action,
    object_type: object.type,
    object_id: object.id,
    ip: null,
  });
}

const json = async (res: Response) => (await res.json()) as Record<string, unknown>;

let releaseQueue: (() => Promise<void>) | undefined;
beforeAll(async () => {
  releaseQueue = await holdJobQueueShared();
}, 180000);
afterAll(async () => {
  try {
    await cleanup();
    await closeHarness();
  } finally {
    await releaseQueue?.();
  }
}, 180000);

describe('EZD-1706 AC-EZD-1706-1 every logged action writes actor, action, object, time and IP', () => {
  let tenant = '';
  let owner: Person;
  let requester: Person;

  beforeAll(async () => {
    tenant = await createTenant();
    owner = await person(tenant, 'Ann Owner');
    requester = await person(tenant, 'Rae Requester', { granted: ['view_projects', 'edit_model'] });
  }, 240000);

  const projectId = async () => (await createProjects(tenant, 1))[0]!;
  const acquire = async (who: Person, project: string): Promise<number> => {
    const res = await call(who, ACQUIRE_LOCK, 'POST', `/api/projects/${project}/lock`, { id: project }, {});
    expect(res.status).toBe(200);
    return Number(((await json(res)).lock as { lockEpoch: number }).lockEpoch);
  };

  // ---- Lock changes ---------------------------------------------------------------------------------------------

  it('lock.acquired, lock.requested, lock.request_declined, lock.request_cancelled, lock.released carry the person and the IP', async () => {
    const project = await projectId();
    const obj = { type: 'project', id: project };
    const lockPath = `/api/projects/${project}/lock`;

    let since = Date.now();
    await acquire(owner, project);
    await expectPersonRow(tenant, 'lock.acquired', obj, owner, since);

    since = Date.now();
    const asked = await call(requester, REQUEST_EDIT, 'POST', `${lockPath}/request`, { id: project });
    expect(asked.status).toBe(201);
    const requestId = ((await json(asked)).request as { id: string }).id;
    await expectPersonRow(tenant, 'lock.requested', obj, requester, since);

    since = Date.now();
    const kept = await call(owner, RESPOND_REQUEST, 'POST', `${lockPath}/respond`, { id: project }, {
      requestId,
      response: 'keep',
    });
    expect(kept.status).toBe(200);
    await expectPersonRow(tenant, 'lock.request_declined', obj, owner, since);

    const again = await call(requester, REQUEST_EDIT, 'POST', `${lockPath}/request`, { id: project });
    expect(again.status).toBe(201);
    since = Date.now();
    const cancelled = await call(requester, CANCEL_REQUEST, 'DELETE', `${lockPath}/request`, { id: project });
    expect(cancelled.status).toBe(200);
    await expectPersonRow(tenant, 'lock.request_cancelled', obj, requester, since);

    since = Date.now();
    const released = await call(owner, RELEASE_LOCK, 'POST', `${lockPath}/release`, { id: project }, {
      reason: 'stop_editing',
    });
    expect(released.status).toBe(200);
    await expectPersonRow(tenant, 'lock.released', obj, owner, since);
  });

  it('lock.auto_released at the deadline is a system action: actor and IP null', async () => {
    const project = await projectId();
    const lockPath = `/api/projects/${project}/lock`;
    await acquire(owner, project);
    const asked = await call(requester, REQUEST_EDIT, 'POST', `${lockPath}/request`, { id: project });
    expect(asked.status).toBe(201);
    // The request's deadline passes (aged by the harness, as lock.db.test.ts does).
    await harnessSql()`update public.edit_request
      set requested_at = requested_at - interval '1 day', deadline_at = now() - interval '1 second'
      where project_id = ${project}::uuid and response is null`;
    const since = Date.now();
    // The next read of the lock applies the deadline (AC-EZD-125-1 "lock read").
    const read = await call(requester, READ_LOCK, 'GET', lockPath, { id: project });
    expect(read.status).toBe(200);
    await expectSystemRow(tenant, 'lock.auto_released', { type: 'project', id: project }, since);
  });

  // ---- Approvals --------------------------------------------------------------------------------------------------

  it('render.approved carries the approver and the IP', async () => {
    const project = await projectId();
    const [v] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${project}::uuid, ${tenant}::uuid, '{}'::jsonb, 1) returning id`;
    const render = randomUUID();
    const dir = `${tenant}/${project}/${render}`;
    await harnessSql()`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, status, output_path,
        preview_path, thumb_path, cost_usd)
      values (${render}::uuid, ${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'photoreal', 1, 'needs_review',
        ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`}, 0.14)`;
    const since = Date.now();
    const res = await call(
      owner,
      RENDER_APPROVAL,
      'POST',
      `/api/projects/${project}/renders/${render}/approval`,
      { id: project, renderId: render },
      { action: 'approve' },
    );
    expect(res.status).toBe(200);
    await expectPersonRow(tenant, 'render.approved', { type: 'project', id: project }, owner, since);
  });

  it("selection.approved is the client's: no app user, the printed name and the request IP", async () => {
    const project = await projectId();
    const sql = harnessSql();
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email) values (${tenant}::uuid, 'Jo Hendricks', 'jo@example.com')
      returning id`;
    await sql`update public.project set customer_id = ${c!.id}::uuid where id = ${project}::uuid`;
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
      values (${project}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, 1, now()) returning id`;
    const { token, hash } = newClientToken();
    const [send] = await sql<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at)
      values (${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'client', '["jo@example.com"]'::jsonb, ${hash},
        now() + interval '30 days')
      returning id`;
    // A signature pad with one stroke (approve.db.test.ts pad()).
    const signature = (
      await sharp({ create: { width: 68, height: 16, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
        .composite([
          {
            input: { create: { width: 30, height: 2, channels: 4, background: { r: 20, g: 23, b: 28, alpha: 1 } } },
            left: 5,
            top: 7,
          },
        ])
        .png()
        .toBuffer()
    ).toString('base64');
    const since = Date.now();
    const res = await call(null, APPROVE_CLIENT, 'POST', `/api/c/${token}/approve`, { token }, {
      email: 'jo@example.com',
      printedName: 'Jo Hendricks',
      signature,
      timeZone: 'America/Chicago',
    });
    expect(res.status).toBe(200);
    const row = await logged(tenant, 'selection.approved', send!.id, since);
    expect(row).toMatchObject({
      actor_app_user_id: null,
      actor_name: 'Jo Hendricks',
      action: 'selection.approved',
      object_type: 'sent_package',
      object_id: send!.id,
      ip: FIXTURE_IP,
    });
  });

  it('field.measurement_approved carries the approver and the IP', async () => {
    const project = await projectId();
    const foreman = await person(tenant, 'Luis Ortega', {
      granted: ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict', 'send_field_measurement'],
    });
    const level = randomUUID();
    const ids = { south: randomUUID(), east: randomUUID(), north: randomUUID(), west: randomUUID(), room: randomUUID() };
    const W = 141.5;
    const H = 120;
    const wall = (id: string, n: number, start: { x: number; y: number }, end: { x: number; y: number }) => {
      const r = createWallData({ start, end, level });
      if (!r.ok) throw new Error(r.reason);
      return { id, type: 'wall', data: { ...r.data, attributes: { ...r.data.attributes, number: n } } };
    };
    const north = wall(ids.north, 3, { x: W, y: H }, { x: 0, y: H });
    const door = createOpeningData({
      kind: 'door',
      host: { id: ids.north, type: 'wall', data: north.data } as never,
      center: { x: 70, y: H },
    });
    const objects = [
      wall(ids.south, 1, { x: 0, y: 0 }, { x: W, y: 0 }),
      wall(ids.east, 2, { x: W, y: 0 }, { x: W, y: H }),
      north,
      wall(ids.west, 4, { x: 0, y: H }, { x: 0, y: 0 }),
      {
        id: ids.room,
        type: 'room',
        data: {
          geometry: { boundary: [{ x: 0, y: 0 }, { x: W, y: 0 }, { x: W, y: H }, { x: 0, y: H }] },
          status: 'existing',
          level,
          attributes: newRoomAttributes('Kitchen'),
          closureOverride: null,
        },
      },
      { id: randomUUID(), type: 'opening', data: { ...door, attributes: { ...door.attributes, number: 1 } } },
    ];
    const seeded = await seedFieldPack(harnessSql(), {
      tenantId: tenant,
      projectId: project,
      rooms: [],
      floor: level,
      objects: objects.map((o) => ({ ...o, schema_version: CURRENT_SCHEMA_VERSION })),
    });
    await harnessSql()`
      insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq)
      values (${project}::uuid, ${level}::uuid, ${tenant}::uuid, 'floor',
        ${harnessSql().json({ name: 'Floor 1', order: 1 })}, ${CURRENT_SCHEMA_VERSION}, 1)`;
    for (const o of objects) {
      await harnessSql()`
        insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq)
        values (${project}::uuid, ${o.id}::uuid, ${tenant}::uuid, ${o.type}, ${harnessSql().json(o.data as never)},
          ${CURRENT_SCHEMA_VERSION}, 1)`;
    }
    const body: SyncBody = {
      id: randomUUID(),
      deviceId: '55555555-5555-4555-8555-555555555555',
      kind: 'measurement',
      ops: {
        issueId: seeded.issueId,
        roomId: ids.room,
        objectId: ids.south,
        a: { x: 0, y: 0 },
        b: { x: 141.125, y: 0 },
        measured: 141.125,
        drawing: W,
        note: 'Back wall measured at the floor.',
      },
      baseVersionId: null,
      queuedAt: Date.now(),
      photo: null,
    };
    expect(
      await syncFieldAction(foreman.session.serverDb as unknown as DbClient, project, body),
    ).toMatchObject({ ok: true, status: 'synced' });
    const [m] = await harnessSql()<{ id: string }[]>`
      select id from public.field_measurement where change_id = ${body.id}::uuid`;
    const lockEpoch = await acquire(owner, project);
    const since = Date.now();
    const res = await call(
      owner,
      FIELD_MEASUREMENT,
      'POST',
      `/api/projects/${project}/field-measurements/${m!.id}`,
      { id: project, measurementId: m!.id },
      { decision: 'approve', lockEpoch },
    );
    expect(res.status).toBe(200);
    await expectPersonRow(tenant, 'field.measurement_approved', { type: 'project', id: project }, owner, since);
  });

  // ---- Issues -----------------------------------------------------------------------------------------------------

  it('plan_set.issued carries the issuer and the IP the issue route passes', async () => {
    const r = await owner.session.serverDb.rpc('create_project', {
      p_name: 'Issued kitchen',
      p_address: '336 Golfview Rd',
      p_type: 'kitchen',
      p_customer_id: null as never,
      p_scope_of_work: null as never,
    });
    expect(r.error).toBeNull();
    const project = (r.data as { project_id: string }[])[0]!.project_id;
    const since = Date.now();
    // The issue route's call (app/api/projects/[id]/issue/route.ts): `ip: await requestIp()`.
    const issued = await issuePermitSet(owner.session.serverDb as unknown as SupabaseClient<Database>, {
      projectId: project,
      description: null,
      electrical: null,
      ip: await requestIp(),
      acknowledged: true,
    });
    expect(issued.ok).toBe(true);
    await expectPersonRow(tenant, 'plan_set.issued', { type: 'project', id: project }, owner, since);
  });

  it('field_pack.issued carries the issuer and the IP', async () => {
    const project = await projectId();
    const room = randomUUID();
    await harnessSql()`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${project}::uuid, ${tenant}::uuid,
        ${harnessSql().json({
          objects: [{ id: room, type: 'room', schema_version: 1, data: { attributes: { name: 'Kitchen' } } }],
        })}, 1)`;
    const { error } = await adminDb().from('field_task').insert({
      tenant_id: tenant,
      project_id: project,
      room_id: room,
      room: 'Kitchen',
      phase: 'Rough-in',
      phase_position: 1,
      position: 0,
      text_en: 'Run the dishwasher circuit',
      status: 'published',
    });
    expect(error).toBeNull();
    const since = Date.now();
    const res = await call(owner, ISSUE_FIELD_PACK, 'POST', `/api/projects/${project}/field-pack/issue`, { id: project }, {
      acknowledged: true,
    });
    expect(res.status).toBe(200);
    await expectPersonRow(tenant, 'field_pack.issued', { type: 'project', id: project }, owner, since);
  });

  // ---- Permission changes -----------------------------------------------------------------------------------------

  it('role.created, role.updated, role.deleted carry the person and the IP', async () => {
    let since = Date.now();
    const created = await call(owner, CREATE_ROLE, 'POST', '/api/settings/roles', {}, {
      name: `Estimator ${randomUUID().slice(0, 6)}`,
      grantedKeys: ['view_projects'],
    });
    expect(created.status).toBe(201);
    const role = ((await json(created)).role as { id: string }).id;
    await expectPersonRow(tenant, 'role.created', { type: 'role', id: role }, owner, since);

    since = Date.now();
    const updated = await call(owner, UPDATE_ROLE, 'PATCH', `/api/settings/roles/${role}`, { id: role }, {
      name: `Estimator ${randomUUID().slice(0, 6)}`,
      grantedKeys: ['view_projects', 'edit_model'],
    });
    expect(updated.status).toBe(200);
    await expectPersonRow(tenant, 'role.updated', { type: 'role', id: role }, owner, since);

    since = Date.now();
    const deleted = await call(owner, DELETE_ROLE, 'DELETE', `/api/settings/roles/${role}`, { id: role });
    expect(deleted.status).toBe(200);
    await expectPersonRow(tenant, 'role.deleted', { type: 'role', id: role }, owner, since);
  });

  it('user_permission.updated and user.scope_changed carry the person and the IP', async () => {
    const target = await addUser(tenant, { preset: 'crew', name: 'Cal Crew' });
    const membership = { type: 'membership', id: target.membershipId };
    let since = Date.now();
    const saved = await call(owner, SAVE_MEMBER, 'PATCH', `/api/settings/users/${target.membershipId}`, {
      id: target.membershipId,
    }, {
      roleId: await roleId(tenant, 'crew'),
      language: 'en',
      grantedKeys: PRESET_KEYS.crew.filter((k) => k !== 'view_projects'),
    });
    expect(saved.status).toBe(200);
    await expectPersonRow(tenant, 'user_permission.updated', membership, owner, since);

    const project = await projectId();
    since = Date.now();
    const scoped = await call(owner, SAVE_SCOPE, 'PUT', `/api/settings/users/${target.membershipId}/scope`, {
      id: target.membershipId,
    }, { scope: 'listed', projectIds: [project] });
    expect(scoped.status).toBe(200);
    await expectPersonRow(tenant, 'user.scope_changed', membership, owner, since);
  });

  it('user.scope_changed by a new project with a Foreman picked carries the person and the IP', async () => {
    const foreman = await createMember({ tenantId: tenant, scope: 'listed', listed: [] });
    await harnessSql()`update public.membership set role_id = ${await roleId(tenant, 'foreman')}::uuid
      where id = ${foreman.membershipId}::uuid`;
    await setPermissions(tenant, foreman.membershipId, PRESET_KEYS.foreman);
    state.store = owner.cookies;
    const since = Date.now();
    // The new project route's call (app/api/projects/route.ts) under the request.
    const made = await createProject(owner.session.serverDb as unknown as SupabaseClient<Database>, {
      name: 'Foreman kitchen',
      address: '12 Oak St',
      type: 'kitchen',
      customerId: null,
      scopeOfWork: null,
      template: null,
      foremanId: foreman.membershipId,
    } as never);
    expect(made.ok).toBe(true);
    await expectPersonRow(tenant, 'user.scope_changed', { type: 'membership', id: foreman.membershipId }, owner, since);
  });

  // ---- Deletes ----------------------------------------------------------------------------------------------------

  it('user.removed carries the person and the IP', async () => {
    const target = await addUser(tenant, { preset: 'crew', name: 'Rex Removed' });
    const since = Date.now();
    const res = await call(owner, REMOVE_MEMBER, 'DELETE', `/api/settings/users/${target.membershipId}`, {
      id: target.membershipId,
    });
    expect(res.status).toBe(200);
    await expectPersonRow(tenant, 'user.removed', { type: 'membership', id: target.membershipId }, owner, since);
  });

  it('project.deleted carries the person and the IP', async () => {
    const project = await projectId();
    const [p] = await harnessSql()<{ name: string }[]>`select name from public.project where id = ${project}::uuid`;
    const since = Date.now();
    const res = await call(owner, DELETE_PROJECT, 'POST', `/api/projects/${project}/delete`, { id: project }, {
      confirmName: p!.name,
    });
    expect(res.status).toBe(200);
    await expectPersonRow(tenant, 'project.deleted', { type: 'project', id: project }, owner, since);
  });

  it('library.item_deleted carries the person and the IP', async () => {
    const [item] = await harnessSql()<{ id: string }[]>`
      insert into public.library_item (tenant_id, kind, name, data)
      values (${tenant}::uuid, 'abbreviation', ${`GFX${randomUUID().slice(0, 4)}`},
        ${harnessSql().json({ meaning: 'Ground fault test' })})
      returning id`;
    const since = Date.now();
    const res = await call(owner, DELETE_LIBRARY_ITEM, 'DELETE', `/api/settings/libraries/${item!.id}`, {
      id: item!.id,
    });
    expect(res.status).toBe(200);
    await expectPersonRow(tenant, 'library.item_deleted', { type: 'library_item', id: item!.id }, owner, since);
  });

  it('submittal_profile.deleted carries the person and the IP', async () => {
    const [profile] = await harnessSql()<{ id: string }[]>`
      insert into public.submittal_profile (tenant_id, department)
      values (${tenant}::uuid, ${`County ${randomUUID().slice(0, 6)}`}) returning id`;
    const since = Date.now();
    const res = await call(owner, DELETE_PROFILE, 'DELETE', `/api/settings/sheet-presets/${profile!.id}`, {
      id: profile!.id,
    });
    expect(res.status).toBe(200);
    await expectPersonRow(
      tenant,
      'submittal_profile.deleted',
      { type: 'submittal_profile', id: profile!.id },
      owner,
      since,
    );
  });

  const oldVersion = async (project: string) =>
    (
      await harnessSql()<{ id: string }[]>`
        insert into public.model_version (project_id, tenant_id, model_json, schema_version, created_at, cleanup_shown_at)
        values (${project}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, '2026-09-01T00:00:00Z', '2026-11-01T08:00:00Z')
        returning id`
    )[0]!.id;

  it('cleanup.deleted from the cleanup sheet carries the person and the IP', async () => {
    const project = await projectId();
    const v = await oldVersion(project);
    const lockEpoch = await acquire(owner, project);
    const since = Date.now();
    const res = await call(owner, SAVE_CLEANUP, 'POST', `/api/projects/${project}/versions/cleanup`, { id: project }, {
      lockEpoch,
      keep: [],
      remove: [v],
    });
    expect(res.status).toBe(200);
    await expectPersonRow(tenant, 'cleanup.deleted', { type: 'project', id: project }, owner, since);
  });

  it('cleanup.deleted by the daily run is a system action: actor and IP null', async () => {
    const project = await projectId();
    await oldVersion(project);
    const since = Date.now();
    // The cleanup job's call (server/jobs/handlers: run_version_cleanup as the system).
    await harnessSql()`select public.run_version_cleanup(${tenant}::uuid, now(), false)`;
    await expectSystemRow(tenant, 'cleanup.deleted', { type: 'project', id: project }, since);
  });
});
