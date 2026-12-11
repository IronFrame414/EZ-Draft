// EZD-1618 AC-EZD-1618-1 ("A member with See sell prices types a budget per allowance category in Project settings ›
// Allowances; a member without it sees no Allowances section and the routes return no amount"; Q-0793; 13b R2): GET and
// PUT /api/projects/[id]/allowance-budgets. Same sign-in and mocks as ../price-snapshots/route.test.ts. Expected values
// are the typed budgets themselves ($3,000.00 Tile, the AC-EZD-1618-2 amount).
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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

type Answer = { status: number; json: Record<string, unknown> };
const codeOf = (a: Answer) => (a.json as { error?: { code?: string } }).error?.code;
const jsonOf = async (res: Response): Promise<Answer> => ({
  status: res.status,
  json: (await res.json()) as Record<string, unknown>,
});

async function read(projectId: string): Promise<Answer> {
  const { GET } = await import('./route');
  return jsonOf(
    await GET(new Request(`http://localhost/api/projects/${projectId}/allowance-budgets`), {
      params: Promise.resolve({ id: projectId }),
    }),
  );
}

async function write(projectId: string, body: unknown): Promise<Answer> {
  const { PUT } = await import('./route');
  return jsonOf(
    await PUT(
      new Request(`http://localhost/api/projects/${projectId}/allowance-budgets`, {
        method: 'PUT',
        headers: { 'content-type': 'application/json' },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      }),
      { params: Promise.resolve({ id: projectId }) },
    ),
  );
}

