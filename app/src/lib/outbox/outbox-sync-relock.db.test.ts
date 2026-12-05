// EZD-1403 (AC-EZD-1403-1, AC-EZD-1403-2; S06 States "Offline (lock holder)", Events "lock.conflict (new) on
// reconnect after an offline auto release"; 11 Offline; vault/build/assumptions/EZD-1403.md Settled rows "Reconnect
// after an auto release, lock now free", "another person holds the lock", "Which notification", "Test numbers").
// Two people (A and B) on the local database, each with the real sync over fake-indexeddb and a fetch that calls the
// route handlers under that person's own sign-in (the EZD-299b harness, outbox-sync-conflicts.db.test.ts). A holds
// the lock and goes offline; B's request goes unanswered and the auto release is forced by backdating
// edit_request.deadline_at through the service-role fixture (Q-0697: fake-clock.ts cannot age SQL now()); B takes
// the lock and saves the same walls. Test numbers (assumptions EZD-1403): the walls stand 12' 0" (144 in), B saves
// 13' 0" (156 in), A's queued value is 14' 0" (168 in). Expected values: 09o lock_epoch (acquire of a free lock +1,
// auto release +1, release +1, the holder's own acquire unchanged), 03b rule 9 (a save whose base is older than the
// server's is refused, nothing overwritten), Q-0531/Q-0540 (one sync_conflict notification per project per sync),
// Q-0511 (Keep theirs leaves the server value, Keep mine writes the queued value).
import 'fake-indexeddb/auto';
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomUUID } from 'node:crypto';
import { IDBFactory } from 'fake-indexeddb';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { createOnline } from '../../../test-harness/outbox/sync-support';
import { setPermissions } from '../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  type Member,
} from '../../../test-harness/rls/fixtures';
import { createSessionClient, type SessionCookieJar } from '../../server/auth/supabase-server';
import { createConflictList } from '../conflicts/conflict-list';
import { fetchModel } from './model-api';
import { createIdbOutboxStorage } from './outbox-idb';
import { createOutboxSync } from './outbox-sync';

const state = vi.hoisted(() => ({
  scope: null as null | { getStore(): Map<string, string> | undefined },
}));
const kick = vi.hoisted(() => ({ fn: vi.fn() }));

vi.mock('../../server/jobs/kick', () => ({ kickJobRunner: kick.fn }));

vi.mock('next/headers', () => ({
  cookies: async () => {
    const store = state.scope?.getStore() ?? new Map<string, string>();
    return {
      getAll: () => [...store].map(([name, value]) => ({ name, value })),
      set: (name: string, value: string, options: unknown) => {
        const maxAge = (options as { maxAge?: number } | undefined)?.maxAge;
        if (value === '' || maxAge === 0) store.delete(name);
        else store.set(name, value);
      },
    };
  },
  headers: async () => new Headers(),
}));

const cookieScope = new AsyncLocalStorage<Map<string, string>>();
state.scope = cookieScope;
const pending = new Set<Promise<Response>>();

async function settleRouteCalls(): Promise<void> {
  let quiet = false;
  while (!quiet) {
    if (pending.size > 0) {
      await Promise.allSettled([...pending]);
    } else {
      await new Promise<void>((resolve) => setTimeout(resolve, 50));
      quiet = pending.size === 0;
    }
  }
}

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

// Heights in inches: 12' 0" = 144, 13' 0" = 156, 14' 0" = 168.
const FT12 = 144;
const FT13 = 156;
const FT14 = 168;

const wall = (level: string, height: number) => ({
  type: 'wall',
  schemaVersion: 1,
  data: {
    geometry: { start: { x: 0, y: 0 }, end: { x: 120, y: 0 } },
    status: 'new',
    level,
    attributes: {
      thickness: 4.5,
      thicknessSide: 'right',
      height,
      topCutToCeiling: false,
      bearing: false,
    },
  },
});

