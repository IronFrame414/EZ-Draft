// EZD-2149 AC-EZD-2149-2: auditRls reads the repository files once and the catalog on every call, so a
// table made after the first call is still reported. T16 (rls.audit.test.ts, locked) runs nine audits in
// one test; before this each one re-read every app test file and re-parsed every migration per table, and
// on a busy machine the test ran past the 15 s testTimeout ("Test timed out in 15000ms").
// The probe name appears below only inside SQL and in expectations, never in a tenant-isolation helper
// call, and its migration grant does not exist, so both repository-file codes apply to it.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auditRls, repoScanStats } from './audit';
import { holdJobQueueSharedForFile } from '../jobs/queue-lock';
import { adminSql, withRollback, type Sql } from './db';

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const PROBE = 'ezd2149_probe';

// EZD-2095: audit.ts imports the test-only function list (a function that makes a job), so the coverage
// check asks this file to hold the shared job-queue lock.
holdJobQueueSharedForFile();

describe('EZD-2149 audit reads repository files once', () => {
  let sql: Sql;

  beforeAll(() => {
    sql = adminSql();
  });

  afterAll(async () => {
    await sql.end({ timeout: 5 });
  });

  it('nine audits in one transaction read the files once and still see each catalog change', async () => {
    await withRollback(sql, async (tx) => {
      const codes = async () =>
        (await auditRls(tx, { repoRoot }))
          .filter((p) => p.table === PROBE)
          .map((p) => p.code)
          .sort();

      // First call: the real schema is clean (EZD-006 T15) and the probe does not exist yet.
      expect(await auditRls(tx, { repoRoot })).toEqual([]);
      const reads = repoScanStats.reads;

      await tx.unsafe(`create table public.${PROBE} (id uuid primary key, tenant_id uuid)`);
      // EZD-006 Step 6 codes for a bare table with tenant_id and no project_id, no grants to API roles.
      expect(await codes()).toEqual(
        [
          'rls_disabled',
          'no_policy',
          'no_tenant_index',
          'no_isolation_test',
          'grants_not_explicit',
          'authenticated_grants_mismatch',
          'service_role_grants_missing',
        ].sort(),
      );

      await tx.unsafe(`alter table public.${PROBE} enable row level security`);
      await tx.unsafe(
        `create policy ${PROBE}_select on public.${PROBE} for select to authenticated using (tenant_id = (select private.tenant_id()))`,
      );
      await tx.unsafe(`create index on public.${PROBE} (tenant_id)`);
      await tx.unsafe(
        `grant select, insert, update, delete on public.${PROBE} to authenticated, service_role`,
      );
      // EZD-190: authenticated can now touch the table, so the gate policy is asked for. The two
      // repository-file codes stay: no isolation test names the probe and no migration grants on it.
      const settled = ['api_gate_policy_missing', 'grants_not_explicit', 'no_isolation_test'];
      for (let i = 0; i < 6; i++) expect(await codes(), `call ${i + 3}`).toEqual(settled);

      await tx.unsafe(`drop table public.${PROBE}`);
      expect(await auditRls(tx, { repoRoot })).toEqual([]);
      expect(repoScanStats.reads).toBe(reads);
    });
  });
});
