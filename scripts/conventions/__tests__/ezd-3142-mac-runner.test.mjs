// EZD-3142: the Mac runner's proofs live in the worker's own vitest file (worker/src/blender-start.test.ts, which runs
// the worker command against the committed fake program, worker/src/fixtures/fake-blender.mjs; no test starts Blender).
// This file runs that vitest file and requires each acceptance criterion's block to have run and passed, so the proof
// is also visible to an AC trace that reads scripts/ only. AC-EZD-3142-4 is a field check on the Mac.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../../../', import.meta.url));
const WORKER = path.join(REPO, 'worker');
const VITEST = path.join(WORKER, 'node_modules', '.bin', 'vitest');

let dir;
let results;
before(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'ezd-3142-vitest-'));
  const out = path.join(dir, 'results.json');
  try {
    execFileSync(VITEST, ['run', 'src/blender-start.test.ts', '--reporter=json', `--outputFile=${out}`], {
      cwd: WORKER,
      stdio: 'pipe',
      env: { ...process.env, EZD_TEST_GREP: '' },
    });
  } catch {
    // A failing vitest run exits non-zero; its results file still says which tests failed.
  }
  results = JSON.parse(readFileSync(out, 'utf8'));
});
after(() => rmSync(dir, { recursive: true, force: true }));

function block(acId) {
  const all = results.testResults.flatMap((f) => f.assertionResults);
  const mine = all.filter((t) => t.ancestorTitles.some((a) => a.includes(acId)));
  assert.ok(mine.length > 0, `no vitest test names ${acId}`);
  const failed = mine.filter((t) => t.status !== 'passed').map((t) => `${t.fullName}: ${t.status}`);
  assert.deepEqual(failed, []);
  return mine;
}

test('EZD-3142 AC-EZD-3142-1: the pinned version starts, heartbeats with runner blender and a GPU label, and claims; another version or no program logs both versions and sends no claim', () => {
  block('AC-EZD-3142-1');
});

test('EZD-3142 AC-EZD-3142-2: the command line carries the no-window flag and Metal, and the pinned version is in one constant matching the Dependencies row', () => {
  block('AC-EZD-3142-2');
  const constant = readFileSync(path.join(WORKER, 'src', 'blender-version.ts'), 'utf8').match(
    /export const BLENDER_VERSION = '(\d+\.\d+\.\d+)';/,
  );
  assert.ok(constant);
  const arch = readFileSync(path.join(REPO, 'docs', 'architecture.md'), 'utf8');
  assert.ok(arch.includes(`| Blender | \`${constant[1]}\` | worker |`));
});

test('EZD-3142 AC-EZD-3142-3: the worker config refuses an empty or relative Blender path', () => {
  block('AC-EZD-3142-3');
});
