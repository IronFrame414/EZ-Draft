// EZD-3038a route (AC-EZD-3038a-1, -2). Same sign-in and mocks as ../checkpoints/route.test.ts. Expected values:
// decision row 2 (Josh, 2026-12-19) as the ticket states it (set freezes a version labelled Original layout and
// points the project at it; reopen keeps the pointer; Edit model required) and the checkpoints route's error
// mapping (401, 403 `error.not_authorized`, 404 `project_not_found`).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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

const NOT_SIGNED_IN = { error: { code: 'not_signed_in', message_key: 'error.not_signed_in' } };
const FORBIDDEN = { error: { code: 'permission_denied', message_key: 'error.not_authorized' } };
const NOT_FOUND = { error: { code: 'project_not_found', message_key: 'error.project_not_found' } };
const STATE_SET = {
  error: { code: 'original_layout_set', message_key: 'error.original_layout_set' },
};

async function call(id: string, body?: unknown): Promise<{ res: Response; json: unknown }> {
  const route = await import('./route');
  const url = `http://localhost/api/projects/${id}/original-layout`;
  const ctx = { params: Promise.resolve({ id }) };
  const res =
    body === undefined
      ? await route.GET(new Request(url), ctx)
      : await route.POST(
          new Request(url, {
            method: 'POST',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify(body),
          }),
          ctx,
        );
  const text = await res.text();
  let json: unknown = text;
  try {
    json = JSON.parse(text);
  } catch {
    /* keep the text */
  }
  return { res, json };
}

describe('EZD-3038a Original layout route', () => {
  let tenant = '';
  let project = '';
  let editorCookies: Map<string, string>;
  let plainCookies: Map<string, string>;

  beforeAll(async () => {
    tenant = await createTenant();
    [project] = await createProjects(tenant, 1);
    const editor = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, editor.membershipId, ['view_projects', 'edit_model']);
    const plain = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, plain.membershipId, ['view_projects']);
    editorCookies = await cookiesFor(editor.email);
    plainCookies = await cookiesFor(plain.email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('R1 refuses no session, no Edit model, a bad id and a bad body; sets, refuses a second set, reopens and sets again', async () => {
    const labels = async () =>
      (
        await harnessSql()<{ id: string; label: string | null }[]>`
          select id, label from public.model_version where project_id = ${project}::uuid
          order by created_at, id`
      ).map((r) => r.label);

    state.store = new Map();
    const a = await call(project, { action: 'set' });
    expect(a.res.status).toBe(401);
    expect(a.json).toEqual(NOT_SIGNED_IN);

    state.store = new Map(plainCookies);
    const b = await call(project, { action: 'set' });
    expect(b.res.status).toBe(403);
    expect(b.json).toEqual(FORBIDDEN);
    const b2 = await call(project, { action: 'reopen' });
    expect(b2.res.status).toBe(403);
    const view = await call(project);
    expect(view.res.status).toBe(200);
    expect(view.json).toEqual({ originalLayout: { versionId: null, reopened: false } });

    state.store = new Map(editorCookies);
    const c = await call('nope', { action: 'set' });
    expect(c.res.status).toBe(404);
    expect(c.json).toEqual(NOT_FOUND);
    const bad = await call(project, { action: 'freeze' });
    expect(bad.res.status).toBe(400);
    expect(await labels()).toEqual([]);

    const set = await call(project, { action: 'set' });
    expect(set.res.status).toBe(200);
    const v1 = (set.json as { originalLayout: { versionId: string } }).originalLayout.versionId;
    expect(set.json).toEqual({ originalLayout: { versionId: v1, reopened: false } });
    expect(await labels()).toEqual(['Original layout']);

    const again = await call(project, { action: 'set' });
    expect(again.res.status).toBe(409);
    expect(again.json).toEqual(STATE_SET);

    const reopen = await call(project, { action: 'reopen' });
    expect(reopen.res.status).toBe(200);
    expect(reopen.json).toEqual({ originalLayout: { versionId: v1, reopened: true } });
    const read = await call(project);
    expect(read.json).toEqual({ originalLayout: { versionId: v1, reopened: true } });

    const second = await call(project, { action: 'set' });
    expect(second.res.status).toBe(200);
    const v2 = (second.json as { originalLayout: { versionId: string } }).originalLayout.versionId;
    expect(v2).not.toBe(v1);
    expect(await labels()).toEqual(['Original layout', 'Original layout']);
    const [p] = await harnessSql()<{ original_version_id: string }[]>`
      select original_version_id from public.project where id = ${project}::uuid`;
    expect(p.original_version_id).toBe(v2);
  }, 120000);
});
