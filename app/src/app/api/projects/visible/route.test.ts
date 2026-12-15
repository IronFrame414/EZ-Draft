// EZD-2121 (S01 States "Offline: show cached projects that were opened on this device"; AC-EZD-2121-3): GET
// /api/projects/visible. next/headers is mocked and members sign in as in lock-holders/route.test.ts. Expected
// values: the route's order (401 without a session, 403 without View projects, 400 invalid_input for missing or
// malformed ids), `Cache-Control: no-store`, then of the given ids only those the member can see (RLS: the company
// and a listed member's scope); a project the member loses access to is no longer answered, and no other company's
// project ever is.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  noviewMember,
  ownerMember,
  seedFixtureH,
  listedViewer,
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
  const res = await mod.GET(new Request(`http://localhost/api/projects/visible${query}`));
  return { res, json: await res.json() };
}

describe('EZD-2121 GET /api/projects/visible', () => {
  let A: Record<HKey, string>;
  let B: Record<HKey, string>;
  let scoped: Member;
  let owner: Map<string, string>;
  let scopedJar: Map<string, string>;
  let noview: Map<string, string>;
  let outsider: Map<string, string>;

  beforeAll(async () => {
    const tenantA = await createTenant();
    const tenantB = await createTenant();
    A = await seedFixtureH(tenantA);
    B = await seedFixtureH(tenantB);
    scoped = await listedViewer(tenantA, [A.kitchen, A.hall]);
    owner = await cookiesFor((await ownerMember(tenantA)).email);
    scopedJar = await cookiesFor(scoped.email);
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

  it('401 without a session, 403 without View projects, 400 for missing or malformed ids', async () => {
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

    const tooMany = Array.from({ length: 501 }, () => A.kitchen).join(',');
    for (const q of ['', '?ids=', `?ids=${A.kitchen},x`, `?ids=${tooMany}`]) {
      state.store = new Map(owner);
      const c = await call(q);
      all.push(c.res);
      expect(c.res.status).toBe(400);
      expect(c.json).toEqual(INVALID);
    }
    for (const r of all) expect(r.headers.get('cache-control') ?? '').toContain('no-store');
  });

  it('AC-EZD-2121-3: only the given projects the member can see; a lost project is no longer answered', async () => {
    state.store = new Map(owner);
    const a = await call(`?ids=${A.kitchen},${A.hall},${B.kitchen}`);
    expect(a.res.status).toBe(200);
    expect(a.res.headers.get('cache-control') ?? '').toContain('no-store');
    expect(a.json).toEqual({ ids: [A.kitchen, A.hall].sort() });

    state.store = new Map(scopedJar);
    const before = await call(`?ids=${A.kitchen},${A.hall},${A.primary}`);
    expect(before.json).toEqual({ ids: [A.kitchen, A.hall].sort() });
    // The member is taken off the hall project (which ends their session), then signs in again.
    await harnessSql()`
      delete from public.membership_project
      where membership_id = ${scoped.membershipId}::uuid and project_id = ${A.hall}::uuid`;
    state.store = new Map(await cookiesFor(scoped.email));
    const after = await call(`?ids=${A.kitchen},${A.hall}`);
    expect(after.json).toEqual({ ids: [A.kitchen] });
  });

  it("AC-EZD-2121-3: another company's member gets none of this company's projects", async () => {
    state.store = new Map(outsider);
    const a = await call(`?ids=${A.kitchen},${B.kitchen}`);
    expect(a.res.status).toBe(200);
    expect(a.json).toEqual({ ids: [B.kitchen] });
  });
});
