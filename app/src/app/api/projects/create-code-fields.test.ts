// EZD-620 (vault/build/assumptions/EZD-620.md Settled row 5): POST /api/projects with the wizard's code fields. Same
// sign-in and mocks as create-property-record.test.ts. Expected values: Settled row 5 (code fields are set with Edit
// model): a member with Create projects alone gets 403 and no project is made; with Edit model too the project is
// made (201) with the fields stored.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setPermissions } from '../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
} from '../../../../test-harness/rls/fixtures';
import { createSessionClient, type SessionCookieJar } from '../../../server/auth/supabase-server';

vi.mock('../../../server/events', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../server/events')>();
  const inner = actual.createEmitter({ sinks: [] }).emit;
  return { ...actual, emit: vi.fn((...args: Parameters<typeof inner>) => inner(...args)) };
});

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

async function jsonOf(res: Response): Promise<unknown> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function post(raw: string): Promise<{ res: Response; json: unknown }> {
  const { POST } = await import('./route');
  const res = await POST(
    new Request('http://localhost/api/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: raw,
    }),
  );
  return { res, json: await jsonOf(res) };
}

const CODE = { county: 'Palm Beach', year_built: 1985, sewer_or_septic: 'septic' };

describe('EZD-620 POST /api/projects with code fields', () => {
  let tenant = '';
  let editorCookies: Map<string, string>;
  let creatorCookies: Map<string, string>;

  const projects = async () =>
    (await harnessSql()`select id, code_fields from public.project where tenant_id = ${tenant}::uuid`) as {
      id: string;
      code_fields: Record<string, unknown>;
    }[];
  const body = (extra: Record<string, unknown>) =>
    JSON.stringify({
      name: 'Kitchen remodel',
      address: '336 Golfview Rd',
      type: 'kitchen',
      customerId: null,
      scopeOfWork: '',
      ...extra,
    });

  beforeAll(async () => {
    tenant = await createTenant();
    const editor = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, editor.membershipId, [
      'view_projects',
      'create_projects',
      'edit_model',
    ]);
    const creator = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, creator.membershipId, ['view_projects', 'create_projects']);
    editorCookies = await cookiesFor(editor.email);
    creatorCookies = await cookiesFor(creator.email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('Create projects alone: 403 and no project made', async () => {
    state.store = new Map(creatorCookies);
    const r = await post(body({ codeFields: CODE }));
    expect(r.res.status).toBe(403);
    expect(r.json).toEqual({
      error: { code: 'permission_denied', message_key: 'error.not_authorized' },
    });
    expect(await projects()).toEqual([]);
  }, 120000);

  it('Create projects and Edit model: the project is made with its code fields', async () => {
    state.store = new Map(editorCookies);
    const r = await post(body({ codeFields: CODE }));
    expect(r.res.status).toBe(201);
    const id = (r.json as { project: { id: string } }).project.id;
    const rows = await projects();
    expect(rows.map((p) => p.id)).toEqual([id]);
    expect(rows[0].code_fields).toEqual(CODE);
  }, 120000);
});
