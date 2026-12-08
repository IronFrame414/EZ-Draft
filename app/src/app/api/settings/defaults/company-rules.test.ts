// EZD-2034 (AC-EZD-2034-1, -4; S15d Permissions "Manage users and settings", Events "tenant.defaults_updated";
// Q-0697 03): the Company rules switches and values save like other Defaults. A member with settings_defaults saves
// them and tenant.defaults_updated names the keys; a member without it gets 403 and nothing changes; a value of the
// wrong type is refused. No table or policy is added (the values live in tenant.defaults), and another company can
// neither read nor change them. Set up as route.test.ts (EZD-116) is.
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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
import { createSessionClient, type SessionCookieJar } from '../../../../server/auth/supabase-server';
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
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

async function patch(body: unknown) {
  const { PATCH } = await import('./route');
  const res = await PATCH(
    new Request('http://localhost/api/settings/defaults', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    }),
  );
  return { res, json: await json(res) };
}

async function get() {
  const { GET } = await import('./route');
  const res = await GET();
  return { res, json: await json(res) };
}

describe('EZD-2034 Company rules in /api/settings/defaults', () => {
  let tenant = '';
  let tenantB = '';
  let owner: Member;
  let ownerCookies: Map<string, string>;
  let crewCookies: Map<string, string>;
  let ownerBCookies: Map<string, string>;
  const storedOf = async (id: string) =>
    (await harnessSql()`select defaults from public.tenant where id = ${id}::uuid`)[0].defaults as Record<
      string,
      unknown
    >;

  beforeAll(async () => {
    tenant = await createTenant();
    tenantB = await createTenant();
    owner = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, owner.membershipId, ['settings_defaults', 'view_projects']);
    const crew = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, crew.membershipId, ['view_projects']);
    const ownerB = await createMember({ tenantId: tenantB, scope: 'all' });
    await setPermissions(tenantB, ownerB.membershipId, ['settings_defaults', 'view_projects']);
    ownerCookies = await cookiesFor(owner.email);
    crewCookies = await cookiesFor(crew.email);
    ownerBCookies = await cookiesFor(ownerB.email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
    emitMock.mockClear();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('the effective values: every rule on, sharing off, 2 spare spaces', async () => {
    state.store = new Map(crewCookies);
    const r = await get();
    expect(r.res.status).toBe(200);
    const eff = (r.json as { effective: Record<string, unknown> }).effective;
    for (let i = 1; i <= 10; i++) expect(eff[`company_rule_c${String(i).padStart(2, '0')}`]).toBe(true);
    expect(eff.company_rule_dw_disposal_shared).toBe(false);
    expect(eff.company_rule_spare_spaces).toBe(2);
  });

  it('a member without settings_defaults cannot turn a rule off (403); nothing is stored or emitted', async () => {
    state.store = new Map(crewCookies);
    const p = await patch({ changes: { company_rule_c01: false } });
    expect(p.res.status).toBe(403);
    expect(await storedOf(tenant)).toEqual({});
    expect(emitMock).not.toHaveBeenCalled();
  });

  it('the owner turns rules off and sets the values; tenant.defaults_updated names the keys', async () => {
    state.store = new Map(ownerCookies);
    const p = await patch({
      changes: { company_rule_c01: false, company_rule_dw_disposal_shared: true, company_rule_spare_spaces: 4 },
    });
    expect(p.res.status).toBe(200);
    expect(await storedOf(tenant)).toEqual({
      company_rule_c01: false,
      company_rule_dw_disposal_shared: true,
      company_rule_spare_spaces: 4,
    });
    expect(emitMock).toHaveBeenCalledTimes(1);
    expect(emitMock).toHaveBeenCalledWith(
      'tenant.defaults_updated',
      { keys: ['company_rule_c01', 'company_rule_dw_disposal_shared', 'company_rule_spare_spaces'] },
      { tenantId: tenant, actorId: owner.appUserId },
    );
  });

  it('a value of the wrong type or out of range is refused and nothing changes', async () => {
    const before = await storedOf(tenant);
    for (const changes of [{ company_rule_c02: 'off' }, { company_rule_spare_spaces: 11 }, { company_rule_spare_spaces: 1.5 }]) {
      state.store = new Map(ownerCookies);
      expect((await patch({ changes })).res.status, JSON.stringify(changes)).toBe(400);
    }
    expect(await storedOf(tenant)).toEqual(before);
    // The database refuses the wrong JSON type too (private.defaults_key_type, 20261208120000).
    state.store = new Map(ownerCookies);
    const rpc = await createSessionClient(jarOver(new Map(ownerCookies))).rpc('update_tenant_defaults', {
      p_set: { company_rule_c03: 1 } as never,
      p_remove: [],
    });
    expect(rpc.error?.code).toBe('22023');
    expect(await storedOf(tenant)).toEqual(before);
  });

  it('AC-EZD-2034-4: another company can neither read nor change these switches (no table or policy added; they live in tenant.defaults)', async () => {
    const aBefore = await storedOf(tenant);
    state.store = new Map(ownerBCookies);
    const p = await patch({ changes: { company_rule_c01: true, company_rule_c05: false } });
    expect(p.res.status).toBe(200);
    expect(await storedOf(tenant)).toEqual(aBefore);
    expect(await storedOf(tenantB)).toEqual({ company_rule_c01: true, company_rule_c05: false });
    state.store = new Map(ownerBCookies);
    const read = await createSessionClient(jarOver(new Map(ownerBCookies))).from('tenant').select('id, defaults').eq('id', tenant);
    expect(read.data ?? []).toEqual([]);
    state.store = new Map(ownerBCookies);
    const g = await get();
    expect((g.json as { stored: object }).stored).toEqual({ company_rule_c01: true, company_rule_c05: false });
  });
});
