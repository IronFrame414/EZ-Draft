// EZD-1617 (S15e Decision 3 "The edge profile library ... is managed here"; Permissions "Manage users and settings for
// this section"; Events emitted "catalog.settings_updated"; vault/build/assumptions/EZD-1617.md Settled "Edge profile
// library": "Custom profile" adds Name, Thickness and Radius, drawn as a simple section; "Replace drawing" uploads an
// SVG cleaned by the company-logo sanitiser; a custom profile offered on any top cannot be removed; the six standard
// profiles are fixed). POST /api/edge-profiles and PATCH, DELETE /api/edge-profiles/[id]. Same sign-in and mocks as
// ../route.test.ts and ../../settings/catalog/route.test.ts. Expected drawing: a 5/8" radius on a 1 1/4" slab is half
// the 20-unit slab height (customSectionSvg).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setPermissions } from '../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../../../test-harness/rls/fixtures';
import {
  createSessionClient,
  type SessionCookieJar,
} from '../../../../server/auth/supabase-server';
import { emit } from '../../../../server/events';

vi.mock('../../../../server/events', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../server/events')>();
  const inner = actual.createEmitter({ sinks: [] }).emit;
  return { ...actual, emit: vi.fn((...args: Parameters<typeof inner>) => inner(...args)) };
});
const emitMock = vi.mocked(emit);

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

