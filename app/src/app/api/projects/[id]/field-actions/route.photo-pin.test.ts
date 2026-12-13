// EZD-1410 (AC-EZD-1410-1 "A pin placed offline syncs with its photo"; S17 Tab: Photo "Hidden without Photo notes";
// Photo pin "Tap opens photo + note"; Events "field_photo.added (new)"; Permissions "View field pack, all tabs: View
// projects"). Members sign in as in route.measure.test.ts. Expected values come from the action sent: the pin at
// (30, 18) model inches with its note; the photo stored at <tenant>/<project>/field-photos/<action id>.jpg (EZD-1402).
// The route order (server/outbox/field-action-route.ts) answers 403 without Photo notes and 400 for ops that are not a
// pin; a recorded pin answers synced, a resend duplicate, and field_photo.added is logged once. The pin's photo opens
// through GET field-pins/<pin>/photo (302 to a signed link) for a member who sees the project, 404 for anyone else.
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
import { uploadFile, type SignedUpload } from '../../../../../lib/storage/upload';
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

async function getPhoto(id: string, pinId: string, membership: string) {
  const route = await import('../field-pins/[pinId]/photo/route');
  const req = new Request(`http://localhost/api/projects/${id}/field-pins/${pinId}/photo`, {
    headers: { 'x-ezdraft-membership': membership },
  });
  return route.GET(req, { params: Promise.resolve({ id, pinId }) });
}

type Who = { cookies: Map<string, string>; membershipId: string; appUserId: string };

describe('EZD-1410 photo_pin field action and pin photo', () => {
  let tenantA = '';
  let project = '';
  let issueId = '';
  let roomId = '';
  let crew: Who;
  let viewer: Who;
  let crewB: Who;
  const uploaded: string[] = [];

  const member = async (tenant: string, permissions: string[], listed: string[]) => {
    const m = await createMember({ tenantId: tenant, scope: 'listed', listed });
    await setPermissions(tenant, m.membershipId, permissions as never);
    return { cookies: await cookiesFor(m.email), membershipId: m.membershipId, appUserId: m.appUserId };
  };

  const CREW = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'];

  beforeAll(async () => {
    tenantA = await createTenant();
    const tenantB = await createTenant();
    [project] = (await createProjects(tenantA, 1)) as [string];
    const [projectB] = (await createProjects(tenantB, 1)) as [string];
    const seeded = await seedFieldPack(harnessSql(), { tenantId: tenantA, projectId: project });
    issueId = seeded.issueId;
    roomId = seeded.rooms[0]!.id;
    crew = await member(tenantA, CREW, [project]);
    viewer = await member(tenantA, ['view_projects'], [project]);
    crewB = await member(tenantB, CREW, [projectB]);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    try {
      if (uploaded.length > 0) await adminDb().storage.from('media').remove(uploaded);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  const ops = () => ({ issueId, roomId, xy: { x: 30, y: 18 }, note: 'Outlet behind the fridge' });
  const pin = (over: Record<string, unknown> = {}) => action({ kind: 'photo_pin', ops: ops(), photo: 'jpg', ...over });

  const logged = async (name: string) =>
    (
      await harnessSql()<{ details: Record<string, unknown> }[]>`
        select details from public.event_log where tenant_id = ${tenantA}::uuid and action = ${name}`
    ).map((r) => r.details);

  // The phone's order (field-sync.ts): sign the upload, store the photo, then record.
  async function storePhoto(id: string, who: Who) {
    state.store = new Map(who.cookies);
    const start = await call(project, { id, kind: 'photo_pin', photo: 'jpg' }, who.membershipId, '/photo');
    expect(start.res.status).toBe(200);
    const upload = start.body.upload as SignedUpload | null;
    if (upload === null) throw new Error('no upload');
    uploaded.push(upload.path);
    await uploadFile(upload, new Blob([new Uint8Array(1500).fill(0xff) as BlobPart]), { contentType: 'image/jpeg' });
    return upload.path;
  }

  it('Photo notes is needed; ops that are not a pin are 400', async () => {
    state.store = new Map(viewer.cookies);
    expect((await call(project, pin(), viewer.membershipId)).res.status).toBe(403);
    state.store = new Map(crewB.cookies);
    expect((await call(project, pin(), crewB.membershipId)).res.status).toBe(404);
    state.store = new Map(crew.cookies);
    for (const bad of [
      {},
      { ...ops(), xy: { x: 1 } },
      { ...ops(), issueId: 'x' },
      { ...ops(), note: '' },
      { ...ops(), more: 1 },
      { x: 0.5, y: 0.5 },
    ]) {
      expect((await call(project, pin({ ops: bad }), crew.membershipId)).res.status).toBe(400);
    }
    expect(await logged('field_photo.added')).toEqual([]);
  });

  it('AC-EZD-1410-1 a pin syncs with its photo, logs field_photo.added once, and its photo opens', async () => {
    const a = pin();
    const path = await storePhoto(a.id, crew);
    state.store = new Map(crew.cookies);
    const first = await call(project, a, crew.membershipId);
    expect(first.res.status).toBe(200);
    expect(first.body.status).toBe('synced');
    expect((await call(project, a, crew.membershipId)).body.status).toBe('duplicate');

    const rows = await harnessSql()<{ id: string; kind: string; photo_path: string; note: string }[]>`
      select id, kind, photo_path, note from public.field_pin where change_id = ${a.id}::uuid`;
    expect(rows).toEqual([{ id: expect.any(String), kind: 'note', photo_path: path, note: 'Outlet behind the fridge' }]);
    expect(path).toBe(`${tenantA}/${project}/field-photos/${a.id}.jpg`);
    expect(await logged('field_photo.added')).toEqual([
      expect.objectContaining({
        projectId: project,
        pinId: rows[0]!.id,
        changeId: a.id,
        roomId,
        xy: { x: 30, y: 18 },
        photo: path,
        note: 'Outlet behind the fridge',
        by: crew.appUserId,
      }),
    ]);

    // A member who sees the project opens the photo: a redirect to a short signed link of the stored file.
    state.store = new Map(viewer.cookies);
    const res = await getPhoto(project, rows[0]!.id, viewer.membershipId);
    expect(res.status).toBe(302);
    expect(res.headers.get('Cache-Control')).toBe('no-store');
    const link = res.headers.get('Location') ?? '';
    expect(link).toContain(`field-photos/${a.id}.jpg`);
    expect((await (await fetch(link)).arrayBuffer()).byteLength).toBe(1500);

    // Another company's member: the project is not theirs (404); a pin id that is not an id is 404 too.
    state.store = new Map(crewB.cookies);
    expect((await getPhoto(project, rows[0]!.id, crewB.membershipId)).status).toBe(404);
    state.store = new Map(viewer.cookies);
    const bad = await getPhoto(project, 'x', viewer.membershipId);
    expect(bad.status).toBe(404);
    expect(await bad.json()).toMatchObject({ error: { code: 'pin_not_found' } });
    expect((await getPhoto(project, crypto.randomUUID(), viewer.membershipId)).status).toBe(404);
  });
});
