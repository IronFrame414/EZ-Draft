// EZD-1215 (vault/build/assumptions/EZD-1215.md Settled "Where the composer lives", "Finish offers"; route order as
// EZD-111's D-Route order): GET send-composer and POST / PUT / DELETE finish-offers. Expected: 401 signed out; 403
// `error.not_authorized` without Send to client; 404 `project_not_found` for a malformed id and for a project out of a
// listed member's scope; 400 `invalid_input` for a bad body (a sixth item, a 61-character label); then the answers:
// the composer by name only, the finish offer created (201), changed (200, 404 `offer_not_found` for an unknown id) and
// removed. Same sign-in and mocks as ../sends/route.test.ts.
import { randomUUID } from 'node:crypto';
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


async function composer(id: string): Promise<{ res: Response; json: unknown }> {
  const { GET } = await import('./route');
  const res = await GET(new Request(`http://localhost/api/projects/${id}/send-composer`), {
    params: Promise.resolve({ id }),
  });
  return { res, json: await read(res) };
}

async function finish(
  method: 'POST' | 'PUT' | 'DELETE',
  id: string,
  body: unknown,
): Promise<{ res: Response; json: unknown }> {
  const mod = await import('../finish-offers/route');
  const res = await mod[method](
    new Request(`http://localhost/api/projects/${id}/finish-offers`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ id }) },
  );
  return { res, json: await read(res) };
}

const use = (cookies: Map<string, string> | null) => {
  state.store = new Map(cookies ?? []);
};

describe('EZD-1215 composer routes', () => {
  let tenant = '';
  let project = '';
  let other = '';
  let item = '';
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
    [{ id: item }] = await harnessSql()<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name, unit_cost, sell_price, markup_pct)
      values (${tenant}::uuid, 'hardware', 'Bar pull', 10, 20, 100) returning id`;
  }, 180000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('refuses in order: signed out, no Send to client, malformed id, out of scope, bad body', async () => {
    use(null);
    expect((await composer(project)).res.status).toBe(401);
    expect((await finish('POST', project, { label: 'Hardware', items: [item] })).res.status).toBe(401);
    use(plainCookies);
    expect(await composer(project)).toMatchObject({ res: { status: 403 }, json: FORBIDDEN });
    expect((await finish('POST', project, { label: 'Hardware', items: [item] })).json).toEqual(FORBIDDEN);
    use(senderCookies);
    expect((await composer('nope')).json).toEqual(NOT_FOUND);
    expect((await finish('DELETE', 'nope', { offerId: randomUUID() })).json).toEqual(NOT_FOUND);
    use(listedCookies);
    expect((await composer(other)).res.status).toBe(404);
    expect((await finish('POST', other, { label: 'Hardware', items: [item] })).res.status).toBe(404);
    use(senderCookies);
    for (const bad of [
      '{',
      { label: 'Hardware', items: [] },
      { label: 'Hardware', items: Array.from({ length: 5 }, () => randomUUID()) },
      { label: 'x'.repeat(61), items: [item] },
      { label: 'Hardware', items: [item], extra: 1 },
    ]) {
      const r = await finish('POST', project, bad);
      expect(r.res.status).toBe(400);
      expect(r.json).toEqual(INVALID);
    }
  });

  it('creates, lists by name only, changes and removes a finish offer', async () => {
    use(senderCookies);
    const made = await finish('POST', project, { label: 'Hardware', items: [item] });
    expect(made.res.status).toBe(201);
    const offer = (made.json as { offer: { id: string; label: string; items: string[] } }).offer;
    expect(offer).toMatchObject({ label: 'Hardware', items: [item] });

    const listed = await composer(project);
    expect(listed.res.status).toBe(200);
    const c = (listed.json as { composer: { offers: unknown[]; renders: unknown[] } }).composer;
    expect(c.offers).toEqual([{ id: offer.id, kind: 'finish', label: 'Hardware', items: [{ id: item, name: 'Bar pull' }] }]);
    expect(JSON.stringify(listed.json)).not.toMatch(/price|cost|sell|markup/i);

    const changed = await finish('PUT', project, { offerId: offer.id, label: 'Pulls', items: [item] });
    expect(changed.res.status).toBe(200);
    expect((changed.json as { offer: { label: string } }).offer.label).toBe('Pulls');
    const unknown = await finish('PUT', project, { offerId: randomUUID(), label: 'Pulls', items: [item] });
    expect(unknown.res.status).toBe(404);
    expect((unknown.json as { error: { code: string } }).error.code).toBe('offer_not_found');

    expect(await finish('DELETE', project, { offerId: offer.id })).toMatchObject({ res: { status: 200 }, json: { ok: true } });
    expect((await finish('DELETE', project, { offerId: offer.id })).res.status).toBe(404);
  });
});
