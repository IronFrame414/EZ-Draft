// EZD-1705 AC-EZD-1705-1 ("every table has an RLS policy and a cross-tenant read returns zero rows";
// vault/build/assumptions/EZD-1705.md Settled "AC-1"): the policy part is EZD-006's audit (rls.audit.test.ts, run
// as it is), restated here as one direct catalog check. The sweep: company A's fixture rows are seeded, then a member
// of company B, signed in and going through the server gate exactly as the app does, reads every public table or
// view that has a tenant_id column. Tables come from pg_class, not a list, so a later table is covered. System-wide
// tables (TENANTLESS_TABLES) have no tenant_id and are skipped by the query itself. A table the API role may not read
// at all answers 42501, which is zero rows too. Which other companies' rows exist at sweep time depends on the test
// files running beside this one, so A's seed covers a fixed set of tables (project, customer, versions, sends, catalog,
// allowances, price snapshot, option cost lines, field pack and its job) and the test checks, before B reads, that each
// of them holds a foreign row; the failure message lists every table that had one. EZD-006's per-table isolation tests
// (describeTenantIsolation, enforced by rls.audit) are the complementary proof for each table on its own.
import { randomUUID } from 'node:crypto';
import { seedFieldPack } from '../../../e2e/fixtures/field-pack';
import { holdJobQueueShared } from '../../../test-harness/jobs/queue-lock';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { TENANTLESS_TABLES } from '../../../test-harness/rls/tenancy-exemptions';

const PRIVILEGE = '42501';

