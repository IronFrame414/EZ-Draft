// EZD-131 (S15h Controls, Permissions, Decisions 1, Events emitted; 03e library_item; AC-EZD-131-1). The list,
// add, change and delete routes for Settings > Libraries, signed in as in
// app/src/app/api/settings/customers/route.test.ts. Expected values: the Libraries switch opens the routes
// (S15h Permissions: Manage users and settings, split per page by Q-0210 as settings_libraries); only
// abbreviations are added here and saved groups are renamed or deleted (S15h Controls, Layout); one event
// per write (library.item_created, library.item_updated, library.item_deleted); error bodies
// `{ error: { code, message_key: 'error.<code>' } }` with `permission_denied` as `error.not_authorized`.
import { randomUUID } from 'node:crypto';
import { newDetailData, type DetailData } from '@ezdraft/geometry';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { holdJobQueueShared } from '../../../../../test-harness/jobs/queue-lock';
import { setPermissions } from '../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
  type Member,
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

async function list(query: string) {
  const { GET } = await import('./route');
  const res = await GET(new Request(`http://localhost/api/settings/libraries${query}`));
  return { res, json: await parse(res) };
}
async function create(raw: string) {
  const { POST } = await import('./route');
  const res = await POST(
    new Request('http://localhost/api/settings/libraries', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: raw,
    }),
  );
  return { res, json: await parse(res) };
}
async function patch(id: string, raw: string) {
  const { PATCH } = await import('./[id]/route');
  const res = await PATCH(
    new Request(`http://localhost/api/settings/libraries/${id}`, {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: raw,
    }),
    { params: Promise.resolve({ id }) },
  );
  return { res, json: await parse(res) };
}
async function remove(id: string) {
  const { DELETE } = await import('./[id]/route');
  const res = await DELETE(
    new Request(`http://localhost/api/settings/libraries/${id}`, { method: 'DELETE' }),
    { params: Promise.resolve({ id }) },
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

// EZD-1502: a member's publish, English edit or saved note queues a translation_draft job, so this file holds the
// shared job-queue lock (test-harness/jobs/queue-lock.ts); the file-level afterAll runs after the company is removed.
let releaseJobQueue: () => Promise<void> = async () => {};
beforeAll(async () => {
  releaseJobQueue = await holdJobQueueShared();
}, 180000);
afterAll(async () => {
  await releaseJobQueue();
});

describe('EZD-131 library routes', () => {
  let tenantA = '';
  let tenantB = '';
  let owner: Member;
  let plain: Member;
  let ownerCookies: Map<string, string>;
  let plainCookies: Map<string, string>;

  beforeAll(async () => {
    tenantA = await createTenant();
    tenantB = await createTenant();
    owner = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, owner.membershipId, ['settings_libraries']);
    // Every other Settings switch, but not Libraries.
    plain = await createMember({ tenantId: tenantA, scope: 'all' });
    await setPermissions(tenantA, plain.membershipId, ['settings_company', 'settings_users']);
    ownerCookies = await cookiesFor(owner.email);
    plainCookies = await cookiesFor(plain.email);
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

  it('GET: 401, 403 without the Libraries switch, 400 for a missing or unknown kind, then only own-company items of the kind', async () => {
    const mine = await insertItem(tenantA, 'saved_group', 'Vanity set');
    await insertItem(tenantA, 'part', 'Threaded rod');
    await insertItem(tenantB, 'saved_group', 'Other company group');

    state.store = new Map();
    const a = await list('?kind=saved_group');
    expect(a.res.status).toBe(401);
    expect(a.json).toEqual(NOT_SIGNED_IN);

    state.store = new Map(plainCookies);
    const b = await list('?kind=saved_group');
    expect(b.res.status).toBe(403);
    expect(b.json).toEqual(FORBIDDEN);

    state.store = new Map(ownerCookies);
    expect((await list('')).json).toEqual(err('invalid_input'));
    state.store = new Map(ownerCookies);
    const c = await list('?kind=detail');
    expect(c.res.status).toBe(400);
    expect(c.json).toEqual(err('invalid_input'));

    state.store = new Map(ownerCookies);
    const d = await list('?kind=saved_group');
    expect(d.res.status).toBe(200);
    expect(d.res.headers.get('cache-control') ?? '').toContain('no-store');
    const items = (d.json as { items: Record<string, unknown>[] }).items;
    expect(items.map((i) => i.id)).toEqual([mine]);
    expect(Object.keys(items[0]).sort()).toEqual(['id', 'kind', 'meaning', 'name', 'updatedAt']);
    expect(items[0]).toMatchObject({ kind: 'saved_group', name: 'Vanity set', meaning: null });

    // A tab with nothing in it lists nothing (its empty state).
    state.store = new Map(ownerCookies);
    expect((await list('?kind=note')).json).toEqual({ items: [] });
  });

  it('POST: an added abbreviation is stored for the company with one library.item_created; problems are 400', async () => {
    const GFCI = {
      kind: 'abbreviation',
      name: ' GFCI ',
      meaning: 'Ground-fault circuit interrupter',
    };

    state.store = new Map();
    expect((await create(JSON.stringify(GFCI))).res.status).toBe(401);

    state.store = new Map(plainCookies);
    const b = await create(JSON.stringify(GFCI));
    expect(b.res.status).toBe(403);
    expect(b.json).toEqual(FORBIDDEN);

    const bad: [unknown, string][] = [
      [{ ...GFCI, name: '' }, 'library_name_required'],
      [{ ...GFCI, name: 'x'.repeat(121) }, 'library_name_too_long'],
      [{ ...GFCI, meaning: ' ' }, 'library_meaning_required'],
      [{ ...GFCI, meaning: 'm'.repeat(201) }, 'library_meaning_too_long'],
      // Only abbreviations are added from this page.
      [{ kind: 'saved_group', name: 'Group', meaning: 'x' }, 'invalid_input'],
      [{ kind: 'abbreviation', name: 'GFCI' }, 'invalid_input'],
    ];
    for (const [body, code] of bad) {
      state.store = new Map(ownerCookies);
      const r = await create(JSON.stringify(body));
      expect(r.res.status, code).toBe(400);
      expect(r.json, code).toEqual(err(code));
    }
    state.store = new Map(ownerCookies);
    expect((await create('{')).json).toEqual(err('invalid_input'));
    expect(emitMock).not.toHaveBeenCalled();

    state.store = new Map(ownerCookies);
    const g = await create(JSON.stringify(GFCI));
    expect(g.res.status).toBe(201);
    const made = (g.json as { item: { id: string } }).item;
    expect(made).toMatchObject({
      kind: 'abbreviation',
      name: 'GFCI',
      meaning: 'Ground-fault circuit interrupter',
    });
    expect(await rowOf(made.id)).toEqual({
      tenant_id: tenantA,
      kind: 'abbreviation',
      name: 'GFCI',
      data: { meaning: 'Ground-fault circuit interrupter' },
    });
    expect(emitMock).toHaveBeenCalledTimes(1);
    expect(emitMock).toHaveBeenCalledWith(
      'library.item_created',
      { itemId: made.id, kind: 'abbreviation' },
      { tenantId: tenantA, actorId: owner.appUserId },
    );

    // The same abbreviation in lower case is refused, with no event.
    emitMock.mockClear();
    state.store = new Map(ownerCookies);
    const h = await create(JSON.stringify({ ...GFCI, name: 'gfci' }));
    expect(h.res.status).toBe(400);
    expect(h.json).toEqual(err('library_abbreviation_taken'));
    expect(emitMock).not.toHaveBeenCalled();

    // The added abbreviation is listed afterwards.
    state.store = new Map(ownerCookies);
    const listed = (await list('?kind=abbreviation')).json as { items: { id: string }[] };
    expect(listed.items.map((i) => i.id)).toContain(made.id);
  });

  it('PATCH: renames a saved group keeping its data, edits an abbreviation, and refuses other kinds and companies', async () => {
    const group = await insertItem(tenantA, 'saved_group', 'Old group', { objects: [1, 2] });
    const abbr = await insertItem(tenantA, 'abbreviation', 'AFF', { meaning: 'Above finish' });
    const part = await insertItem(tenantA, 'part', 'Anchor');
    const foreign = await insertItem(tenantB, 'saved_group', 'Theirs');

    state.store = new Map(plainCookies);
    expect((await patch(group, JSON.stringify({ name: 'New group' }))).json).toEqual(FORBIDDEN);

    state.store = new Map(ownerCookies);
    const notUuid = await patch('nope', JSON.stringify({ name: 'x' }));
    expect(notUuid.res.status).toBe(404);
    expect(notUuid.json).toEqual(err('library_item_not_found'));

    state.store = new Map(ownerCookies);
    const other = await patch(foreign, JSON.stringify({ name: 'Mine now' }));
    expect(other.res.status).toBe(404);
    expect(other.json).toEqual(err('library_item_not_found'));
    expect((await rowOf(foreign))?.name).toBe('Theirs');

    state.store = new Map(ownerCookies);
    // EZD-817: a part is now editable; it takes a name and a size, so a name alone is a bad body.
    const ro = await patch(part, JSON.stringify({ name: 'Bolt' }));
    expect(ro.res.status).toBe(400);
    expect(ro.json).toEqual(err('invalid_input'));

    // A saved group takes a name only.
    state.store = new Map(ownerCookies);
    expect((await patch(group, JSON.stringify({ name: 'x', meaning: 'y' }))).json).toEqual(
      err('invalid_input'),
    );
    state.store = new Map(ownerCookies);
    expect((await patch(group, JSON.stringify({ name: ' ' }))).json).toEqual(
      err('library_name_required'),
    );
    expect(emitMock).not.toHaveBeenCalled();

    state.store = new Map(ownerCookies);
    const renamed = await patch(group, JSON.stringify({ name: 'New group' }));
    expect(renamed.res.status).toBe(200);
    expect(await rowOf(group)).toMatchObject({ name: 'New group', data: { objects: [1, 2] } });
    expect(emitMock).toHaveBeenCalledWith(
      'library.item_updated',
      { itemId: group, kind: 'saved_group', fields: ['name'] },
      { tenantId: tenantA, actorId: owner.appUserId },
    );

    // Nothing changed: 200, no event.
    emitMock.mockClear();
    state.store = new Map(ownerCookies);
    expect((await patch(group, JSON.stringify({ name: 'New group' }))).res.status).toBe(200);
    expect(emitMock).not.toHaveBeenCalled();

    state.store = new Map(ownerCookies);
    const edited = await patch(
      abbr,
      JSON.stringify({ name: 'AFF', meaning: 'Above finished floor' }),
    );
    expect(edited.res.status).toBe(200);
    expect(await rowOf(abbr)).toMatchObject({ data: { meaning: 'Above finished floor' } });
    expect(emitMock).toHaveBeenCalledWith(
      'library.item_updated',
      { itemId: abbr, kind: 'abbreviation', fields: ['data'] },
      { tenantId: tenantA, actorId: owner.appUserId },
    );
  });

  it('DELETE: removes an own saved group with one library.item_deleted; another company keeps its item', async () => {
    const group = await insertItem(tenantA, 'saved_group', 'Gone group');
    const foreign = await insertItem(tenantB, 'saved_group', 'Kept group');
    const template = await insertItem(tenantA, 'task_template', 'Kitchen');

    state.store = new Map(plainCookies);
    expect((await remove(group)).json).toEqual(FORBIDDEN);

    state.store = new Map(ownerCookies);
    expect((await remove(foreign)).json).toEqual(err('library_item_not_found'));
    expect(await rowOf(foreign)).not.toBeNull();

    state.store = new Map(ownerCookies);
    expect((await remove(template)).json).toEqual(err('library_item_read_only'));
    expect(await rowOf(template)).not.toBeNull();

    state.store = new Map(ownerCookies);
    expect((await remove(randomUUID())).res.status).toBe(404);
    expect(emitMock).not.toHaveBeenCalled();

    state.store = new Map(ownerCookies);
    const d = await remove(group);
    expect(d.res.status).toBe(200);
    expect(await rowOf(group)).toBeNull();
    expect(emitMock).toHaveBeenCalledTimes(1);
    expect(emitMock).toHaveBeenCalledWith(
      'library.item_deleted',
      { itemId: group, kind: 'saved_group', name: 'Gone group' },
      { tenantId: tenantA, actorId: owner.appUserId },
    );
  });

  // EZD-714 (S15h Notes: Add note / Edit / Delete; S15c Required notes: a multi-select from the notes library).
  // Expected values: a note is its text, general or code, for one or more of kitchen, bath and whole-home
  // projects; notes list in the order they were added; the Sheet presets switch reads the notes (S15c) but
  // cannot change them; a deleted note leaves the profiles that required it (migration header).
  describe('EZD-714 notes', () => {
    let presets: Member;
    let presetsCookies: Map<string, string>;

    beforeAll(async () => {
      presets = await createMember({ tenantId: tenantA, scope: 'all' });
      await setPermissions(tenantA, presets.membershipId, ['settings_sheet_presets']);
      presetsCookies = await cookiesFor(presets.email);
    }, 60000);

    const NOTE = {
      kind: 'note',
      text: ' Smoke alarms per FBC R314. ',
      group: 'code',
      projectTypes: ['bath', 'kitchen'],
    };

    it('POST adds a note, GET lists notes in the order added, PATCH edits it, DELETE removes it from profiles', async () => {
      state.store = new Map(ownerCookies);
      const made = await create(JSON.stringify(NOTE));
      expect(made.res.status).toBe(201);
      // EZD-1502: the saved note's text is stored once for drafting and queued (library_item trigger).
      const phrases = await harnessSql()<{ phrase_en: string }[]>`
        select phrase_en from public.translation where tenant_id = ${tenantA}::uuid`;
      expect(phrases.map((r) => r.phrase_en)).toContain('Smoke alarms per FBC R314.');
      const item = (made.json as { item: Record<string, unknown> }).item;
      expect(item).toMatchObject({
        kind: 'note',
        name: 'Smoke alarms per FBC R314.',
        meaning: null,
        note: { group: 'code', projectTypes: ['kitchen', 'bath'] },
      });
      const id = item.id as string;
      expect(await rowOf(id)).toEqual({
        tenant_id: tenantA,
        kind: 'note',
        name: 'Smoke alarms per FBC R314.',
        data: { group: 'code', projectTypes: ['kitchen', 'bath'] },
      });
      expect(emitMock).toHaveBeenCalledTimes(1);
      expect(emitMock.mock.calls[0][0]).toBe('library.item_created');
      expect(emitMock.mock.calls[0][1]).toEqual({ itemId: id, kind: 'note' });

      // Problems are 400 with the note codes.
      for (const [body, code] of [
        [{ ...NOTE, text: '  ' }, 'library_note_required'],
        [{ ...NOTE, text: 'n'.repeat(1001) }, 'library_note_too_long'],
        [{ ...NOTE, projectTypes: [] }, 'library_note_project_type_required'],
        [{ ...NOTE, group: 'other' }, 'invalid_input'],
        [{ ...NOTE, projectTypes: ['garage'] }, 'invalid_input'],
      ] as const) {
        state.store = new Map(ownerCookies);
        const r = await create(JSON.stringify(body));
        expect(r.res.status, code).toBe(400);
        expect(r.json, code).toEqual(err(code));
      }

      // A later note lists after it, though its text sorts first.
      state.store = new Map(ownerCookies);
      const later = await create(
        JSON.stringify({ ...NOTE, text: 'A later note.', group: 'general' }),
      );
      const laterId = (later.json as { item: { id: string } }).item.id;
      state.store = new Map(ownerCookies);
      const notes = (await list('?kind=note')).json as { items: { id: string }[] };
      expect(notes.items.map((i) => i.id)).toEqual([id, laterId]);

      // PATCH: new text, group and project types; nothing changed is no write and no event.
      emitMock.mockClear();
      state.store = new Map(ownerCookies);
      const same = await patch(
        id,
        JSON.stringify({
          text: 'Smoke alarms per FBC R314.',
          group: 'code',
          projectTypes: ['kitchen', 'bath'],
        }),
      );
      expect(same.res.status).toBe(200);
      expect(emitMock).not.toHaveBeenCalled();
      state.store = new Map(ownerCookies);
      const edited = await patch(
        id,
        JSON.stringify({
          text: 'Smoke and CO alarms per FBC R314 and R315.',
          group: 'code',
          projectTypes: ['whole_home_interior'],
        }),
      );
      expect(edited.res.status).toBe(200);
      expect((edited.json as { item: unknown }).item).toMatchObject({
        name: 'Smoke and CO alarms per FBC R314 and R315.',
        note: { group: 'code', projectTypes: ['whole_home_interior'] },
      });
      expect(emitMock.mock.calls[0][1]).toEqual({
        itemId: id,
        kind: 'note',
        fields: ['name', 'data'],
      });
      state.store = new Map(ownerCookies);
      const wrongShape = await patch(id, JSON.stringify({ name: 'x' }));
      expect(wrongShape.json).toEqual(err('invalid_input'));

      // A profile requires the note; deleting the note takes it off the profile.
      const profile = (
        await harnessSql()<{ id: string }[]>`
          insert into public.submittal_profile (tenant_id, department, required_notes)
          values (${tenantA}::uuid, ${`Notes ${id.slice(0, 8)}`}, ${[id, laterId]}::uuid[]) returning id`
      )[0].id;
      emitMock.mockClear();
      state.store = new Map(ownerCookies);
      const gone = await remove(id);
      expect(gone.res.status).toBe(200);
      expect(await rowOf(id)).toBeNull();
      expect(emitMock.mock.calls[0][1]).toEqual({
        itemId: id,
        kind: 'note',
        name: 'Smoke and CO alarms per FBC R314 and R315.',
      });
      const left = await harnessSql()<{ required_notes: string[] }[]>`
        select required_notes from public.submittal_profile where id = ${profile}::uuid`;
      expect(left[0].required_notes).toEqual([laterId]);
    });

    it('the Sheet presets switch reads the notes for Required notes but nothing else and cannot change them', async () => {
      const mine = await insertItem(tenantA, 'note', 'Readable by Sheet presets.', {
        group: 'general',
        projectTypes: ['kitchen'],
      });
      await insertItem(tenantB, 'note', 'Other company note.', {
        group: 'general',
        projectTypes: ['kitchen'],
      });

      state.store = new Map(presetsCookies);
      const r = await list('?kind=note');
      expect(r.res.status).toBe(200);
      const ids = (r.json as { items: { id: string }[] }).items.map((i) => i.id);
      expect(ids).toContain(mine);
      const tenants = await harnessSql()<{ tenant_id: string }[]>`
        select distinct tenant_id from public.library_item where id = any(${ids}::uuid[])`;
      expect(tenants.map((x) => x.tenant_id)).toEqual([tenantA]);

      state.store = new Map(presetsCookies);
      expect((await list('?kind=abbreviation')).json).toEqual(FORBIDDEN);
      state.store = new Map(presetsCookies);
      expect((await create(JSON.stringify(NOTE))).json).toEqual(FORBIDDEN);
      state.store = new Map(presetsCookies);
      expect((await remove(mine)).json).toEqual(FORBIDDEN);
      // Without either switch, still 403.
      state.store = new Map(plainCookies);
      expect((await list('?kind=note')).json).toEqual(FORBIDDEN);
    });
  });

  // EZD-1408 (S15h Tab: Field task templates; Permissions "Edit field tasks may also edit field task templates";
  // AC-EZD-1408-1 "A Kitchen template with reordered phases saves"). Expected values: one template per room type
  // from the default sequence Demo, Rough-in, Inspection, Drywall, Finish (S15h; board S15hLibraries); phases are
  // added, renamed, deleted and reordered; Edit field tasks reaches templates and nothing else.
  describe('EZD-1408 field task templates', () => {
    let foreman: Member;
    let foremanCookies: Map<string, string>;

    beforeAll(async () => {
      foreman = await createMember({ tenantId: tenantA, scope: 'all' });
      await setPermissions(tenantA, foreman.membershipId, ['view_projects', 'edit_field_tasks']);
      foremanCookies = await cookiesFor(foreman.email);
    }, 60000);

    const DEFAULT = [
      { id: 'p1', name: 'Demo', tasks: [] },
      { id: 'p2', name: 'Rough-in', tasks: ['Mark cabinet layout'] },
      { id: 'p3', name: 'Inspection', tasks: [] },
      { id: 'p4', name: 'Drywall', tasks: [] },
      { id: 'p5', name: 'Finish', tasks: [] },
    ];

    it('AC-EZD-1408-1 a Kitchen template with reordered phases saves and lists in its new order', async () => {
      state.store = new Map(ownerCookies);
      const made = await create(
        JSON.stringify({
          kind: 'task_template',
          roomType: 'kitchen',
          name: 'Kitchen',
          phases: DEFAULT,
        }),
      );
      expect(made.res.status).toBe(201);
      const item = (made.json as { item: { id: string; template: unknown } }).item;
      expect(item.template).toEqual({ roomType: 'kitchen', phases: DEFAULT });
      expect(emitMock).toHaveBeenCalledWith(
        'library.item_created',
        { itemId: item.id, kind: 'task_template' },
        { tenantId: tenantA, actorId: owner.appUserId },
      );

      // Rough-in moved first; Drywall renamed; a phase added at the end.
      const reordered = [
        DEFAULT[1],
        DEFAULT[0],
        DEFAULT[2],
        { id: 'p4', name: ' Hang drywall ', tasks: [] },
        DEFAULT[4],
        { id: 'p6', name: 'Punch list', tasks: [' Walk the job '] },
      ];
      emitMock.mockClear();
      state.store = new Map(ownerCookies);
      const saved = await patch(item.id, JSON.stringify({ name: 'Kitchen', phases: reordered }));
      expect(saved.res.status).toBe(200);
      expect(emitMock).toHaveBeenCalledWith(
        'library.item_updated',
        { itemId: item.id, kind: 'task_template', fields: ['data'] },
        { tenantId: tenantA, actorId: owner.appUserId },
      );

      state.store = new Map(ownerCookies);
      const listed = await list('?kind=task_template');
      const items = (
        listed.json as { items: { id: string; template: { phases: { name: string }[] } }[] }
      ).items;
      const kitchen = items.find((i) => i.id === item.id);
      expect(kitchen?.template.phases.map((p) => p.name)).toEqual([
        'Rough-in',
        'Demo',
        'Inspection',
        'Hang drywall',
        'Finish',
        'Punch list',
      ]);
      // Stored trimmed, in the new order.
      expect(await rowOf(item.id)).toMatchObject({
        kind: 'task_template',
        data: {
          roomType: 'kitchen',
          phases: [
            DEFAULT[1],
            DEFAULT[0],
            DEFAULT[2],
            { id: 'p4', name: 'Hang drywall', tasks: [] },
            DEFAULT[4],
            { id: 'p6', name: 'Punch list', tasks: ['Walk the job'] },
          ],
        },
      });

      // Deleting a phase saves too; saving the same phases again is 200 with no event.
      const five = [
        DEFAULT[1],
        DEFAULT[0],
        DEFAULT[2],
        { id: 'p4', name: 'Hang drywall', tasks: [] },
        DEFAULT[4],
      ];
      state.store = new Map(ownerCookies);
      const fewer = await patch(item.id, JSON.stringify({ name: 'Kitchen', phases: five }));
      expect(fewer.res.status).toBe(200);
      expect((fewer.json as { item: { template: unknown } }).item.template).toEqual({
        roomType: 'kitchen',
        phases: five,
      });
      emitMock.mockClear();
      state.store = new Map(ownerCookies);
      const same = await patch(item.id, JSON.stringify({ name: 'Kitchen', phases: five }));
      expect(same.res.status).toBe(200);
      expect(emitMock).not.toHaveBeenCalled();

      // One template per room type.
      state.store = new Map(ownerCookies);
      const second = await create(
        JSON.stringify({
          kind: 'task_template',
          roomType: 'kitchen',
          name: 'Kitchen 2',
          phases: DEFAULT,
        }),
      );
      expect(second.res.status).toBe(400);
      expect(second.json).toEqual(err('task_template_exists'));

      // A template is changed, never deleted.
      state.store = new Map(ownerCookies);
      expect((await remove(item.id)).json).toEqual(err('library_item_read_only'));
    });

    it('refuses bad phases with the first problem', async () => {
      const base = { kind: 'task_template', roomType: 'bath', name: 'Bath' };
      const bad: [unknown, string][] = [
        [{ ...base, phases: [] }, 'task_template_phase_required'],
        [
          { ...base, phases: [{ id: 'p1', name: ' ', tasks: [] }] },
          'task_template_phase_name_required',
        ],
        [
          { ...base, phases: [{ id: 'p1', name: 'x'.repeat(61), tasks: [] }] },
          'task_template_phase_name_too_long',
        ],
        [
          {
            ...base,
            phases: [
              { id: 'p1', name: 'Demo', tasks: [] },
              { id: 'p2', name: 'demo', tasks: [] },
            ],
          },
          'task_template_phase_name_taken',
        ],
        [
          { ...base, phases: [{ id: 'p1', name: 'Demo', tasks: [' '] }] },
          'task_template_task_required',
        ],
        [
          { ...base, phases: [{ id: 'p1', name: 'Demo', tasks: ['t'.repeat(301)] }] },
          'task_template_task_too_long',
        ],
        [
          {
            ...base,
            phases: Array.from({ length: 21 }, (_, i) => ({
              id: `p${i}`,
              name: `P${i}`,
              tasks: [],
            })),
          },
          'task_template_too_many_phases',
        ],
        [{ ...base, name: '', phases: DEFAULT }, 'library_name_required'],
        [{ ...base, roomType: 'solarium', phases: DEFAULT }, 'invalid_input'],
        [
          {
            ...base,
            phases: [
              { id: 'p1', name: 'A', tasks: [] },
              { id: 'p1', name: 'B', tasks: [] },
            ],
          },
          'invalid_input',
        ],
      ];
      for (const [body, code] of bad) {
        state.store = new Map(ownerCookies);
        const r = await create(JSON.stringify(body));
        expect(r.res.status, code).toBe(400);
        expect(r.json, code).toEqual(err(code));
      }
    });

    it('Edit field tasks alone lists, adds and changes templates but no other library kind', async () => {
      state.store = new Map(foremanCookies);
      const made = await create(
        JSON.stringify({
          kind: 'task_template',
          roomType: 'laundry',
          name: 'Laundry',
          phases: DEFAULT,
        }),
      );
      expect(made.res.status).toBe(201);
      const id = (made.json as { item: { id: string } }).item.id;

      state.store = new Map(foremanCookies);
      const r = await list('?kind=task_template');
      expect(r.res.status).toBe(200);
      expect((r.json as { items: { id: string }[] }).items.map((i) => i.id)).toContain(id);

      state.store = new Map(foremanCookies);
      const moved = [DEFAULT[4], ...DEFAULT.slice(0, 4)];
      expect((await patch(id, JSON.stringify({ name: 'Laundry', phases: moved }))).res.status).toBe(
        200,
      );

      const abbr = await insertItem(tenantA, 'abbreviation', 'EFT', { meaning: 'x' });
      state.store = new Map(foremanCookies);
      expect((await list('?kind=abbreviation')).json).toEqual(FORBIDDEN);
      state.store = new Map(foremanCookies);
      expect(
        (await create(JSON.stringify({ kind: 'abbreviation', name: 'X', meaning: 'Y' }))).json,
      ).toEqual(FORBIDDEN);
      state.store = new Map(foremanCookies);
      expect((await patch(abbr, JSON.stringify({ name: 'EFT', meaning: 'z' }))).json).toEqual(
        FORBIDDEN,
      );
      state.store = new Map(foremanCookies);
      expect((await remove(abbr)).json).toEqual(FORBIDDEN);

      // Without either switch, templates are 403; another company's template is not found.
      state.store = new Map(plainCookies);
      expect((await list('?kind=task_template')).json).toEqual(FORBIDDEN);
      const foreign = await insertItem(tenantB, 'task_template', 'Theirs', {
        roomType: 'other',
        phases: DEFAULT,
      });
      state.store = new Map(foremanCookies);
      expect(
        (await patch(foreign, JSON.stringify({ name: 'Mine', phases: DEFAULT }))).json,
      ).toEqual(err('library_item_not_found'));
    });
  });
});

// EZD-817 (S15h Hatches "custom editable", Parts "Editable", Details row Duplicate / Delete, Validation & warnings;
// Settled "Custom hatch fields", "Delete shows how many projects hold copies"). Expected values: a part is a name and a
// size; a custom hatch a name, a family (lines, crosshatch, dots), an angle (whole degrees 0 to 179) and a spacing on
// paper (0.5 to 25 mm) (vault/build/assumptions/EZD-817.md); a duplicate is titled "{title} (copy)"; each write emits
// its library.item_* event (kind detail for a library detail).
describe('EZD-817 parts, hatches and library details routes', () => {
  let tenant = '';
  let other = '';
  let ownerCookies: Map<string, string>;
  let plainCookies: Map<string, string>;

  beforeAll(async () => {
    tenant = await createTenant();
    other = await createTenant();
    const owner = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, owner.membershipId, ['settings_libraries']);
    const plain = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, plain.membershipId, ['settings_company']);
    ownerCookies = await cookiesFor(owner.email);
    plainCookies = await cookiesFor(plain.email);
  }, 180000);

  afterEach(() => {
    vi.resetModules();
    emitMock.mockClear();
  });

  async function details(method: 'GET' | 'POST', body?: unknown) {
    const mod = await import('./details/route');
    const res =
      method === 'GET'
        ? await mod.GET()
        : await mod.POST(
            new Request('http://localhost/api/settings/libraries/details', {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify(body),
            }),
          );
    return { res, json: await parse(res) };
  }
  async function detail(method: 'PATCH' | 'DELETE', id: string, body?: unknown) {
    const mod = await import('./details/[id]/route');
    const req = new Request(`http://localhost/api/settings/libraries/details/${id}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const ctx = { params: Promise.resolve({ id }) };
    const res = method === 'PATCH' ? await mod.PATCH(req, ctx) : await mod.DELETE(req, ctx);
    return { res, json: await parse(res) };
  }
  async function usage(query: string) {
    const { GET } = await import('./usage/route');
    const res = await GET(new Request(`http://localhost/api/settings/libraries/usage${query}`));
    return { res, json: await parse(res) };
  }

  it('adds, edits and deletes a part (name and size), emitting each event', async () => {
    state.store = new Map(ownerCookies);
    const made = await create(
      JSON.stringify({ kind: 'part', name: ' Toggle bolt ', size: '1/4 × 3' }),
    );
    expect(made.res.status).toBe(201);
    const item = (made.json as { item: { id: string; name: string; part: unknown } }).item;
    expect(item.name).toBe('Toggle bolt');
    expect(item.part).toEqual({ size: '1/4 × 3' });
    expect(emitMock).toHaveBeenLastCalledWith(
      'library.item_created',
      { itemId: item.id, kind: 'part' },
      expect.anything(),
    );

    state.store = new Map(ownerCookies);
    const listed = (await list('?kind=part')).json as { items: { name: string; part: unknown }[] };
    expect(listed.items).toEqual([
      expect.objectContaining({ name: 'Toggle bolt', part: { size: '1/4 × 3' } }),
    ]);

    state.store = new Map(ownerCookies);
    const edited = await patch(item.id, JSON.stringify({ name: 'Toggle bolt', size: '1/4 × 4' }));
    expect(edited.res.status).toBe(200);
    expect((await rowOf(item.id))?.data).toEqual({ size: '1/4 × 4' });
    expect(emitMock).toHaveBeenLastCalledWith(
      'library.item_updated',
      { itemId: item.id, kind: 'part', fields: ['data'] },
      expect.anything(),
    );

    state.store = new Map(ownerCookies);
    expect((await create(JSON.stringify({ kind: 'part', name: ' ', size: '' }))).json).toEqual(
      err('library_name_required'),
    );
    state.store = new Map(ownerCookies);
    expect(
      (await create(JSON.stringify({ kind: 'part', name: 'Rod', size: 'x'.repeat(121) }))).json,
    ).toEqual(err('library_part_size_too_long'));

    state.store = new Map(plainCookies);
    expect((await remove(item.id)).json).toEqual(FORBIDDEN);
    state.store = new Map(ownerCookies);
    expect((await remove(item.id)).res.status).toBe(200);
    expect(await rowOf(item.id)).toBeNull();
  });

  it('adds and edits a custom hatch (name, family, angle, spacing) and refuses out-of-range looks', async () => {
    state.store = new Map(ownerCookies);
    const made = await create(
      JSON.stringify({ kind: 'hatch', name: 'Cork', family: 'dots', angle: 0, spacing: 1.5 }),
    );
    expect(made.res.status).toBe(201);
    const id = (made.json as { item: { id: string } }).item.id;
    expect(await rowOf(id)).toEqual(
      expect.objectContaining({
        kind: 'hatch',
        name: 'Cork',
        data: { family: 'dots', angle: 0, spacing: 1.5 },
      }),
    );

    state.store = new Map(ownerCookies);
    const renamed = await patch(
      id,
      JSON.stringify({ name: 'Cork board', family: 'crosshatch', angle: 45, spacing: 1.5 }),
    );
    expect(renamed.res.status).toBe(200);
    expect(emitMock).toHaveBeenLastCalledWith(
      'library.item_updated',
      { itemId: id, kind: 'hatch', fields: ['name', 'data'] },
      expect.anything(),
    );

    const bad: [Record<string, unknown>, string][] = [
      [{ angle: 180, spacing: 2 }, 'library_hatch_angle_invalid'],
      [{ angle: 12.5, spacing: 2 }, 'library_hatch_angle_invalid'],
      [{ angle: 45, spacing: 0.4 }, 'library_hatch_spacing_invalid'],
      [{ angle: 45, spacing: 25.5 }, 'library_hatch_spacing_invalid'],
    ];
    for (const [look, code] of bad) {
      state.store = new Map(ownerCookies);
      const r = await create(
        JSON.stringify({ kind: 'hatch', name: 'Bad', family: 'lines', ...look }),
      );
      expect(r.json, code).toEqual(err(code));
    }
    state.store = new Map(ownerCookies);
    expect(
      (
        await create(
          JSON.stringify({ kind: 'hatch', name: 'Bad', family: 'waves', angle: 0, spacing: 2 }),
        )
      ).json,
    ).toEqual(err('invalid_input'));
  });

  it('lists, renames, duplicates and deletes library details, own company only', async () => {
    const insert = async (t: string, title: string) =>
      (
        await harnessSql()<{ id: string }[]>`
          insert into public.detail (tenant_id, title, scale, data)
          values (${t}::uuid, ${title}, 'nts', ${JSON.stringify({ title })}::text::jsonb)
          returning id`
      )[0].id;
    const mine = await insert(tenant, 'Shower curb');
    const theirs = await insert(other, 'Their curb');

    state.store = new Map(plainCookies);
    expect((await details('GET')).json).toEqual(FORBIDDEN);

    state.store = new Map(ownerCookies);
    const listed = (await details('GET')).json as {
      details: { id: string; title: string; scale: string }[];
    };
    expect(listed.details.map((d) => [d.title, d.scale])).toEqual([['Shower curb', 'nts']]);

    state.store = new Map(ownerCookies);
    const dup = await details('POST', { duplicateOf: mine });
    expect(dup.res.status).toBe(201);
    const copy = (dup.json as { detail: { id: string; title: string; scale: string } }).detail;
    expect(copy).toEqual(expect.objectContaining({ title: 'Shower curb (copy)', scale: 'nts' }));
    expect(emitMock).toHaveBeenLastCalledWith(
      'library.item_created',
      { itemId: copy.id, kind: 'detail' },
      expect.anything(),
    );

    state.store = new Map(ownerCookies);
    expect((await details('POST', { duplicateOf: theirs })).json).toEqual(
      err('library_item_not_found'),
    );

    state.store = new Map(ownerCookies);
    const renamed = await detail('PATCH', copy.id, { title: 'Curb at bench' });
    expect((renamed.json as { detail: { title: string } }).detail.title).toBe('Curb at bench');
    expect(emitMock).toHaveBeenLastCalledWith(
      'library.item_updated',
      { itemId: copy.id, kind: 'detail', fields: ['name'] },
      expect.anything(),
    );
    state.store = new Map(ownerCookies);
    expect((await detail('PATCH', copy.id, { title: '  ' })).json).toEqual(
      err('library_name_required'),
    );
    state.store = new Map(ownerCookies);
    expect((await detail('PATCH', theirs, { title: 'Mine' })).json).toEqual(
      err('library_item_not_found'),
    );

    state.store = new Map(ownerCookies);
    expect((await detail('DELETE', theirs)).json).toEqual(err('library_item_not_found'));
    state.store = new Map(ownerCookies);
    expect((await detail('DELETE', copy.id)).json).toEqual({ deleted: copy.id });
    expect(emitMock).toHaveBeenLastCalledWith(
      'library.item_deleted',
      { itemId: copy.id, kind: 'detail', name: 'Curb at bench' },
      expect.anything(),
    );
  });

  it('usage: 403 without the switch, 400 for a bad query, else the count', async () => {
    const id = randomUUID();
    state.store = new Map(plainCookies);
    expect((await usage(`?kind=part&id=${id}`)).json).toEqual(FORBIDDEN);
    state.store = new Map(ownerCookies);
    expect((await usage(`?kind=note&id=${id}`)).json).toEqual(err('invalid_input'));
    state.store = new Map(ownerCookies);
    expect((await usage('?kind=part&id=nope')).json).toEqual(err('invalid_input'));
    state.store = new Map(ownerCookies);
    expect((await usage(`?kind=part&id=${id}`)).json).toEqual({ count: 0 });
  });
});

// EZD-814 (S15h "Open launches the Detail editor (S10)"; vault/build/assumptions/EZD-814.md Settled "S15h Open and
// Add": library mode reads and saves the row with the Libraries switch; Settled "Save to company library": no
// placement, underlay or extrusions in a library row). Expected values: the Settled rows and the fixture's own rows.
describe('EZD-814 library mode: read and save a library detail', () => {
  let tenant = '';
  let other = '';
  let ownerCookies: Map<string, string>;
  let plainCookies: Map<string, string>;
  let otherCookies: Map<string, string>;

  beforeAll(async () => {
    tenant = await createTenant();
    other = await createTenant();
    const owner = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, owner.membershipId, ['settings_libraries']);
    const plain = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, plain.membershipId, ['settings_company']);
    const otherOwner = await createMember({ tenantId: other, scope: 'all' });
    await setPermissions(other, otherOwner.membershipId, ['settings_libraries']);
    ownerCookies = await cookiesFor(owner.email);
    plainCookies = await cookiesFor(plain.email);
    otherCookies = await cookiesFor(otherOwner.email);
  }, 180000);

  afterEach(() => {
    vi.resetModules();
    emitMock.mockClear();
  });

  const content = (title: string): DetailData => ({
    ...newDetailData({
      number: 2,
      title,
      scale: '3',
      start: 'blank',
      layerId: randomUUID(),
      layerName: 'Layer 1',
    }),
    sheet: 'A-4.1',
    placement: { sheet: 'A-4.1', position: { x: 1, y: 1 } },
  });

  async function call(
    method: 'GET' | 'PUT',
    id: string,
    cookies: Map<string, string>,
    body?: unknown,
  ) {
    state.store = new Map(cookies);
    const mod = await import('./details/[id]/route');
    const req = new Request(`http://localhost/api/settings/libraries/details/${id}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const ctx = { params: Promise.resolve({ id }) };
    const res = method === 'GET' ? await mod.GET(req, ctx) : await mod.PUT(req, ctx);
    return { res, json: (await parse(res)) as Record<string, unknown> };
  }

  const stored = async (id: string) =>
    (
      await harnessSql()<{ tenant_id: string; title: string; scale: string; data: DetailData }[]>`
        select tenant_id, title, scale, data from public.detail where id = ${id}::uuid`
    )[0];

  it('Add: PUT to a new id makes the row (201, library.item_created); PUT again replaces its content (200)', async () => {
    const id = randomUUID();
    const made = await call('PUT', id, ownerCookies, { data: content('Shower curb') });
    expect(made.res.status).toBe(201);
    const row = await stored(id);
    expect([row.tenant_id, row.title, row.scale]).toEqual([tenant, 'Shower curb', '3']);
    expect(row.data.placement).toBeNull();
    expect(row.data.sheet).toBe('A-4');
    expect(emitMock).toHaveBeenCalledWith(
      'library.item_created',
      { itemId: id, kind: 'detail' },
      expect.objectContaining({ tenantId: tenant }),
    );
    emitMock.mockClear();
    const saved = await call('PUT', id, ownerCookies, { data: content('Shower curb, tall') });
    expect(saved.res.status).toBe(200);
    expect((await stored(id)).title).toBe('Shower curb, tall');
    expect(emitMock).toHaveBeenCalledWith(
      'library.item_updated',
      { itemId: id, kind: 'detail', fields: ['data'] },
      expect.objectContaining({ tenantId: tenant }),
    );

    const read = await call('GET', id, ownerCookies);
    expect(read.res.status).toBe(200);
    const detail = read.json.detail as { id: string; data: DetailData };
    expect(detail.id).toBe(id);
    expect(detail.data.title).toBe('Shower curb, tall');
    expect(Array.isArray(read.json.parts)).toBe(true);
    expect((await call('GET', 'new', ownerCookies)).json.detail).toBeNull();
  });

  it('403 without the switch, 400 for content that is not a detail, 404 for another company’s row', async () => {
    const id = randomUUID();
    expect((await call('PUT', id, ownerCookies, { data: content('Niche') })).res.status).toBe(201);
    expect((await call('GET', id, plainCookies)).res.status).toBe(403);
    expect((await call('PUT', id, plainCookies, { data: content('x') })).res.status).toBe(403);
    expect((await call('PUT', id, ownerCookies, { data: { title: 'x' } })).res.status).toBe(400);
    expect((await call('GET', id, otherCookies)).res.status).toBe(404);
    expect((await call('PUT', id, otherCookies, { data: content('Taken') })).res.status).toBe(404);
    expect((await stored(id)).title).toBe('Niche');
    expect((await stored(id)).tenant_id).toBe(tenant);
    expect((await call('GET', 'nope', ownerCookies)).res.status).toBe(404);
  });
});
