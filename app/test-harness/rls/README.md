# RLS policy test harness (EZD-006)

Source: vault/plans/EZD-006.md Steps 6 and 7; vault/tickets/README.md ("a tenant-isolation test in the EZD-006 harness"). Test-only code: nothing under `app/src/` imports it.

## A ticket that creates a table

1. Its migration adds `tenant_id`, enables RLS, adds the policies on the Step 5 template (helpers wrapped in `(select …)`), the `tenant_id` and `project_id` indexes, and explicit grants that name the table (`service_role` always; `authenticated` per `table-grants.ts`).
2. Its test file, inside its own top-level `describe('EZD-xxx …')` (check C9), calls `describeTenantIsolation('<table>', { makeRow })` from `app/test-harness/rls/isolation.ts`. `makeRow(tenantId, ctx)` returns one insertable row for that tenant; `ctx` holds tenant A's `projectIds`, its `member` and a `spareAppUserId`. The helper asserts that another tenant's member reads no row, cannot update or delete it, and cannot insert one. It cleans up its own rows.
3. The `@smoke` audit (`app/src/server/db/rls.audit.test.ts`, `auditRls`) fails the gate on a missing policy, index, isolation test or explicit grant.

## Exemptions

- A table without `tenant_id` needs an entry in `tenancy-exemptions.ts` (`TENANTLESS_TABLES`) with a reason and the matching line in `docs/architecture.md`; the security-reviewer approves it.
- A table whose `authenticated` privileges are narrower than select/insert/update/delete needs an entry in `table-grants.ts` (`TABLE_GRANTS`) with a reason.
- A `public` function callable by `anon` or `authenticated` is added to `gate.ts` (`GATED_RPC_CALLS`).
- A `private` function that `anon`, `authenticated` or `service_role` may execute needs an entry in `private-execute.ts` (`PRIVATE_EXECUTE`) with a reason; no `private` function may be executable by PUBLIC (EZD-168).
- A test-only function (`test` or `dev` as a whole word of its name) is never executable by `anon` or `authenticated` and is listed in `TEST_ONLY_FUNCTIONS` with a reason; the `@smoke` audit enforces it (EZD-323).

## Files

`db.ts` (postgres.js client to `EZD_TEST_DB_URL`, `withRollback`), `fixtures.ts` (tenants, projects, members, sign-in through the Auth admin API, `serverDb` with the gate header / `browserDb` without, `anonDb`, `claimsOf`, `sessionCount`, `asClaims`, `cleanup`), `isolation.ts`, `audit.ts`, `tenancy-exemptions.ts`, `table-grants.ts`, `private-execute.ts`, `test-only-functions.ts`, `gate.ts`. The global setup `app/test-harness/supabase-env.global-setup.ts` sets `EZD_TEST_DB_URL` and a per-run `SUPABASE_API_GATE_SECRET`.

## Cleanup under parallel workers (EZD-426)

Browser-test workers clean up at the same time against one database. `cleanupCreated` locks its tenant and person rows in id order, and every harness delete of shared tables (`fixtures.ts`, `auth-users.ts`, `permissions/grant.ts`, `users/fixtures.ts`) runs through `retryOnDeadlock` (`deadlock-retry.ts`): on Postgres 40P01 the whole transaction or statement is rerun, at most 3 tries, after a short jittered wait. `cleanup-concurrency.db.test.ts` races two overlapping cleanups.

## Audit speed (EZD-2149)

`auditRls` runs its catalog queries on every call but reads the repository files (app test files, migrations) once per `repoRoot` in each test file (`repoScan` in `audit.ts`). A test that audits many times in one transaction (T16 runs nine) no longer re-reads 1,700 test files and re-parses every migration per table on each call; that work pushed T16 past the 15 s test timeout on a busy machine. `audit-repo-scan.test.ts` and `audit-repo-scan.db.test.ts` cover it.
