// EZD-233 (S03 Decisions "Save as group"; R26; 03e library_item; vault/build/assumptions.md EZD-233): the Plan
// editor's saved groups route, signed in as in app/src/app/api/settings/libraries/routes.test.ts. Expected values: Edit
// model opens it (the editor makes and places groups); only the caller's company's groups are listed; error bodies
// `{ error: { code, message_key: 'error.<code>' } }` with `permission_denied` as `error.not_authorized`; one
// library.item_created per save.
import { randomUUID } from 'node:crypto';
import { CURRENT_SCHEMA_VERSION } from '@ezdraft/geometry';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setPermissions } from '../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  type Member,
} from '../../../../test-harness/rls/fixtures';
import {
  createSessionClient,
  type SessionCookieJar,
} from '../../../server/auth/supabase-server';
import { emit } from '../../../server/events';
import { holdJobQueueSharedForFile } from '../../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

vi.mock('../../../server/events', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../server/events')>();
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

const NOT_SIGNED_IN = { error: { code: 'not_signed_in', message_key: 'error.not_signed_in' } };
const FORBIDDEN = { error: { code: 'permission_denied', message_key: 'error.not_authorized' } };
const err = (code: string) => ({ error: { code, message_key: `error.${code}` } });

async function parse(res: Response): Promise<unknown> {
  const text = await res.text();
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}


async function list(query = '') {
  const { GET } = await import('./route');
  const res = await GET(
    query === '' ? undefined : new Request(`http://localhost/api/saved-groups${query}`),
  );
  return { res, json: await parse(res) };
}
async function create(raw: string) {
  const { POST } = await import('./route');
  const res = await POST(
    new Request('http://localhost/api/saved-groups', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: raw,
    }),
  );
  return { res, json: await parse(res) };
}

const insertItem = async (tenant: string, kind: string, name: string, data: unknown = {}) =>
  (
    await harnessSql()<{ id: string }[]>`
      insert into public.library_item (tenant_id, kind, name, data)
      values (${tenant}::uuid, ${kind}, ${name}, ${JSON.stringify(data)}::text::jsonb)
      returning id`
  )[0].id;

const rowOf = async (id: string) =>
  (
    await harnessSql()<{ tenant_id: string; kind: string; name: string; data: unknown }[]>`
      select tenant_id, kind, name, data from public.library_item where id = ${id}::uuid`
  )[0] ?? null;

const LEVEL = '11111111-1111-4111-8111-111111111111';
const lavatory = () => ({
  id: randomUUID(),
  type: 'fixture',
  schemaVersion: CURRENT_SCHEMA_VERSION,
  data: {
    geometry: { center: { x: 10, y: 50 }, axis: { x: 1, y: 0 } },
    status: 'new',
    level: LEVEL,
    attributes: { kind: 'lavatory', width: 20, depth: 18 },
  },
});

