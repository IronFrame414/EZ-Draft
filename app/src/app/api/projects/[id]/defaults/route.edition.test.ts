// EZD-2118 (AC-EZD-2118-1, -3; Q-0765; S06 status bar "code edition"): the project's code edition rides with the
// model load and with the defaults re-read, so the electrical status bar shows it and follows a date change. next/
// headers is mocked and members sign in as in app/src/app/api/settings/defaults/route.test.ts. Expected values:
// Q-0765: on an automatic project a permit application date on or after 12/31/2026 gives FBC 9th ed. with NEC 2023
// (fbc9_nec2023), an earlier date FBC 8th ed. with NEC 2020 (fbc8_nec2020); a hand-picked edition is kept whatever
// the date.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setPermissions } from '../../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
} from '../../../../../../test-harness/rls/fixtures';
import { createSessionClient, type SessionCookieJar } from '../../../../../server/auth/supabase-server';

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

async function createProject(name: string): Promise<string> {
  const { POST } = await import('../../route');
  const res = await POST(
    new Request('http://localhost/api/projects', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, address: '1 Oak', type: 'kitchen', customerId: null, scopeOfWork: '' }),
    }),
  );
  expect(res.status).toBe(201);
  return ((await res.json()) as { project: { id: string } }).project.id;
}

async function defaultsEdition(id: string): Promise<unknown> {
  const { GET } = await import('./route');
  const res = await GET(new Request(`http://localhost/api/projects/${id}/defaults`), {
    params: Promise.resolve({ id }),
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { edition?: unknown }).edition;
}

async function modelEdition(id: string): Promise<unknown> {
  const { GET } = await import('../model/route');
  const res = await GET(new Request(`http://localhost/api/projects/${id}/model`), {
    params: Promise.resolve({ id }),
  });
  expect(res.status).toBe(200);
  return ((await res.json()) as { codeEdition?: unknown }).codeEdition;
}

describe('EZD-2118 the project code edition with the load and the defaults re-read', () => {
  let tenant = '';
  let cookies: Map<string, string>;
  const signedIn = () => {
    state.store = new Map(cookies);
  };

  beforeAll(async () => {
    tenant = await createTenant();
    const owner = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, owner.membershipId, ['create_projects', 'view_projects', 'edit_model']);
    cookies = await cookiesFor(owner.email);
    // Q-0765: the company default is By permit date (automatic), so a new project's edition follows its date.
    await harnessSql()`update public.tenant set code_edition = 'by_permit_date' where id = ${tenant}::uuid`;
  }, 180000);

  afterEach(() => {
    state.store = new Map();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('AC-1, AC-3: an automatic project follows its permit date across 12/31/2026; a hand-picked edition is kept', async () => {
    signedIn();
    const id = await createProject('Edition by date');

    await harnessSql()`update public.project set permit_application_date = '2026-12-30' where id = ${id}::uuid`;
    signedIn();
    expect(await defaultsEdition(id)).toBe('fbc8_nec2020');
    signedIn();
    expect(await modelEdition(id)).toBe('fbc8_nec2020');

    await harnessSql()`update public.project set permit_application_date = '2026-12-31' where id = ${id}::uuid`;
    signedIn();
    expect(await defaultsEdition(id)).toBe('fbc9_nec2023');
    signedIn();
    expect(await modelEdition(id)).toBe('fbc9_nec2023');

    // A hand-picked 8th Edition with a 2027 date stays the 8th Edition.
    await harnessSql()`
      update public.project
      set code_edition_auto = false, code_edition = 'fbc8_nec2020', permit_application_date = '2027-01-05'
      where id = ${id}::uuid`;
    signedIn();
    expect(await defaultsEdition(id)).toBe('fbc8_nec2020');
    signedIn();
    expect(await modelEdition(id)).toBe('fbc8_nec2020');
  });
});
