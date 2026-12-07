// EZD-1710 (S15g; Settled "Permission", "AC-1 every registered rule", "Editing a verified rule's section"). next/headers
// is mocked and members sign in as in app/src/app/api/settings/code-edition/route.test.ts. Expected values: Q-0210 and
// the Settled Permission row (settings_code_edition views the list and marks rules; 403 without it), 09c "1,248 rules".
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { setPermissions } from '../../../../../test-harness/permissions/grant';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  harnessSql,
} from '../../../../../test-harness/rls/fixtures';
import { createSessionClient, type SessionCookieJar } from '../../../../server/auth/supabase-server';
import { CODE_RULE_SETS } from '../../../../lib/code-check/registry';
import type { RuleListRow } from '../../../../lib/code-check/rule-list';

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
  const { data: link, error: linkError } = await adminDb().auth.admin.generateLink({ type: 'magiclink', email });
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

async function list() {
  const { GET } = await import('./route');
  const res = await GET();
  return { res, json: (await res.json()) as { rules: RuleListRow[]; userName: string | null } };
}

async function review(method: 'POST' | 'PATCH', ruleId: string, body: unknown) {
  const route = await import('./[ruleId]/route');
  const res = await route[method](
    new Request(`http://localhost/api/settings/code-rules/${ruleId}`, {
      method,
      headers: { 'content-type': 'application/json' },
      body: typeof body === 'string' ? body : JSON.stringify(body),
    }),
    { params: Promise.resolve({ ruleId }) },
  );
  return { res, json: (await res.json()) as Record<string, unknown> };
}

const FORBIDDEN = { error: { code: 'permission_denied', message_key: 'error.not_authorized' } };
const INVALID = { error: { code: 'invalid_input', message_key: 'error.invalid_input' } };

describe('EZD-1710 /api/settings/code-rules', () => {
  let tenant = '';
  let ownerName = '';
  let ownerCookies: Map<string, string>;
  let crewCookies: Map<string, string>;

  beforeAll(async () => {
    tenant = await createTenant();
    const owner = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, owner.membershipId, ['settings_code_edition', 'view_projects']);
    const crew = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, crew.membershipId, ['view_projects']);
    ownerName = 'Pat Reviewer';
    await harnessSql()`update public.app_user set name = ${ownerName} where id = ${owner.appUserId}::uuid`;
    ownerCookies = await cookiesFor(owner.email);
    crewCookies = await cookiesFor(crew.email);
  }, 180000);

  afterEach(() => {
    state.store = new Map();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('GET lists every registered rule with the signed-in name', async () => {
    state.store = new Map(ownerCookies);
    const { res, json } = await list();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(new Set(json.rules.map((r) => r.id))).toEqual(new Set(CODE_RULE_SETS.flatMap((s) => s.rules.map((r) => r.id))));
    expect(json.rules.filter((r) => r.code !== 'company')).toHaveLength(1248);
    expect(json.userName).toBe(ownerName);
  });

  it('every method is refused without settings_code_edition', async () => {
    state.store = new Map(crewCookies);
    expect((await list()).res.status).toBe(403);
    const post = await review('POST', 'R3-049', {});
    expect([post.res.status, post.json]).toEqual([403, FORBIDDEN]);
    const patch = await review('PATCH', 'R3-049', { sectionNext: '', note: '' });
    expect([patch.res.status, patch.json]).toEqual([403, FORBIDDEN]);
  });

  it('POST marks the rule verified; PATCH with a new section clears it', async () => {
    state.store = new Map(ownerCookies);
    const post = await review('POST', 'R3-049', { note: 'Checked p. 3-11' });
    expect(post.res.status).toBe(200);
    expect(post.json).toMatchObject({ ruleId: 'R3-049', note: 'Checked p. 3-11', sectionNext: null });
    expect(post.json.verifiedAt).toEqual(expect.any(String));
    const after = (await list()).json.rules.find((r) => r.id === 'R3-049');
    expect(after).toMatchObject({ verifiedByName: ownerName, reviewNote: 'Checked p. 3-11' });

    const patch = await review('PATCH', 'R3-049', { sectionNext: 'R304.1.1', note: 'Checked p. 3-11' });
    expect(patch.res.status).toBe(200);
    expect(patch.json).toMatchObject({ ruleId: 'R3-049', verifiedAt: null, sectionNext: 'R304.1.1' });
  });

  it('a company rule can be marked verified too', async () => {
    state.store = new Map(ownerCookies);
    expect((await review('POST', 'BC-001', {})).res.status).toBe(200);
  });

  it('an id the registry does not hold, or a bad body, is invalid input', async () => {
    state.store = new Map(ownerCookies);
    const unknown = await review('POST', 'ZZ-999', {});
    expect([unknown.res.status, unknown.json]).toEqual([400, INVALID]);
    const notJson = await review('PATCH', 'R3-049', '{');
    expect([notJson.res.status, notJson.json]).toEqual([400, INVALID]);
    const missing = await review('PATCH', 'R3-049', { note: '' });
    expect([missing.res.status, missing.json]).toEqual([400, INVALID]);
  });
});