async function json(res: Response): Promise<unknown> {
  const text = await res.text();
  if (text === '') return null;
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

const send = (method: string, body: unknown) =>
  new Request('http://localhost/api/edge-profiles', {
    method,
    headers: { 'content-type': 'application/json' },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

async function post(body: unknown) {
  const { POST } = await import('../route');
  const res = await POST(send('POST', body));
  return { res, json: await json(res) };
}
async function patch(id: string, body: unknown) {
  const { PATCH } = await import('./route');
  const res = await PATCH(send('PATCH', body), { params: Promise.resolve({ id }) });
  return { res, json: await json(res) };
}
async function del(id: string) {
  const { DELETE } = await import('./route');
  const res = await DELETE(new Request('http://localhost/api/edge-profiles/x', { method: 'DELETE' }), {
    params: Promise.resolve({ id }),
  });
  return { res, json: await json(res) };
}

type Profile = { id: string; key: string; name: string; sectionSvg: string; custom: boolean; thickness: number | null; radius: number | null };
const profileOf = (j: unknown) => (j as { profile: Profile }).profile;
const HALF = 'd="M0 10 H50 A10 10 0 0 1 60 20 V30 H0 Z"';

describe('EZD-1617 edge profile library writes (routes)', () => {
  let tenant = '';
  let project = '';
  let ownerCookies: Map<string, string>;
  let viewerCookies: Map<string, string>;
  let otherCookies: Map<string, string>;
  let added: Profile;

  beforeAll(async () => {
    tenant = await createTenant();
    [project] = (await createProjects(tenant, 1)) as [string];
    const owner = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, owner.membershipId, ['settings_catalog', 'view_projects']);
    const viewer = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, viewer.membershipId, ['view_projects']);
    const otherTenant = await createTenant();
    const other = await createMember({ tenantId: otherTenant, scope: 'all' });
    await setPermissions(otherTenant, other.membershipId, ['settings_catalog', 'view_projects']);
    ownerCookies = await cookiesFor(owner.email);
    viewerCookies = await cookiesFor(viewer.email);
    otherCookies = await cookiesFor(other.email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    emitMock.mockClear();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('POST: 401, 403 without settings_catalog, 400 for a bad body; 201 adds a drawn custom profile', async () => {
    expect((await post({ name: 'A', thickness: 1, radius: 0 })).res.status).toBe(401);
    state.store = new Map(viewerCookies);
    expect((await post({ name: 'A', thickness: 1, radius: 0 })).res.status).toBe(403);
    state.store = new Map(ownerCookies);
    for (const bad of ['{', { name: 'A' }, { name: '', thickness: 1, radius: 0 }, { name: 'A', thickness: 0, radius: 0 }]) {
      expect((await post(bad)).res.status, JSON.stringify(bad)).toBe(400);
    }
    expect(emitMock).not.toHaveBeenCalled();

    const r = await post({ name: 'Hendricks island', thickness: 1.25, radius: 0.625 });
    expect(r.res.status).toBe(201);
    expect(r.res.headers.get('cache-control')).toBe('no-store');
    added = profileOf(r.json);
    expect(added).toMatchObject({ name: 'Hendricks island', custom: true, thickness: 1.25, radius: 0.625 });
    expect(added.sectionSvg).toContain(HALF);
    expect(emitMock).toHaveBeenCalledTimes(1);
    expect(emitMock.mock.calls[0]?.[0]).toBe('catalog.settings_updated');
    expect(emitMock.mock.calls[0]?.[1]).toEqual({ section: 'catalog', parts: ['edge_profiles'] });
    expect(emitMock.mock.calls[0]?.[2]).toMatchObject({ tenantId: tenant });

    const taken = await post({ name: 'HENDRICKS ISLAND', thickness: 1, radius: 0 });
    expect(taken.res.status).toBe(409);
    expect(taken.json).toMatchObject({ error: { code: 'name_taken' } });
  });

  it('PATCH: renames, redraws from a new radius, and takes a cleaned SVG drawing', async () => {
    state.store = new Map(ownerCookies);
    const renamed = await patch(added.id, { name: 'Island bullnose', radius: 1.25 });
    expect(renamed.res.status).toBe(200);
    expect(profileOf(renamed.json)).toMatchObject({ name: 'Island bullnose', thickness: 1.25, radius: 1.25 });
    expect(profileOf(renamed.json).sectionSvg).toContain('d="M0 10 H40 A20 20 0 0 1 60 30 V30 H0 Z"');

    // The company-logo cleaner refuses a drawing with a script or an event handler; a plain one is kept.
    const unsafe = await patch(added.id, {
      sectionSvg:
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40"><script>alert(1)</script><path d="M0 10 H60 V30 H0 Z"/></svg>',
    });
    expect(unsafe.res.status).toBe(400);
    expect(unsafe.json).toMatchObject({ error: { code: 'drawing_unreadable' } });
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 40"><path d="M0 10 H60 V30 H0 Z"/></svg>';
    const drawn = await patch(added.id, { sectionSvg: svg });
    expect(drawn.res.status).toBe(200);
    expect(profileOf(drawn.json)).toMatchObject({ sectionSvg: svg, radius: 1.25 });

    const notSvg = await patch(added.id, { sectionSvg: '<html><body>hi</body></html>' });
    expect(notSvg.res.status).toBe(400);
    expect(notSvg.json).toMatchObject({ error: { code: 'drawing_not_svg' } });
    expect((await patch(added.id, { other: 1 })).res.status).toBe(400);
  });

  it('PATCH and DELETE: a standard profile is fixed (409); another company gets 404; 403 without settings_catalog', async () => {
    state.store = new Map(ownerCookies);
    const [eased] = await harnessSql()<{ id: string }[]>`
      select id::text from public.edge_profile where tenant_id = ${tenant}::uuid and key = 'eased'`;
    const fixed = await patch(eased!.id, { name: 'Soft' });
    expect(fixed.res.status).toBe(409);
    expect(fixed.json).toMatchObject({ error: { code: 'standard_profile' } });
    expect((await del(eased!.id)).res.status).toBe(409);
    expect((await patch('not-a-uuid', { name: 'X' })).res.status).toBe(404);

    state.store = new Map(otherCookies);
    expect((await patch(added.id, { name: 'Theirs' })).res.status).toBe(404);
    expect((await del(added.id)).res.status).toBe(404);
    state.store = new Map(viewerCookies);
    expect((await patch(added.id, { name: 'Viewer' })).res.status).toBe(403);
    expect((await del(added.id)).res.status).toBe(403);
    const [row] = await harnessSql()<{ name: string }[]>`select name from public.edge_profile where id = ${added.id}::uuid`;
    expect(row?.name).toBe('Island bullnose');
  });

  it('DELETE: refused 409 with the counts while a top offers it; 204 once withdrawn', async () => {
    state.store = new Map(ownerCookies);
    await harnessSql()`
      insert into public.selection_offer (tenant_id, project_id, kind, subject_id, choices, price_deltas)
      values (${tenant}::uuid, ${project}::uuid, 'edge_profile', '33333333-3333-4333-8333-333333333333'::uuid,
        array[${added.id}::uuid], array[12]::numeric[])`;
    const refused = await del(added.id);
    expect(refused.res.status).toBe(409);
    expect(refused.json).toMatchObject({ error: { code: 'profile_in_use', tops: 1, projects: 1 } });
    expect(emitMock).not.toHaveBeenCalled();

    await harnessSql()`delete from public.selection_offer where tenant_id = ${tenant}::uuid`;
    const removed = await del(added.id);
    expect(removed.res.status).toBe(204);
    expect(emitMock.mock.calls[0]?.[1]).toEqual({ section: 'catalog', parts: ['edge_profiles'] });
    const left = await harnessSql()`select 1 from public.edge_profile where id = ${added.id}::uuid`;
    expect(left).toHaveLength(0);
  });
});
