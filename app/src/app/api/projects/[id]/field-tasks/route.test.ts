// EZD-1420 (S22 Field tasks Permissions "View: View projects. Draft, edit, reorder, delete, publish tasks ...: Edit
// field tasks"; Controls Add task, Task text (EN), drag to reorder, Delete, Publish selected / Publish all, Draft
// tasks with AI; Decisions 2; AC-EZD-1420-1 "AI drafts ... stay hidden from crew until published"; CLAUDE.md rule
// 4). next/headers is mocked and members sign in as in ./[taskId]/route.test.ts; the job runner is not started
// (kick mocked; no live AI). Expected values: the route order (401, 403, 404 for a malformed id or a project out of
// scope, 400 for bad input), crew reads published tasks only, the office reads drafts too; a draft job is queued
// for the project with the project in its payload.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedFieldPack } from '../../../../../../e2e/fixtures/field-pack';
import { holdJobQueueShared } from '../../../../../../test-harness/jobs/queue-lock';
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
import type { FieldTasksList } from '../../../../../lib/field-tasks/office';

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

vi.mock('../../../../../server/jobs/kick', () => ({
  kickJobRunner: () => {},
  runJobsNow: () => {},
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

const url = (path: string) => `http://localhost/api/projects/${path}`;
const send = (method: string, path: string, body?: unknown) =>
  new Request(url(path), {
    method,
    ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
  });
const json = async (res: Response) =>
  res.status === 204 ? {} : ((await res.json()) as Record<string, unknown>);

async function list(id: string) {
  const route = await import('./route');
  const res = await route.GET(send('GET', `${id}/field-tasks`), {
    params: Promise.resolve({ id }),
  });
  return { res, body: (await json(res)) as unknown as FieldTasksList };
}
async function add(id: string, body: unknown) {
  const route = await import('./route');
  const res = await route.POST(send('POST', `${id}/field-tasks`, body), {
    params: Promise.resolve({ id }),
  });
  return { res, body: await json(res) };
}
async function put(id: string, taskId: string, body: unknown) {
  const route = await import('./[taskId]/route');
  const res = await route.PUT(send('PUT', `${id}/field-tasks/${taskId}`, body), {
    params: Promise.resolve({ id, taskId }),
  });
  return { res, body: await json(res) };
}
async function del(id: string, taskId: string) {
  const route = await import('./[taskId]/route');
  const res = await route.DELETE(send('DELETE', `${id}/field-tasks/${taskId}`), {
    params: Promise.resolve({ id, taskId }),
  });
  return { res, body: await json(res) };
}
async function publish(id: string, body: unknown) {
  const route = await import('./publish/route');
  const res = await route.POST(send('POST', `${id}/field-tasks/publish`, body), {
    params: Promise.resolve({ id }),
  });
  return { res, body: await json(res) };
}
async function draft(id: string) {
  const route = await import('./draft/route');
  const res = await route.POST(send('POST', `${id}/field-tasks/draft`), {
    params: Promise.resolve({ id }),
  });
  return { res, body: await json(res) };
}

describe('EZD-1420 field tasks office routes', () => {
  let project = '';
  let projectB = '';
  let room = '';
  let tasks: string[] = [];
  let crew = new Map<string, string>();
  let office = new Map<string, string>();
  let officeB = new Map<string, string>();
  let release: () => Promise<void> = async () => {};

  const member = async (tenant: string, permissions: string[]) => {
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, permissions as never);
    return cookiesFor(m.email);
  };

  beforeAll(async () => {
    release = await holdJobQueueShared();
    const tenantA = await createTenant();
    const tenantB = await createTenant();
    [project] = await createProjects(tenantA, 1);
    [projectB] = await createProjects(tenantB, 1);
    crew = await member(tenantA, ['view_projects', 'check_off_tasks']);
    office = await member(tenantA, ['view_projects', 'edit_field_tasks']);
    officeB = await member(tenantB, ['view_projects', 'edit_field_tasks']);
    const seeded = await seedFieldPack(harnessSql(), {
      tenantId: tenantA,
      projectId: project!,
      rooms: ['Kitchen'],
      tasks: [
        { text: 'Remove upper cabinets', phase: 'Demo', phasePosition: 0, position: 0 },
        {
          text: 'Rough in the sink drain',
          phase: 'Rough-in',
          phasePosition: 1,
          position: 0,
          status: 'draft',
        },
        {
          text: 'Run the range circuit',
          phase: 'Rough-in',
          phasePosition: 1,
          position: 1,
          status: 'draft',
        },
      ],
    });
    room = seeded.rooms[0]!.id;
    tasks = seeded.taskIds;
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
    await release();
  });

  it('GET: crew reads published tasks only; the office reads the drafts too', async () => {
    expect((await list(project)).res.status).toBe(401);
    state.store = new Map(crew);
    const c = await list(project);
    expect(c.res.status).toBe(200);
    expect(c.body.canEdit).toBe(false);
    expect(c.body.tasks.map((t) => t.textEn)).toEqual(['Remove upper cabinets']);
    expect(c.body.lastIssue).not.toBeNull();
    state.store = new Map(office);
    const o = await list(project);
    expect(o.body.canEdit).toBe(true);
    expect(o.body.tasks.map((t) => [t.textEn, t.status])).toEqual([
      ['Remove upper cabinets', 'published'],
      ['Rough in the sink drain', 'draft'],
      ['Run the range circuit', 'draft'],
    ]);
    state.store = new Map(officeB);
    expect((await list(project)).res.status).toBe(404);
    expect((await list('not-a-uuid')).res.status).toBe(404);
  });

  it('POST adds a draft; refusals in order', async () => {
    const body = {
      roomId: room,
      room: 'Kitchen',
      phase: 'Demo',
      phasePosition: 0,
      text: 'Pull the range',
    };
    expect((await add(project, body)).res.status).toBe(401);
    state.store = new Map(crew);
    expect((await add(project, body)).res.status).toBe(403);
    state.store = new Map(officeB);
    expect((await add(project, body)).res.status).toBe(404);
    state.store = new Map(office);
    expect((await add(project, '{')).res.status).toBe(400);
    expect((await add(project, { ...body, text: '  ' })).res.status).toBe(400);
    expect((await add(project, { ...body, text: 'a'.repeat(1001) })).res.status).toBe(400);
    const ok = await add(project, body);
    expect(ok.res.status).toBe(201);
    const [row] = await harnessSql()<{ status: string; position: number }[]>`
      select status, position from public.field_task where id = ${ok.body.id as string}::uuid`;
    expect(row).toEqual({ status: 'draft', position: 1 });
    tasks.push(ok.body.id as string);
  });

  it('PUT edits text, links and place; DELETE removes; refusals in order', async () => {
    const task = tasks[2]!;
    expect((await put(project, task, { text: 'x' })).res.status).toBe(401);
    state.store = new Map(crew);
    expect((await put(project, task, { text: 'x' })).res.status).toBe(403);
    expect((await del(project, task)).res.status).toBe(403);
    state.store = new Map(officeB);
    expect((await put(project, task, { text: 'x' })).res.status).toBe(404);
    expect((await put(projectB, task, { text: 'x' })).body).toMatchObject({
      error: { code: 'task_not_found' },
    });
    state.store = new Map(office);
    expect((await put(project, 'nope', { text: 'x' })).res.status).toBe(404);
    expect((await put(project, task, { text: ' ' })).res.status).toBe(400);
    expect((await put(project, task, { extra: 1 })).res.status).toBe(400);
    const ok = await put(project, task, {
      text: 'Run 50A range circuit',
      linkedObjects: ['r9'],
      position: 0,
    });
    expect(ok.res.status).toBe(200);
    const rough = await harnessSql()<
      { text_en: string; position: number; linked_objects: unknown }[]
    >`
      select text_en, position, linked_objects from public.field_task
      where project_id = ${project}::uuid and phase = 'Rough-in' order by position`;
    expect(rough).toEqual([
      { text_en: 'Run 50A range circuit', position: 0, linked_objects: ['r9'] },
      { text_en: 'Rough in the sink drain', position: 1, linked_objects: [] },
    ]);
    const added = tasks[3]!;
    expect((await del(project, added)).res.status).toBe(204);
    expect((await del(project, added)).body).toMatchObject({ error: { code: 'task_not_found' } });
  });

  it('publish: selected, then all; crew then reads them', async () => {
    expect((await publish(project, {})).res.status).toBe(401);
    state.store = new Map(crew);
    expect((await publish(project, {})).res.status).toBe(403);
    state.store = new Map(office);
    expect((await publish(project, { ids: ['bad'] })).res.status).toBe(400);
    const one = await publish(project, { ids: [tasks[1]!] });
    expect(one.body).toEqual({ published: 1 });
    const all = await publish(project, {});
    expect(all.body).toEqual({ published: 1 });
    state.store = new Map(crew);
    expect((await list(project)).body.tasks.map((t) => t.status)).toEqual([
      'published',
      'published',
      'published',
    ]);
  });

  it('draft: queues the AI draft job for the project', async () => {
    expect((await draft(project)).res.status).toBe(401);
    state.store = new Map(crew);
    expect((await draft(project)).res.status).toBe(403);
    state.store = new Map(officeB);
    expect((await draft(project)).res.status).toBe(404);
    state.store = new Map(office);
    const r = await draft(project);
    expect(r.res.status).toBe(202);
    const [job] = await harnessSql()<
      { kind: string; project_id: string; payload: unknown; status: string }[]
    >`
      select kind, project_id, payload, status from public.job where id = ${r.body.jobId as string}::uuid`;
    expect(job).toEqual({
      kind: 'field_task_draft',
      project_id: project,
      payload: { projectId: project },
      status: 'queued',
    });
    await harnessSql()`delete from public.job where id = ${r.body.jobId as string}::uuid`;
  });
});
