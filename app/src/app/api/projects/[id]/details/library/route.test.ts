// EZD-814 (S10 Tab: Library; S10 "Save to company library"; S10 Decision 9 "Saving to the company detail library
// needs Edit catalog."; S10 Permissions "View: View projects"; vault/build/assumptions/EZD-814.md Settled "Library
// copy", "Save to company library"): the library read (GET .../details/library/[libraryId]) and the save (POST
// .../details/library) over HTTP. next/headers is mocked and members sign in as in ../route.test.ts; emit is the real
// emitter with no sinks. Expected values: the fixture's own rows and the Settled rows (no placement, underlay or
// extrusions in a saved library row).
import { newDetailData, type DetailData } from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setPermissions } from '../../../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
} from '../../../../../../../test-harness/rls/fixtures';
import {
  createSessionClient,
  type SessionCookieJar,
} from '../../../../../../server/auth/supabase-server';
import { emit } from '../../../../../../server/events';

vi.mock('../../../../../../server/events', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../../../../server/events')>();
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

const body = async (res: Response) => (await res.json()) as Record<string, unknown>;

function jobDetail(): DetailData {
  return {
    ...newDetailData({
      number: 3,
      title: 'Hood framing',
      scale: '1-1/2',
      start: 'blank',
      layerId: randomUUID(),
      layerName: 'Layer 1',
    }),
    sheet: 'A-4.1',
    placement: { sheet: 'A-4.1', position: { x: 4, y: 5 } },
  };
}

async function read(project: string, libraryId: string) {
  const { GET } = await import('./[libraryId]/route');
  return GET(new Request(`http://localhost/api/projects/${project}/details/library/${libraryId}`), {
    params: Promise.resolve({ id: project, libraryId }),
  });
}

async function saveToLibrary(project: string, payload: unknown) {
  const { POST } = await import('./route');
  return POST(
    new Request(`http://localhost/api/projects/${project}/details/library`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(payload),
    }),
    { params: Promise.resolve({ id: project }) },
  );
}

describe('EZD-814 /api/projects/[id]/details/library', () => {
  let tenant = '';
  let tenantB = '';
  let project = '';
  let projectB = '';
  let libraryId = '';
  let otherLibraryId = '';
  let catalogCookies: Map<string, string>;
  let viewerCookies: Map<string, string>;
  let noViewCookies: Map<string, string>;
  let otherCompanyCookies: Map<string, string>;

  beforeAll(async () => {
    tenant = await createTenant();
    tenantB = await createTenant();
    [project] = await createProjects(tenant, 1);
    [projectB] = await createProjects(tenantB, 1);
    const lib = await adminDb()
      .from('detail')
      .insert([
        {
          tenant_id: tenant,
          title: 'Shower curb',
          scale: '3',
          data: { ...jobDetail(), title: 'Shower curb', scale: '3' },
        },
        { tenant_id: tenantB, title: 'Other company detail', scale: 'nts', data: jobDetail() },
      ])
      .select('id, tenant_id');
    if (lib.error) throw new Error(lib.error.message);
    libraryId = lib.data.find((r) => r.tenant_id === tenant)!.id;
    otherLibraryId = lib.data.find((r) => r.tenant_id === tenantB)!.id;
    const catalog = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, catalog.membershipId, ['view_projects', 'edit_catalog']);
    const viewer = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, viewer.membershipId, ['view_projects']);
    const noView = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, noView.membershipId, []);
    const other = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, other.membershipId, ['view_projects', 'edit_catalog']);
    catalogCookies = await cookiesFor(catalog.email);
    viewerCookies = await cookiesFor(viewer.email);
    noViewCookies = await cookiesFor(noView.email);
    otherCompanyCookies = await cookiesFor(other.email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    emitMock.mockClear();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('GET: 200 with the library detail and its content for View projects', async () => {
    state.store = viewerCookies;
    const res = await read(project, libraryId);
    expect(res.status).toBe(200);
    const detail = (await body(res)).detail as { id: string; title: string; data: DetailData };
    expect(detail.id).toBe(libraryId);
    expect(detail.title).toBe('Shower curb');
    expect(detail.data.title).toBe('Shower curb');
    expect(detail.data.scale).toBe('3');
  });

  it('GET: 401, 403, 404 for another company’s row, a malformed id or a project out of reach', async () => {
    expect((await read(project, libraryId)).status).toBe(401);
    state.store = noViewCookies;
    expect((await read(project, libraryId)).status).toBe(403);
    state.store = viewerCookies;
    expect((await read(project, otherLibraryId)).status).toBe(404);
    expect((await read(project, 'nope')).status).toBe(404);
    expect((await read('nope', libraryId)).status).toBe(404);
    state.store = otherCompanyCookies;
    expect((await read(projectB, libraryId)).status).toBe(404);
  });

  it('POST: Edit catalog saves the detail as a new library row without its placement', async () => {
    state.store = catalogCookies;
    const res = await saveToLibrary(project, { data: jobDetail() });
    expect(res.status).toBe(201);
    const saved = (await body(res)).detail as { id: string; title: string; scale: string };
    expect([saved.title, saved.scale]).toEqual(['Hood framing', '1-1/2']);
    const [row] = await harnessSql()<{ tenant_id: string; data: DetailData }[]>`
      select tenant_id, data from public.detail where id = ${saved.id}::uuid`;
    expect(row.tenant_id).toBe(tenant);
    expect(row.data.placement).toBeNull();
    expect(row.data.sheet).toBe('A-4');
    expect(emitMock).toHaveBeenCalledWith(
      'library.item_created',
      { itemId: saved.id, kind: 'detail' },
      expect.objectContaining({ tenantId: tenant }),
    );
  });

  it('POST: 401, 403 without Edit catalog, 400 for a body that is not a detail', async () => {
    expect((await saveToLibrary(project, { data: jobDetail() })).status).toBe(401);
    state.store = viewerCookies;
    expect((await saveToLibrary(project, { data: jobDetail() })).status).toBe(403);
    state.store = catalogCookies;
    expect((await saveToLibrary(project, { data: { title: 'x' } })).status).toBe(400);
    expect((await saveToLibrary(project, { other: 1 })).status).toBe(400);
    expect((await saveToLibrary('nope', { data: jobDetail() })).status).toBe(404);
    expect(emitMock).not.toHaveBeenCalled();
  });
});