describe('EZD-1705 cross-tenant read sweep @security', () => {
  let tA = '';
  let tB = '';
  let pB = '';
  let b: Session;
  const seeded: Record<string, string> = {};
  let release: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    release = await holdJobQueueShared();
    tA = await createTenant();
    tB = await createTenant();
    const [pA] = (await createProjects(tA, 1)) as [string];
    [pB] = (await createProjects(tB, 1)) as [string];
    seeded.project = pA;
    const sql = harnessSql();
    const [c] = await sql<{ id: string }[]>`
      insert into public.customer (tenant_id, name, email)
      values (${tA}::uuid, 'Jo Sweep', ${`jo-${randomUUID().slice(0, 8)}@example.com`}) returning id`;
    seeded.customer = c!.id;
    const [v] = await sql<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${pA}::uuid, ${tA}::uuid, '{}'::jsonb, 1) returning id`;
    seeded.model_version = v!.id;
    const [s] = await sql<{ id: string }[]>`
      insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at)
      values (${tA}::uuid, ${pA}::uuid, ${v!.id}::uuid, 'client', '["jo@example.com"]'::jsonb,
        ${'0'.repeat(63) + '1'}, now() + interval '1 day') returning id`;
    seeded.sent_package = s!.id;
    const [i] = await sql<{ id: string }[]>`
      insert into public.catalog_item (tenant_id, category, name, unit_cost, sell_price)
      values (${tA}::uuid, 'cabinets', 'Sweep Door', 300.00, 450.00) returning id`;
    seeded.catalog_item = i!.id;
    const [ac] = await sql<{ id: string }[]>`
      insert into public.allowance_category (tenant_id, name) values (${tA}::uuid, 'Tile') returning id`;
    seeded.allowance_category = ac!.id;
    const [ab] = await sql<{ id: string }[]>`
      insert into public.allowance_budget (tenant_id, project_id, allowance_category_id, budget_amount)
      values (${tA}::uuid, ${pA}::uuid, ${ac!.id}::uuid, 1000.00) returning id`;
    seeded.allowance_budget = ab!.id;
    const [ps] = await sql<{ id: string }[]>`
      insert into public.project_price_snapshot (tenant_id, project_id, catalog_item_id, unit_cost, sell_price)
      values (${tA}::uuid, ${pA}::uuid, ${i!.id}::uuid, 300.00, 450.00) returning id`;
    seeded.project_price_snapshot = ps!.id;
    const [cl] = await sql<{ id: string }[]>`
      insert into public.design_option_cost_line (tenant_id, project_id, option_id, item, qty, unit_cost)
      values (${tA}::uuid, ${pA}::uuid, ${randomUUID()}::uuid, 'Labor', 1, 100.00) returning id`;
    seeded.design_option_cost_line = cl!.id;
    const pack = await seedFieldPack(sql, { tenantId: tA, projectId: pA, rooms: ['Kitchen'], taskCount: 1 });
    seeded.field_task = pack.taskIds[0]!;
    seeded.field_pack_issue = pack.issueId;
    const [job] = await sql<{ id: string }[]>`
      select pdf_job_id as id from public.field_pack_issue where id = ${pack.issueId}::uuid`;
    seeded.job = job!.id;
    await createMember({ tenantId: tA, scope: 'all' });
    const memberB = await createMember({ tenantId: tB, scope: 'all' });
    b = await signIn(memberB.email);
  }, 120000);

  afterAll(async () => {
    try {
      await harnessSql()`delete from public.job where tenant_id = ${tA}::uuid`;
      await harnessSql()`delete from public.sent_package where tenant_id = ${tA}::uuid`;
      await cleanup();
    } finally {
      await release?.();
      await closeHarness();
    }
  });

  it('every public table has row-level security on and at least one policy', async () => {
    const rows = await harnessSql()<{ name: string; rls: boolean; policies: number }[]>`
      select c.relname as name, c.relrowsecurity as rls,
        (select count(*)::int from pg_policies p where p.schemaname = 'public' and p.tablename = c.relname) as policies
      from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'public' and c.relkind in ('r', 'p')
      order by 1`;
    expect(rows.length).toBeGreaterThan(50);
    expect(rows.filter((r) => !r.rls || r.policies === 0).map((r) => r.name)).toEqual([]);
  });

  it('the reader is real: B reads its own project and the admin sees each seeded row of A', async () => {
    const own = await b.serverDb.from('project').select('id').eq('id', pB);
    expect(own.error).toBeNull();
    expect(own.data).toEqual([{ id: pB }]);
    for (const [table, id] of Object.entries(seeded)) {
      const { data, error } = await adminDb().from(table).select('id').eq('id', id);
      expect(error, table).toBeNull();
      expect(data, table).toEqual([{ id }]);
      // The sweep's own query finds A's row when the reader may see it, so an empty answer for B means something.
      const swept = await adminDb().from(table).select('tenant_id').neq('tenant_id', tB).eq('id', id);
      expect(swept.data, table).toEqual([{ tenant_id: tA }]);
    }
  });

  it("B reads none of A's seeded rows", async () => {
    for (const [table, id] of Object.entries(seeded)) {
      const { data, error } = await b.serverDb.from(table).select('id').eq('id', id);
      if (error) expect(error.code, table).toBe(PRIVILEGE);
      else expect(data, table).toEqual([]);
    }
  });

  it('every tenant table and view answers B with zero rows of any other company', async () => {
    const tables = await harnessSql()<{ name: string }[]>`
      select c.relname as name
      from pg_class c
      join pg_namespace n on n.oid = c.relnamespace
      join pg_attribute a on a.attrelid = c.oid and a.attname = 'tenant_id' and not a.attisdropped
      where n.nspname = 'public' and c.relkind in ('r', 'p', 'v', 'm')
      order by 1`;
    const exempt = new Set(TENANTLESS_TABLES.map((t) => t.table));
    const names = tables.map((t) => t.name).filter((n) => !exempt.has(n));
    expect(names).toEqual(expect.arrayContaining(Object.keys(seeded)));

    // Before B reads: the tables that hold at least one row of another company (A's seed at the least).
    const foreign: string[] = [];
    for (const table of names) {
      const [row] = await harnessSql().unsafe(
        `select 1 from public.${'"' + table.replace(/"/g, '""') + '"'} where tenant_id <> $1::uuid limit 1`,
        [tB],
      );
      if (row) foreign.push(table);
    }
    expect(foreign, `tables with another company's rows: ${foreign.join(', ')}`).toEqual(
      expect.arrayContaining(Object.keys(seeded)),
    );

    const leaks: string[] = [];
    const unexpected: string[] = [];
    let readable = 0;
    for (const table of names) {
      const { data, error } = await b.serverDb.from(table).select('tenant_id').neq('tenant_id', tB).limit(5);
      if (error) {
        if (error.code !== PRIVILEGE) unexpected.push(`${table}: ${error.code}`);
        continue;
      }
      readable++;
      if ((data ?? []).length > 0) leaks.push(`${table}: ${(data ?? []).length} row(s)`);
    }
    expect(unexpected).toEqual([]);
    expect(leaks).toEqual([]);
    expect(readable).toBeGreaterThan(20);
  }, 120000);
});
