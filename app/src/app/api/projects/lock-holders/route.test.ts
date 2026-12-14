// EZD-2148 (Q-0934; AC-EZD-2148-2, -3): GET /api/projects/lock-holders. next/headers is mocked and members sign in
// as in route-search.test.ts. Expected values: the route's order (401 without a session, 403 without View
// projects, 400 invalid_input for malformed ids, then the holders), `Cache-Control: no-store`, the initials rule
// (EZD-103a; "Dana Reyes" is "DR"), other members' locks only, never an email, never another company's holder.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  noviewMember,
  ownerMember,
  seedFixtureH,
  viewerMember,
  type HKey,
} from '../../../../../test-harness/projects-search-fixture';
import {
  adminDb,
  cleanup,
  closeHarness,
  createTenant,
  harnessSql,
  type Member,
} from '../../../../../test-harness/rls/fixtures';
import {
  createSessionClient,
  type SessionCookieJar,
} from '../../../../server/auth/supabase-server';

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
const INVALID = { error: { code: 'invalid_input', message_key: 'error.invalid_input' } };

async function call(query: string): Promise<{ res: Response; json: unknown }> {
  const mod = await import('./route');
  const res = await mod.GET(new Request(`http://localhost/api/projects/lock-holders${query}`));
  return { res, json: await res.json() };
}

describe('EZD-2148 GET /api/projects/lock-holders', () => {
  let A: Record<HKey, string>;
  let B: Record<HKey, string>;
  let editor: Member;
  let owner: Map<string, string>;
  let editorJar: Map<string, string>;
  let noview: Map<string, string>;
  let outsider: Map<string, string>;

  beforeAll(async () => {
    const tenantA = await createTenant();
    const tenantB = await createTenant();
    A = await seedFixtureH(tenantA);
    B = await seedFixtureH(tenantB);
    editor = await viewerMember(tenantA);
    const otherEditor = await viewerMember(tenantB);
    const sql = harnessSql();
    await sql`update public.app_user set name = 'Dana Reyes' where id = ${editor.appUserId}::uuid`;
    await sql`update public.app_user set name = 'Olive Other' where id = ${otherEditor.appUserId}::uuid`;
    await sql`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, since)
      values (${A.kitchen}::uuid, ${tenantA}::uuid, ${editor.appUserId}::uuid, now()),
        (${B.kitchen}::uuid, ${tenantB}::uuid, ${otherEditor.appUserId}::uuid, now())`;
    owner = await cookiesFor((await ownerMember(tenantA)).email);
    editorJar = await cookiesFor(editor.email);
    noview = await cookiesFor((await noviewMember(tenantA)).email);
    outsider = await cookiesFor((await ownerMember(tenantB)).email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('401 without a session, 403 without View projects, 400 for malformed ids', async () => {
    const all: Response[] = [];
    state.store = new Map();
    const a = await call(`?ids=${A.kitchen}`);
    all.push(a.res);
    expect(a.res.status).toBe(401);
    expect(a.json).toEqual(NOT_SIGNED_IN);

    state.store = new Map(noview);
    const b = await call(`?ids=${A.kitchen}`);
    all.push(b.res);
    expect(b.res.status).toBe(403);

    for (const q of ['', '?ids=', `?ids=${A.kitchen},x`]) {
      state.store = new Map(owner);
      const c = await call(q);
      all.push(c.res);
      expect(c.res.status).toBe(400);
      expect(c.json).toEqual(INVALID);
    }
    for (const r of all) expect(r.headers.get('cache-control') ?? '').toContain('no-store');
  });

  it("AC-EZD-2148-2: another member's lock by project id, with name and initials, never the email", async () => {
    state.store = new Map(owner);
    const a = await call(`?ids=${A.kitchen},${A.hall},${B.kitchen}`);
    expect(a.res.status).toBe(200);
    expect(a.res.headers.get('cache-control') ?? '').toContain('no-store');
    expect(a.json).toEqual({ holders: { [A.kitchen]: { name: 'Dana Reyes', initials: 'DR' } } });
    expect(JSON.stringify(a.json)).not.toContain(editor.email);

    state.store = new Map(editorJar);
    const own = await call(`?ids=${A.kitchen}`);
    expect(own.json).toEqual({ holders: {} });
  });

  it("AC-EZD-2148-3: another company's member reads none of this company's holders", async () => {
    state.store = new Map(outsider);
    const a = await call(`?ids=${A.kitchen}`);
    expect(a.res.status).toBe(200);
    expect(a.json).toEqual({ holders: {} });
  });
});