async function handle(
  input: unknown,
  init: RequestInit | undefined,
  calls: { method: string; path: string }[],
): Promise<Response> {
  const url = new URL(String(input), 'http://localhost');
  const method = init?.method ?? 'GET';
  const parts = url.pathname.split('/');
  calls.push({ method, path: url.pathname });
  const request = new Request(url, init);
  const params = { params: Promise.resolve({ id: parts[3] }) };
  if (parts[2] === 'projects' && parts[4] === 'objects' && method === 'POST') {
    const { POST } = await import('../../app/api/projects/[id]/objects/route');
    return POST(request, params);
  }
  if (parts[2] === 'projects' && parts[4] === 'checkpoints' && method === 'POST') {
    const { POST } = await import('../../app/api/projects/[id]/checkpoints/route');
    return POST(request, params);
  }
  if (parts[2] === 'projects' && parts[4] === 'sync-conflicts' && method === 'POST') {
    const { POST } = await import('../../app/api/projects/[id]/sync-conflicts/route');
    return POST(request, params);
  }
  if (parts[2] === 'projects' && parts[4] === 'model' && method === 'GET') {
    const { GET } = await import('../../app/api/projects/[id]/model/route');
    return GET(request, params);
  }
  if (parts[2] === 'projects' && parts[4] === 'lock' && parts.length === 5) {
    const route = await import('../../app/api/projects/[id]/lock/route');
    return method === 'POST' ? route.POST(request, params) : route.GET(request, params);
  }
  if (
    parts[2] === 'projects' &&
    parts[4] === 'lock' &&
    parts[5] === 'request' &&
    method === 'POST'
  ) {
    const { POST } = await import('../../app/api/projects/[id]/lock/request/route');
    return POST(request, params);
  }
  if (
    parts[2] === 'projects' &&
    parts[4] === 'lock' &&
    parts[5] === 'release' &&
    method === 'POST'
  ) {
    const { POST } = await import('../../app/api/projects/[id]/lock/release/route');
    return POST(request, params);
  }
  if (parts[2] === 'sync-conflicts' && parts.length === 3 && method === 'GET') {
    const { GET } = await import('../../app/api/sync-conflicts/route');
    return GET(request);
  }
  if (parts[2] === 'sync-conflicts' && parts.length === 4 && method === 'DELETE') {
    const { DELETE } = await import('../../app/api/sync-conflicts/[conflictId]/route');
    return DELETE(request, { params: Promise.resolve({ conflictId: parts[3] }) });
  }
  throw new Error(`unrouted ${method} ${url.pathname}`);
}

function routeFor(cookies: Map<string, string>, calls: { method: string; path: string }[]) {
  return ((input: unknown, init?: RequestInit): Promise<Response> => {
    const call = cookieScope.run(new Map(cookies), () => handle(input, init, calls));
    pending.add(call);
    const settle = () => {
      pending.delete(call);
    };
    call.then(settle, settle);
    return call;
  }) as unknown as typeof fetch;
}

