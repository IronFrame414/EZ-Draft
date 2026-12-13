// EZD-2095: Vitest setup file. Holds the shared job-queue lock for the locked test files that make job rows
// (locked-files.ts): they may not be edited, so the one line holdJobQueueSharedForFile() cannot be written in
// them. Hooks of a setup file are registered before the test file's own, so the lock is taken before the file's
// first row and released after its last cleanup, as for a file that calls the helper itself. Every other test
// file passes through: no connection is opened for it.
import { afterAll, beforeAll, expect } from 'vitest';
import { heldBySetup } from './locked-files';
import { holdJobQueueShared } from './queue-lock';

let release: (() => Promise<void>) | undefined;

beforeAll(async () => {
  if (heldBySetup(expect.getState().testPath)) release = await holdJobQueueShared();
}, 180000);

afterAll(async () => {
  await release?.();
  release = undefined;
});
