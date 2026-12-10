// EZD-1206 (vault/build/assumptions/EZD-1206.md Settled "The 3D layout snapshot per option", "Option status Sent with
// no lock and a frozen version"; route order as EZD-111's D-Route order): POST option-snapshots and GET design-options.
// Expected: 401 signed out; 403 `error.not_authorized` without Send to client (snapshots) or View projects (status);
// 404 `project_not_found` for a malformed id and for a project out of a listed member's scope; 400 `invalid_input` for
// a body that is not two JPEGs per letter (a missing 400 px file, a PNG, a field D-1600, an empty form); then 201
// `{ uploadId }` with both files in media/<tenant>/<project>/option-snapshots/<uploadId>/, and 200 `{ sent: [] }` for
// a project never sent. Same sign-in and mocks as ../send-composer/route.test.ts.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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

const state = vi.hoisted(() => ({ store: new Map<string, string>() }));

// EZD-2032: a set send queues the client sheet images job; outside a request there is no after() to start the runner.
vi.mock('../../../../../server/jobs/kick', () => ({ kickJobRunner: () => {} }));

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

const FORBIDDEN = { error: { code: 'permission_denied', message_key: 'error.not_authorized' } };
const NOT_FOUND = { error: { code: 'project_not_found', message_key: 'error.project_not_found' } };
const INVALID = { error: { code: 'invalid_input', message_key: 'error.invalid_input' } };

async function read(res: Response): Promise<unknown> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}



// A JPEG's start of image marker and a few bytes; a PNG's signature.
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function form(files: Record<string, Uint8Array<ArrayBuffer>>): FormData {
  const f = new FormData();
  for (const [name, bytes] of Object.entries(files)) f.append(name, new Blob([bytes], { type: 'image/jpeg' }), `${name}.jpg`);
  return f;
}

async function upload(id: string, body: FormData | string): Promise<{ res: Response; json: unknown }> {
  const { POST } = await import('./route');
  const res = await POST(
    new Request(`http://localhost/api/projects/${id}/option-snapshots`, { method: 'POST', body }),
    { params: Promise.resolve({ id }) },
  );
  return { res, json: await read(res) };
}

async function status(id: string): Promise<{ res: Response; json: unknown }> {
  const { GET } = await import('../design-options/route');
  const res = await GET(new Request(`http://localhost/api/projects/${id}/design-options`), {
    params: Promise.resolve({ id }),
  });
  return { res, json: await read(res) };
}

const use = (cookies: Map<string, string> | null) => {
  state.store = new Map(cookies ?? []);
};

const PAIR = { 'A-1600': JPEG, 'A-400': JPEG };

describe('EZD-1206 option snapshot and status routes', () => {
  let tenant = '';
  let project = '';
  let other = '';
  let senderCookies: Map<string, string>;
  let plainCookies: Map<string, string>;
  let listedCookies: Map<string, string>;

  beforeAll(async () => {
    tenant = await createTenant();
    [project, other] = await createProjects(tenant, 2);
    const sender = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, sender.membershipId, ['view_projects', 'send_to_client']);
    const plain = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, plain.membershipId, ['view_projects', 'edit_model']);
    const listed = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
    await setPermissions(tenant, listed.membershipId, ['view_projects', 'send_to_client']);
    senderCookies = await cookiesFor(sender.email);
    plainCookies = await cookiesFor(plain.email);
    listedCookies = await cookiesFor(listed.email);
  }, 180000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('refuses in order: signed out, no Send to client, malformed id, out of scope, bad body', async () => {
    use(null);
    expect((await upload(project, form(PAIR))).res.status).toBe(401);
    expect((await status(project)).res.status).toBe(401);
    use(plainCookies);
    expect(await upload(project, form(PAIR))).toMatchObject({ res: { status: 403 }, json: FORBIDDEN });
    use(senderCookies);
    expect((await upload('nope', form(PAIR))).json).toEqual(NOT_FOUND);
    expect((await status('nope')).json).toEqual(NOT_FOUND);
    use(listedCookies);
    expect((await upload(other, form(PAIR))).res.status).toBe(404);
    expect((await status(other)).res.status).toBe(404);
    use(senderCookies);
    for (const bad of [
      'not a form',
      form({}),
      form({ 'A-1600': JPEG }),
      form({ 'A-1600': JPEG, 'A-400': PNG }),
      form({ 'D-1600': JPEG, 'D-400': JPEG }),
      form({ 'A-1600': JPEG, 'A-400': JPEG, 'B-400': JPEG }),
    ]) {
      expect((await upload(project, bad)).json).toEqual(INVALID);
    }
  });

  it('uploads both files of each letter under a new upload id; the status of a never-sent project is empty', async () => {
    use(senderCookies);
    const r = await upload(project, form({ 'A-1600': JPEG, 'A-400': JPEG, 'B-1600': JPEG, 'B-400': JPEG }));
    expect(r.res.status).toBe(201);
    const uploadId = (r.json as { uploadId: string }).uploadId;
    expect(uploadId).toMatch(/^[0-9a-f-]{36}$/);
    const files = await harnessSql()<{ name: string }[]>`
      select name from storage.objects where bucket_id = 'media'
        and name like ${`${tenant}/${project}/option-snapshots/${uploadId}/%`} order by name`;
    expect(files.map((f) => f.name.slice(f.name.lastIndexOf('/') + 1))).toEqual([
      'A-1600.jpg',
      'A-400.jpg',
      'B-1600.jpg',
      'B-400.jpg',
    ]);
    expect(await status(project)).toMatchObject({ res: { status: 200 }, json: { sent: [] } });
    use(plainCookies);
    expect((await status(project)).res.status).toBe(200);
  });
});
