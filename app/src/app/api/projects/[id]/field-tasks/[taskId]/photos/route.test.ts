// EZD-2116 (AC-EZD-2116-1 "a click opens the photo full size through a signed link of limited life"; AC-EZD-2116-3;
// S17 Permissions "View field pack ...: View projects (scoped to assigned projects)"). next/headers is mocked and
// members sign in as in ../route.test.ts. Expected values: the photo pin route's order (no session 401, no View
// projects 403, another company's project 404, a malformed id 404, a draft 404), then the task's two photos oldest
// first as 200 JSON, and ?open=<change id> as a 302 to a signed link of that photo; a change id the task does not
// have 404 photo_not_found.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { seedFieldPack } from '../../../../../../../../e2e/fixtures/field-pack';
import { holdJobQueueSharedForFile } from '../../../../../../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../../../../../../test-harness/rls/fixtures';
import {
  createSessionClient,
  type SessionCookieJar,
} from '../../../../../../../server/auth/supabase-server';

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

async function get(id: string, taskId: string, open?: string) {
  const route = await import('./route');
  const q = open === undefined ? '' : `?open=${open}`;
  const req = new Request(`http://localhost/api/projects/${id}/field-tasks/${taskId}/photos${q}`);
  return route.GET(req, { params: Promise.resolve({ id, taskId }) });
}

// Writing field_task queues a translation job (private.field_task_translation), so the file holds the job-queue lock.
holdJobQueueSharedForFile();

describe('EZD-2116 field task photos route', () => {
  let tenantA = '';
  let project = '';
  let task = '';
  let draft = '';
  const changes = [crypto.randomUUID(), crypto.randomUUID()];
  const paths: string[] = [];
  let viewer: Map<string, string>;
  let noView: Map<string, string>;
  let otherCompany: Map<string, string>;

  const member = async (tenant: string, permissions: string[]) => {
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, permissions as never);
    return cookiesFor(m.email);
  };

  beforeAll(async () => {
    tenantA = await createTenant();
    const tenantB = await createTenant();
    [project] = await createProjects(tenantA, 1);
    viewer = await member(tenantA, ['view_projects']);
    noView = await member(tenantA, []);
    otherCompany = await member(tenantB, ['view_projects']);
    const seeded = await seedFieldPack(harnessSql(), {
      tenantId: tenantA,
      projectId: project!,
      rooms: ['Kitchen'],
      tasks: [
        { text: 'Remove upper cabinets', phase: 'Demo', phasePosition: 0, position: 0 },
        { text: 'A draft', phase: 'Demo', phasePosition: 0, position: 1, status: 'draft' },
      ],
    });
    [task, draft] = seeded.taskIds as [string, string];
    // Two photos as the task_photo trigger stores them (20261126120000_field_task_actions.sql).
    for (const [i, c] of changes.entries()) {
      const path = `${tenantA}/${project}/field-photos/${c}.jpg`;
      paths.push(path);
      const up = await adminDb()
        .storage.from('media')
        .upload(path, new Blob([new Uint8Array(400 + i).fill(1) as BlobPart], { type: 'image/jpeg' }), {
          contentType: 'image/jpeg',
        });
      if (up.error) throw up.error;
      await harnessSql()`
        update public.field_task
        set photos = photos || jsonb_build_array(jsonb_build_object('path', ${path}::text, 'changeId', ${c}::text,
          'at', ${new Date(Date.UTC(2026, 11, 14, 9, i)).toISOString()}::text))
        where id = ${task}::uuid`;
    }
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    try {
      await adminDb().storage.from('media').remove(paths);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  it('refusals in order', async () => {
    expect((await get(project, task)).status).toBe(401);
    state.store = new Map(noView);
    expect((await get(project, task)).status).toBe(403);
    state.store = new Map(otherCompany);
    const foreign = await get(project, task);
    expect(foreign.status).toBe(404);
    expect((await get(project, task, changes[0])).status).toBe(404);
    state.store = new Map(viewer);
    expect((await get('not-a-uuid', task)).status).toBe(404);
    expect((await get(project, 'not-a-uuid')).status).toBe(404);
    const d = await get(project, draft);
    expect(d.status).toBe(404);
    expect(await d.json()).toMatchObject({ error: { code: 'task_not_found' } });
    const missing = await get(project, task, crypto.randomUUID());
    expect(missing.status).toBe(404);
    expect(await missing.json()).toMatchObject({
      error: { code: 'photo_not_found', message_key: 'error.file_not_found' },
    });
    expect((await get(project, task, 'nope')).status).toBe(404);
  });

  it('AC-EZD-2116-1 lists the two photos with signed links, and ?open redirects to a signed link', async () => {
    state.store = new Map(viewer);
    const res = await get(project, task);
    expect(res.status).toBe(200);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const body = (await res.json()) as { photos: { changeId: string; url: string }[] };
    expect(body.photos.map((p) => p.changeId)).toEqual(changes);
    expect(body.photos[0]!.url).toContain(`field-photos/${changes[0]}.jpg?token=`);
    const open = await get(project, task, changes[1]);
    expect(open.status).toBe(302);
    const location = open.headers.get('Location')!;
    expect(location).toContain(`field-photos/${changes[1]}.jpg?token=`);
    const file = await fetch(location);
    expect(file.status).toBe(200);
    expect((await file.arrayBuffer()).byteLength).toBe(401);
  });
});