describe('EZD-1403 offline editing and conflicts', () => {
  let release: () => Promise<void>;
  let tenant = '';
  let projects: string[] = [];
  let memberA: Member;
  let memberB: Member;
  let cookiesA: Map<string, string>;
  let cookiesB: Map<string, string>;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tenant = await createTenant();
    projects = await createProjects(tenant, 2);
    memberA = await createMember({ tenantId: tenant, scope: 'all' });
    memberB = await createMember({ tenantId: tenant, scope: 'all' });
    for (const m of [memberA, memberB]) {
      await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model']);
    }
    cookiesA = await cookiesFor(memberA.email);
    cookiesB = await cookiesFor(memberB.email);
  }, 180000);

  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
  });
  afterEach(settleRouteCalls, 30000);
  afterAll(async () => {
    await settleRouteCalls();
    await cleanup();
    await closeHarness();
    await release();
  }, 60000);

  async function floorOf(project: string): Promise<string> {
    const [first] = await harnessSql()<{ object_id: string }[]>`
      select object_id from public.model_object where project_id = ${project}::uuid and type = 'floor'`;
    return first.object_id;
  }

  // One open editor of a person: the sync and (as editor-session.ts wires it) the epoch the conflict list's Keep
  // mine reads, moved by onRelocked.
  function person(
    m: Member,
    cookies: Map<string, string>,
    project: string,
    online = createOnline(true),
  ) {
    const calls: { method: string; path: string }[] = [];
    const fetchImpl = routeFor(cookies, calls);
    const actor = { appUserId: m.appUserId, tenantId: tenant, membershipId: m.membershipId };
    const storage = createIdbOutboxStorage(actor);
    const editor = { projectId: project, lockEpoch: 0, applyRemote: vi.fn() };
    const sync = createOutboxSync({
      actor,
      storage,
      fetchImpl,
      debounceMs: 50,
      online: online.source,
      onRelocked: (pid, lockEpoch) => {
        if (pid === project) editor.lockEpoch = lockEpoch;
      },
    });
    return { m, calls, fetchImpl, storage, sync, online, editor };
  }
  type Person = ReturnType<typeof person>;

  async function call(p: Person, path: string, method: string, body?: unknown) {
    const res = await p.fetchImpl(path, {
      method,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  }

  // Start editing: the lock route; answers the epoch held.
  async function acquire(p: Person, project: string): Promise<number> {
    const r = await call(p, `/api/projects/${project}/lock`, 'POST', { deviceId: randomUUID() });
    expect(r.status).toBe(200);
    const epoch = (r.body.lock as { lockEpoch: number }).lockEpoch;
    p.editor.lockEpoch = epoch;
    return epoch;
  }

  async function reload(p: Person, project: string) {
    const loaded = await fetchModel(project, { fetchImpl: p.fetchImpl });
    if (!loaded.ok) throw new Error(`model load failed: ${loaded.status}`);
    await p.storage.replaceMirror(project, loaded.model.objects);
  }

  async function save(
    p: Person,
    project: string,
    epoch: number,
    changes: { id: string; value: unknown }[],
  ) {
    await p.sync.enqueue(project, epoch, changes as never);
    await p.sync.flush();
  }

  async function heightOf(project: string, id: string): Promise<string | null> {
    const [row] = await harnessSql()<{ height: string | null }[]>`
      select data->'attributes'->>'height' as height from public.model_object
      where project_id = ${project}::uuid and object_id = ${id}::uuid`;
    return row.height;
  }

  const lockRow = async (project: string) =>
    (
      await harnessSql()<{ holder_app_user_id: string | null; lock_epoch: string }[]>`
        select holder_app_user_id, lock_epoch::text from public.edit_lock where project_id = ${project}::uuid`
    )[0];

  const backdate = (project: string) =>
    harnessSql()`update public.edit_request
      set requested_at = requested_at - interval '1 day', deadline_at = now() - interval '1 second'
      where project_id = ${project}::uuid and response is null`;

  const serverConflicts = async (project: string, m: Member) =>
    Number(
      (
        await harnessSql()<{ n: string }[]>`
          select count(*)::text as n from public.sync_conflict
          where project_id = ${project}::uuid and user_id = ${m.appUserId}::uuid`
      )[0].n,
    );

  const notifications = async (m: Member) =>
    Number(
      (
        await harnessSql()<{ n: string }[]>`
          select count(*)::text as n from public.notification
          where tenant_id = ${tenant}::uuid and user_id = ${m.appUserId}::uuid and kind = 'sync_conflict'`
      )[0].n,
    );

  const events = (project: string, action: string) =>
    harnessSql()<
      { actor_app_user_id: string | null; details: { projectId: string; objectIds: string[] } }[]
    >`
      select actor_app_user_id, details from public.event_log
      where object_id = ${project}::uuid and action = ${action} order by at, id`;

  // A holds the lock and saves two 12' walls, then goes offline; B's request goes unanswered (forced), B takes the
  // lock and saves both walls at 13'; A, still offline, queues 14' on both. Answers A, B and A's old epoch.
  async function offlineAutoRelease(project: string) {
    const floor = await floorOf(project);
    const [W1, W2] = [randomUUID(), randomUUID()];
    const A = person(memberA, cookiesA, project);
    const B = person(memberB, cookiesB, project);

    const epochA = await acquire(A, project);
    await save(A, project, epochA, [
      { id: W1, value: wall(floor, FT12) },
      { id: W2, value: wall(floor, FT12) },
    ]);
    expect(await heightOf(project, W1)).toBe(String(FT12));
    await reload(A, project);
    A.online.set(false);

    expect((await call(B, `/api/projects/${project}/lock/request`, 'POST')).status).toBe(201);
    await backdate(project);
    // B's Start editing applies the expired request first (auto release, +1), then takes the free lock (+1).
    const epochB = await acquire(B, project);
    expect(epochB).toBe(epochA + 2);
    expect(await events(project, 'lock.auto_released')).toHaveLength(1);
    await reload(B, project);
    await save(B, project, epochB, [
      { id: W1, value: wall(floor, FT13) },
      { id: W2, value: wall(floor, FT13) },
    ]);
    expect(await heightOf(project, W1)).toBe(String(FT13));
    expect(await heightOf(project, W2)).toBe(String(FT13));

    await save(A, project, epochA, [
      { id: W1, value: wall(floor, FT14) },
      { id: W2, value: wall(floor, FT14) },
    ]);
    expect(A.sync.getState()).toMatchObject({ status: 'offline', queued: 2 });
    return { A, B, W1, W2, epochA, epochB };
  }

  it('AC-EZD-1403-1, -2 lock free on reconnect: notification and conflict list; Keep theirs, Keep mine, list clears', async () => {
    const project = projects[0];
    const { A, B, W1, W2, epochB } = await offlineAutoRelease(project);
    // B stops editing (+1): the lock is free when A reconnects.
    expect(
      (await call(B, `/api/projects/${project}/lock/release`, 'POST', { reason: 'stop_editing' }))
        .status,
    ).toBe(200);
    const notifiedBefore = await notifications(memberA);

    A.online.set(true);
    await vi.waitFor(async () => expect(await serverConflicts(project, memberA)).toBe(2), {
      timeout: 30000,
      interval: 100,
    });
    await A.sync.flush();
    await settleRouteCalls();

    // A holds the lock again (free: +1) and the editor's epoch moved with it.
    expect(await lockRow(project)).toEqual({
      holder_app_user_id: memberA.appUserId,
      lock_epoch: String(epochB + 2),
    });
    expect(A.editor.lockEpoch).toBe(epochB + 2);
    // Nothing overwritten: both walls stand at B's 13'.
    expect(await heightOf(project, W1)).toBe(String(FT13));
    expect(await heightOf(project, W2)).toBe(String(FT13));
    // The conflict list: both walls, recorded; one sync_conflict notification for the sync.
    const rows = await A.storage.listConflicts();
    expect(rows.map((r) => r.objectId).sort()).toEqual([W1, W2].sort());
    expect(rows.every((r) => r.reason === 'conflict' && r.server === 'recorded')).toBe(true);
    expect((await notifications(memberA)) - notifiedBefore).toBe(1);
    expect(
      A.calls.filter((c) => c.method === 'POST' && c.path.endsWith('/sync-conflicts')),
    ).toHaveLength(1);
    // lock.conflict, by A, naming the project and both walls.
    const conflictEvents = await events(project, 'lock.conflict');
    expect(conflictEvents).toHaveLength(1);
    expect(conflictEvents[0].actor_app_user_id).toBe(memberA.appUserId);
    expect(conflictEvents[0].details.projectId).toBe(project);
    expect([...conflictEvents[0].details.objectIds].sort()).toEqual([W1, W2].sort());
    expect(await A.storage.list()).toEqual([]);

    // AC-EZD-1403-2.
    const list = createConflictList({
      storage: A.storage,
      sync: A.sync,
      fetchImpl: A.fetchImpl,
      editor: A.editor,
    });
    await list.refresh();
    expect(
      list
        .getState()
        .rows.map((r) => r.objectId)
        .sort(),
    ).toEqual([W1, W2].sort());

    expect(await list.keepTheirs(`${project}/${W1}`)).toEqual({ ok: true });
    expect(await heightOf(project, W1)).toBe(String(FT13));
    expect(list.getState().rows.map((r) => r.objectId)).toEqual([W2]);

    expect(await list.keepMine(`${project}/${W2}`)).toEqual({ ok: true });
    await A.sync.flush();
    await settleRouteCalls();
    expect(await heightOf(project, W2)).toBe(String(FT14));
    expect(await heightOf(project, W1)).toBe(String(FT13));

    await list.refresh();
    expect(list.getState().rows).toEqual([]);
    expect(await A.storage.listConflicts()).toEqual([]);
    expect(await serverConflicts(project, memberA)).toBe(0);
    list.dispose();
    for (const p of [A, B]) {
      p.sync.dispose();
      p.storage.close();
    }
  }, 180000);

  it('someone else holds the lock on reconnect: everything waits on the device until A edits again', async () => {
    const project = projects[1];
    const { A, B, W1, W2, epochB } = await offlineAutoRelease(project);
    const notifiedBefore = await notifications(memberA);

    A.online.set(true);
    await vi.waitFor(() => expect(A.sync.getState().problem).toBe('stale_lock_epoch'), {
      timeout: 30000,
      interval: 100,
    });
    await settleRouteCalls();
    const read = await call(A, `/api/projects/${project}/lock`, 'GET');
    const holder = (read.body.lock as { holder: { appUserId: string; name: string } }).holder;
    expect(holder.appUserId).toBe(memberB.appUserId);
    expect(A.sync.getState()).toMatchObject({ status: 'error', heldBy: holder.name });
    expect((await A.storage.list()).map((e) => e.id).sort()).toEqual([W1, W2].sort());
    expect(await A.storage.listConflicts()).toEqual([]);
    expect(await serverConflicts(project, memberA)).toBe(0);
    expect(await notifications(memberA)).toBe(notifiedBefore);
    expect(await events(project, 'lock.conflict')).toEqual([]);
    expect(await lockRow(project)).toEqual({
      holder_app_user_id: memberB.appUserId,
      lock_epoch: String(epochB),
    });
    expect(await heightOf(project, W1)).toBe(String(FT13));

    // B stops editing; A's Start editing takes the lock and reopens the editor (a new sync), which drains.
    expect(
      (await call(B, `/api/projects/${project}/lock/release`, 'POST', { reason: 'stop_editing' }))
        .status,
    ).toBe(200);
    A.sync.dispose();
    A.storage.close();
    const A2 = person(memberA, cookiesA, project);
    const epochA2 = await acquire(A2, project);
    expect(epochA2).toBe(epochB + 2);
    await A2.sync.flush();
    await vi.waitFor(async () => expect(await serverConflicts(project, memberA)).toBe(2), {
      timeout: 30000,
      interval: 100,
    });
    await settleRouteCalls();
    expect((await A2.storage.listConflicts()).map((r) => r.objectId).sort()).toEqual(
      [W1, W2].sort(),
    );
    expect((await notifications(memberA)) - notifiedBefore).toBe(1);
    expect(await events(project, 'lock.conflict')).toHaveLength(1);
    expect(await heightOf(project, W1)).toBe(String(FT13));
    expect(await heightOf(project, W2)).toBe(String(FT13));
    for (const p of [A2, B]) {
      p.sync.dispose();
      p.storage.close();
    }
  }, 180000);
});
