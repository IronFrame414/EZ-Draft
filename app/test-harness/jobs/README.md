# Job test harness (EZD-009)

- `fake-clock.ts`: `createFakeClock(startMs?)` returns `{ now, sleep }`; `sleep` advances `now` at once.
- Every test that calls `runJobs` against the database passes `onlyTenantId` = its own fresh tenant, so
  parallel test files never claim each other's jobs (vault/plans/EZD-009.md Step 8). Later job tickets
  (EZD-021) do the same. The sweep-route tests are the exception and live in one file, run in order.
- Delete a tenant's jobs before `cleanup()`.
- Queue lock (`queue-lock.ts`): a file that inserts or enqueues `job` rows calls `holdJobQueueShared()`
  first in `beforeAll` (hook timeout 180000 ms) and releases last in `afterAll`, after deleting its jobs.
  The unscoped sweep tests (`sweep.db.test.ts`) hold `holdJobQueueExclusive()`, so they see only their own rows.
  The short form (EZD-2095) is one line at the top of the file, before any `describe`: `holdJobQueueSharedForFile();`.
  A file that also holds the error-alert lock takes the error-alert lock first and `holdJobQueueShared()` second
  inside its `beforeAll`, and releases in reverse, as `jobs-webhooks.db.test.ts` does; two files that took the
  two locks in different orders could wait on each other.
- Locked test files (CLAUDE.md rule 3: `rls.*.test.ts`, `*.golden.test.ts`) may not be edited. One that makes a
  job is named in `locked-files.ts`, and the Vitest setup file `vitest.setup.ts` holds the shared lock for it.
- Which files must hold it (EZD-2095): `src/server/jobs/job-queue-lock-coverage.test.ts` reads the migrations and
  the app code and fails for a database test file (`*.db.test.ts`, or any test file that uses the database harness) that makes a job without the lock. A file makes a job when it,
  or app code it imports, inserts into `public.job`, calls `enqueueJob()` or a database function that queues a job,
  or writes a table whose trigger queues one. Its failure message names the file and the reason.
- When `sweep.db.test.ts` T2 (c) fails on its count, the message lists the kind and company of every job the two
  sweeps ran; a job of another company comes from a file the coverage test does not catch yet.
- The sweep route's own passes that queue jobs or write rows for every company (the daily version cleanup,
  `sweepVersionCleanup`; the tunnel alert digest) are mocked in `sweep.db.test.ts`: companies of files that hold
  no queue lock would get jobs from them, and the sweep would run those (EZD-2041). Each pass has its own tests.
