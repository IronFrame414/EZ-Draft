// EZD-2095: database test files that make job rows and may not be edited (CLAUDE.md rule 3: locked tests,
// app/src/server/db/rls.*.test.ts and **/*.golden.test.ts). They cannot call holdJobQueueSharedForFile()
// themselves, so the Vitest setup file test-harness/jobs/vitest.setup.ts holds the shared job-queue lock for
// them. Paths are from the app folder. job-queue-lock-coverage.test.ts takes this list as "holds the lock" and
// fails for an entry that is not a locked test, does not exist, or does not make a job.
export const LOCKED_FILES_HELD_BY_SETUP: readonly string[] = [
  'src/server/db/rls.api-gate-backstop.test.ts',
  'src/server/db/rls.api-gate.test.ts',
  'src/server/db/rls.audit.test.ts',
];

// True for a path CLAUDE.md rule 3 locks.
export function isLockedTestPath(relative: string): boolean {
  const p = relative.split('\\').join('/');
  return /^src\/server\/db\/rls\.[^/]*\.test\.ts$/.test(p) || /\.golden\.test\.ts$/.test(p);
}

// True when the running test file (an absolute path) is on the list.
export function heldBySetup(testPath: string | undefined): boolean {
  if (!testPath) return false;
  const p = testPath.split('\\').join('/');
  return LOCKED_FILES_HELD_BY_SETUP.some(
    (file) => p.endsWith(`/app/${file}`) || p.endsWith(`/${file}`),
  );
}