describe('EZD-1618 allowance budget routes', () => {
  let tenant = '';
  let p1 = '';
  let p2 = '';
  let tile = '';
  let cabinets = '';
  let foreign = '';
  let p3 = '';
  const ids: Record<'sell' | 'noSell' | 'listed' | 'stranger', string> = { sell: '', noSell: '', listed: '', stranger: '' };
  const jars = new Map<string, Map<string, string>>();
  const as = (who: keyof typeof ids) => {
    state.store = new Map(jars.get(who));
  };
  const amountOf = async (projectId: string, category: string) => {
    const rows = await harnessSql()<{ amount: string }[]>`
      select budget_amount::text as amount from public.allowance_budget
      where project_id = ${projectId}::uuid and allowance_category_id = ${category}::uuid`;
    return rows[0]?.amount ?? null;
  };

  beforeAll(async () => {
    tenant = await createTenant();
    const other = await createTenant();
    [p1, p2] = (await createProjects(tenant, 2)) as [string, string];
    [p3] = (await createProjects(other, 1)) as [string];
    const sql = harnessSql();
    const cat = async (t: string, name: string) =>
      (await sql<{ id: string }[]>`
        insert into public.allowance_category (tenant_id, name) values (${t}::uuid, ${name}) returning id`)[0]!.id;
    tile = await cat(tenant, 'Tile');
    cabinets = await cat(tenant, 'Cabinets');
    foreign = await cat(other, 'Tile');
    const make = async (
      who: keyof typeof ids,
      perms: Parameters<typeof setPermissions>[2],
      opts: { scope?: 'all' | 'listed'; listed?: string[]; t?: string } = {},
    ) => {
      const t = opts.t ?? tenant;
      const m = await createMember({ tenantId: t, scope: opts.scope ?? 'all', listed: opts.listed ?? [] });
      await setPermissions(t, m.membershipId, perms);
      ids[who] = m.appUserId;
      jars.set(who, await cookiesFor(m.email));
    };
    await make('sell', ['view_projects', 'see_sell_prices']);
    await make('noSell', ['view_projects', 'edit_model', 'see_company_costs']);
    await make('listed', ['view_projects', 'see_sell_prices'], { scope: 'listed', listed: [p2] });
    await make('stranger', ['view_projects', 'see_sell_prices'], { t: other });
  }, 120000);

  afterEach(() => {
    state.store = new Map();
  });

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('AC-EZD-1618-1: a member with See sell prices types a budget per allowance category', async () => {
    as('sell');
    const empty = await read(p1);
    expect(empty.status).toBe(200);
    expect(empty.json).toEqual({
      categories: [
        { id: cabinets, name: 'Cabinets', budgetAmount: null },
        { id: tile, name: 'Tile', budgetAmount: null },
      ],
    });
    const saved = await write(p1, { budgets: [{ allowanceCategoryId: tile, budgetAmount: 3000 }] });
    expect(saved.status).toBe(200);
    expect(saved.json).toEqual({
      categories: [
        { id: cabinets, name: 'Cabinets', budgetAmount: null },
        { id: tile, name: 'Tile', budgetAmount: 3000 },
      ],
    });
    expect(await amountOf(p1, tile)).toBe('3000.00');
    const [row] = await harnessSql()<{ updated_by: string }[]>`
      select updated_by from public.allowance_budget where project_id = ${p1}::uuid`;
    expect(row?.updated_by).toBe(ids.sell);
    // A change, then a clear (null deletes the row).
    expect((await write(p1, { budgets: [{ allowanceCategoryId: tile, budgetAmount: 3500.5 }] })).status).toBe(200);
    expect(await amountOf(p1, tile)).toBe('3500.50');
    expect((await write(p1, { budgets: [{ allowanceCategoryId: tile, budgetAmount: null }] })).status).toBe(200);
    expect(await amountOf(p1, tile)).toBeNull();
    // The other project is untouched.
    expect(await amountOf(p2, tile)).toBeNull();
  });

  it('AC-EZD-1618-1: without See sell prices the routes refuse and return no amount', async () => {
    await harnessSql()`
      insert into public.allowance_budget (tenant_id, project_id, allowance_category_id, budget_amount)
      values (${tenant}::uuid, ${p2}::uuid, ${cabinets}::uuid, 1200)`;
    expect((await read(p2)).status).toBe(401);
    as('noSell');
    const got = await read(p2);
    expect(got.status).toBe(403);
    expect(codeOf(got)).toBe('permission_denied');
    expect(JSON.stringify(got.json)).not.toContain('1200');
    expect(JSON.stringify(got.json)).not.toMatch(/amount/i);
    const put = await write(p2, { budgets: [{ allowanceCategoryId: cabinets, budgetAmount: 1 }] });
    expect(put.status).toBe(403);
    expect(await amountOf(p2, cabinets)).toBe('1200.00');
  });

  it('refuses a bad body, a category of another company, a project out of scope or of another company', async () => {
    as('sell');
    for (const bad of [
      'nope',
      {},
      { budgets: [{ allowanceCategoryId: tile, budgetAmount: -1 }] },
      { budgets: [{ allowanceCategoryId: tile, budgetAmount: 10.005 }] },
      { budgets: [{ allowanceCategoryId: tile, budgetAmount: '3000' }] },
      { budgets: [{ allowanceCategoryId: 'x', amount: 1 }] },
      { budgets: [{ allowanceCategoryId: tile, budgetAmount: 1 }, { allowanceCategoryId: tile, budgetAmount: 2 }] },
    ]) {
      const r = await write(p1, bad);
      expect(r.status).toBe(400);
      expect(codeOf(r)).toBe('invalid_input');
    }
    const cross = await write(p1, { budgets: [{ allowanceCategoryId: foreign, budgetAmount: 10 }] });
    expect(cross.status).toBe(400);
    expect(codeOf(cross)).toBe('category_unavailable');
    expect(codeOf(await read('not-a-uuid'))).toBe('project_not_found');
    expect(codeOf(await read(p3))).toBe('project_not_found');
    expect(codeOf(await write(p3, { budgets: [{ allowanceCategoryId: tile, budgetAmount: 5 }] }))).toBe('project_not_found');
    as('listed');
    expect((await read(p1)).status).toBe(404);
    expect((await read(p2)).status).toBe(200);
    as('stranger');
    expect(codeOf(await read(p1))).toBe('project_not_found');
    expect(codeOf(await write(p1, { budgets: [{ allowanceCategoryId: foreign, budgetAmount: 5 }] }))).toBe('project_not_found');
    expect(await amountOf(p1, foreign)).toBeNull();
  });
});