describe('EZD-233 saved groups route', () => {
  let tenantA = '';
  let tenantB = '';
  let editor: Member;
  let viewer: Member;
  let editorCookies: Map<string, string>;
  let viewerCookies: Map<string, string>;

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    // Edit model without the Settings > Libraries switch is enough.
    editor = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, editor.membershipId, ['view_projects', 'edit_model']);
    viewer = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, viewer.membershipId, ['view_projects', 'settings_libraries']);
    editorCookies = await cookiesFor(editor.email);
    viewerCookies = await cookiesFor(viewer.email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    vi.resetModules();
    emitMock.mockClear();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('GET: 401, 403 without Edit model, then only own-company saved groups that still read, with their objects', async () => {
    const item = lavatory();
    const mine = await insertItem(tenantA, 'saved_group', 'Vanity set', { items: [item] });
    await insertItem(tenantA, 'saved_group', 'Broken', { items: [{ nope: true }] });
    await insertItem(tenantA, 'part', 'Threaded rod');
    await insertItem(tenantB, 'saved_group', 'Other company group', { items: [lavatory()] });

    state.store = new Map();
    const a = await list();
    expect(a.res.status).toBe(401);
    expect(a.json).toEqual(NOT_SIGNED_IN);

    state.store = new Map(viewerCookies);
    const b = await list();
    expect(b.res.status).toBe(403);
    expect(b.json).toEqual(FORBIDDEN);

    state.store = new Map(editorCookies);
    const c = await list();
    expect(c.res.status).toBe(200);
    expect(c.res.headers.get('cache-control') ?? '').toContain('no-store');
    expect(c.json).toEqual({ groups: [{ id: mine, name: 'Vanity set', data: { items: [item] } }] });
  });

  it('POST: 401, 403, 400 for a bad name, body or object, then 201 into own company with one event', async () => {
    const good = { name: '  Hall bath vanity  ', data: { items: [lavatory(), lavatory()] } };

    state.store = new Map();
    expect((await create(JSON.stringify(good))).res.status).toBe(401);

    state.store = new Map(viewerCookies);
    const f = await create(JSON.stringify(good));
    expect(f.res.status).toBe(403);
    expect(f.json).toEqual(FORBIDDEN);

    state.store = new Map(editorCookies);
    expect((await create('{')).json).toEqual(err('invalid_input'));
    state.store = new Map(editorCookies);
    expect((await create(JSON.stringify({ ...good, name: '  ' }))).json).toEqual(
      err('library_name_required'),
    );
    state.store = new Map(editorCookies);
    expect((await create(JSON.stringify({ ...good, name: 'x'.repeat(121) }))).json).toEqual(
      err('library_name_too_long'),
    );
    state.store = new Map(editorCookies);
    expect((await create(JSON.stringify({ ...good, data: { items: [] } }))).json).toEqual(
      err('invalid_input'),
    );
    // An object the model would refuse (a lavatory 0 wide).
    const bad = lavatory();
    (bad.data.attributes as { width: number }).width = 0;
    state.store = new Map(editorCookies);
    expect((await create(JSON.stringify({ ...good, data: { items: [bad] } }))).json).toEqual(
      err('invalid_input'),
    );
    // A type that cannot be saved.
    state.store = new Map(editorCookies);
    expect(
      (await create(JSON.stringify({ ...good, data: { items: [{ ...lavatory(), type: 'pin' }] } })))
        .json,
    ).toEqual(err('invalid_input'));
    expect(emitMock).not.toHaveBeenCalled();

    state.store = new Map(editorCookies);
    const ok = await create(JSON.stringify(good));
    expect(ok.res.status).toBe(201);
    const group = (ok.json as { group: { id: string; name: string } }).group;
    expect(group.name).toBe('Hall bath vanity');
    const row = await rowOf(group.id);
    expect(row).toEqual({
      tenant_id: tenantA,
      kind: 'saved_group',
      name: 'Hall bath vanity',
      data: good.data,
    });
    expect(emitMock).toHaveBeenCalledTimes(1);
    expect(emitMock.mock.calls[0]![0]).toBe('library.item_created');
    expect(emitMock.mock.calls[0]![1]).toEqual({ itemId: group.id, kind: 'saved_group' });

    // Listed again for the editor, never for the other company.
    state.store = new Map(editorCookies);
    const names = ((await list()).json as { groups: { name: string }[] }).groups.map((g) => g.name);
    expect(names).toContain('Hall bath vanity');
    const other = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.library_item
      where tenant_id = ${tenantB}::uuid and name = 'Hall bath vanity'`;
    expect(other[0]!.n).toBe(0);
  });

  // EZD-2178 (AC-EZD-2178-1, -2; S04 "Tab: Saved | Lists saved groups / runs from the company library"; R26 "Saved
  // groups other than cabinets are placed from a Saved section in the Fixtures panel"): a cabinet group (a box and
  // the run listing it) is saved through the same route and listed only for the Cabinet library.
  it('EZD-2178: a cabinet group saves with 201 and is listed with ?library=cabinets only; mixed groups are refused', async () => {
    const boxId = randomUUID();
    const cabBox = {
      id: boxId,
      type: 'cabinet_box',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        status: 'new',
        level: LEVEL,
        attributes: {
          code: 'B15',
          boxType: 'base',
          width: 15,
          depth: 24,
          height: 34.5,
          faceLayout: 'drawer_door_1',
          hingeSide: 'left',
          finishedEnds: 'none',
          catalogItemId: null,
          finish: null,
        },
      },
    };
    const run = {
      id: randomUUID(),
      type: 'cabinet_run',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        geometry: { hostWallId: null, start: { x: 0, y: 0 }, axis: { x: 1, y: 0 } },
        level: LEVEL,
        attributes: { name: 'Back wall run', base: [boxId], upper: [] },
      },
    };
    const cabinets = { name: 'Sink wall B15', data: { items: [cabBox, run] } };

    state.store = new Map(editorCookies);
    const mixed = await create(
      JSON.stringify({ name: 'Mixed', data: { items: [cabBox, lavatory()] } }),
    );
    expect(mixed.json).toEqual(err('invalid_input'));

    state.store = new Map(editorCookies);
    const ok = await create(JSON.stringify(cabinets));
    expect(ok.res.status).toBe(201);
    const group = (ok.json as { group: { id: string; name: string } }).group;
    expect(group.name).toBe('Sink wall B15');
    expect((await rowOf(group.id))?.data).toEqual(cabinets.data);

    state.store = new Map(editorCookies);
    const cab = await list('?library=cabinets');
    expect(cab.res.status).toBe(200);
    const cabGroups = (cab.json as { groups: { id: string; name: string; data: unknown }[] }).groups;
    expect(cabGroups.find((g) => g.id === group.id)).toEqual({
      id: group.id,
      name: 'Sink wall B15',
      data: cabinets.data,
    });
    expect(cabGroups.every((g) => g.name !== 'Vanity set' && g.name !== 'Hall bath vanity')).toBe(true);

    // The Plan editor's list (no library, or library=plan) leaves it out.
    for (const q of ['', '?library=plan']) {
      state.store = new Map(editorCookies);
      const plan = (await list(q)).json as { groups: { id: string }[] };
      expect(plan.groups.map((g) => g.id)).not.toContain(group.id);
      expect(plan.groups.length).toBeGreaterThan(0);
    }

    state.store = new Map(editorCookies);
    const bad = await list('?library=doors');
    expect(bad.res.status).toBe(400);
    expect(bad.json).toEqual(err('invalid_input'));

    state.store = new Map(viewerCookies);
    expect((await list('?library=cabinets')).res.status).toBe(403);
  });

  // EZD-2178: each library has the whole list cap (LIBRARY_LIST_MAX, 2000) to itself: 2000 Plan editor groups named
  // before it do not push the company's cabinet group off the Saved tab.
  it('EZD-2178: 2000 Plan editor groups do not hide a cabinet group', async () => {
    const lav = lavatory();
    await harnessSql()`
      insert into public.library_item (tenant_id, kind, name, data)
      select ${tenantA}::uuid, 'saved_group', 'A plan group ' || lpad(n::text, 4, '0'),
        jsonb_build_object('items', jsonb_build_array(
          jsonb_set(${JSON.stringify(lav)}::text::jsonb, '{id}', to_jsonb(gen_random_uuid()::text))))
      from generate_series(1, 2000) as n`;
    const boxId = randomUUID();
    const cabBox = {
      id: boxId,
      type: 'cabinet_box',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        status: 'new',
        level: LEVEL,
        attributes: {
          code: 'B18',
          boxType: 'base',
          width: 18,
          depth: 24,
          height: 34.5,
          faceLayout: 'drawer_door_1',
          hingeSide: 'left',
          finishedEnds: 'none',
          catalogItemId: null,
          finish: null,
        },
      },
    };
    const mine = await insertItem(tenantA, 'saved_group', 'Zz cabinet group', { items: [cabBox] });
    state.store = new Map(editorCookies);
    const cab = (await list('?library=cabinets')).json as { groups: { id: string }[] };
    expect(cab.groups.map((g) => g.id)).toContain(mine);
  }, 60000);
});
