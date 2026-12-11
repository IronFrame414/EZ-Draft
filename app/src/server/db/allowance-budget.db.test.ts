// EZD-1618 AC-EZD-1618-3 ("Another company cannot read or change a project's allowance budgets (database test)";
// CLAUDE.md rule 4): allowance_budget RLS. Company A has a $3,000.00 Tile budget on its project; a member of company B
// (gate header on, all projects) cannot see, add, change or delete it, nor point a budget of its own at A's category;
// a member listed on another project of A does not see it; a browser client without the API gate is refused (42501).
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { describeTenantIsolation } from '../../../test-harness/rls/isolation';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';

describe('EZD-1618 allowance_budget RLS', () => {
  // The EZD-006 harness: A's row is invisible and unwritable to B. Each row gets a fresh category of A (one budget per
  // project and category).
  describeTenantIsolation('allowance_budget', {
    makeRow: async (t, ctx) => {
      const [cat] = await harnessSql()<{ id: string }[]>`
        insert into public.allowance_category (tenant_id, name) values (${t}::uuid, ${`Iso ${randomUUID().slice(0, 8)}`})
        returning id`;
      return { tenant_id: t, project_id: ctx.projectIds[0], allowance_category_id: cat!.id, budget_amount: 3000 };
    },
  });

  let tA = '';
  let tB = '';
  let pA = '';
  let pA2 = '';
  let pB = '';
  let tileA = '';
  let tileB = '';
  let budgetA = '';
  let a: Session;
  let b: Session;
  let listed: Session;

  const amountOf = async (id: string) =>
    (await harnessSql()<{ amount: string }[]>`select budget_amount::text as amount from public.allowance_budget where id = ${id}::uuid`)[0]
      ?.amount ?? null;

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA, pA2] = (await createProjects(tA, 2)) as [string, string];
    [pB] = (await createProjects(tB, 1)) as [string];
    const sql = harnessSql();
    tileA = (await sql<{ id: string }[]>`
      insert into public.allowance_category (tenant_id, name) values (${tA}::uuid, 'Tile') returning id`)[0]!.id;
    tileB = (await sql<{ id: string }[]>`
      insert into public.allowance_category (tenant_id, name) values (${tB}::uuid, 'Tile') returning id`)[0]!.id;
    budgetA = (await sql<{ id: string }[]>`
      insert into public.allowance_budget (tenant_id, project_id, allowance_category_id, budget_amount)
      values (${tA}::uuid, ${pA}::uuid, ${tileA}::uuid, 3000) returning id`)[0]!.id;
    a = await signIn((await createMember({ tenantId: tA, scope: 'all' })).email);
    b = await signIn((await createMember({ tenantId: tB, scope: 'all' })).email);
    listed = await signIn((await createMember({ tenantId: tA, scope: 'listed', listed: [pA2] })).email);
  }, 120000);

  afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  it('a member of the company reads and changes its own budget', async () => {
    const r = await a.serverDb.from('allowance_budget').select('id, budget_amount').eq('id', budgetA);
    expect(r.error).toBeNull();
    expect(r.data).toEqual([{ id: budgetA, budget_amount: 3000 }]);
    const u = await a.serverDb.from('allowance_budget').update({ budget_amount: 3500 }).eq('id', budgetA).select('id');
    expect(u.data).toEqual([{ id: budgetA }]);
    expect(await amountOf(budgetA)).toBe('3500.00');
    await harnessSql()`update public.allowance_budget set budget_amount = 3000 where id = ${budgetA}::uuid`;
  });

  it('AC-EZD-1618-3: another company cannot read the budgets', async () => {
    const r = await b.serverDb.from('allowance_budget').select('id, budget_amount');
    expect(r.error).toBeNull();
    expect(r.data).toEqual([]);
    const byProject = await b.serverDb.from('allowance_budget').select('id').eq('project_id', pA);
    expect(byProject.data).toEqual([]);
  });

  it('AC-EZD-1618-3: another company cannot change or delete them', async () => {
    const u = await b.serverDb.from('allowance_budget').update({ budget_amount: 1 }).eq('id', budgetA).select('id');
    expect(u.data ?? []).toEqual([]);
    const d = await b.serverDb.from('allowance_budget').delete().eq('id', budgetA).select('id');
    expect(d.data ?? []).toEqual([]);
    expect(await amountOf(budgetA)).toBe('3000.00');
  });

  it("AC-EZD-1618-3: another company cannot add a budget to A's project or point one at A's category", async () => {
    const onA = await b.serverDb
      .from('allowance_budget')
      .insert({ tenant_id: tA, project_id: pA, allowance_category_id: tileA, budget_amount: 1 });
    expect(onA.error?.code).toBe('42501');
    const asB = await b.serverDb
      .from('allowance_budget')
      .insert({ tenant_id: tB, project_id: pA, allowance_category_id: tileB, budget_amount: 1 });
    expect(asB.error).not.toBeNull();
    const crossCategory = await b.serverDb
      .from('allowance_budget')
      .insert({ tenant_id: tB, project_id: pB, allowance_category_id: tileA, budget_amount: 1 });
    expect(crossCategory.error?.code).toBe('23503');
    const [n] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.allowance_budget where project_id = ${pA}::uuid`;
    expect(n?.n).toBe(1);
  });

  it('a member listed on another project of the company does not see it', async () => {
    const r = await listed.serverDb.from('allowance_budget').select('id');
    expect(r.data).toEqual([]);
  });

  it('a browser client without the API gate is refused', async () => {
    const r = await a.browserDb.from('allowance_budget').select('budget_amount');
    expect(r.error?.code).toBe('42501');
  });

  it('a budget is at least 0 and one per project and category', async () => {
    const neg = await a.serverDb
      .from('allowance_budget')
      .insert({ tenant_id: tA, project_id: pA2, allowance_category_id: tileA, budget_amount: -1 });
    expect(neg.error?.code).toBe('23514');
    const dup = await a.serverDb
      .from('allowance_budget')
      .insert({ tenant_id: tA, project_id: pA, allowance_category_id: tileA, budget_amount: 5 });
    expect(dup.error?.code).toBe('23505');
  });
});
