// EZD-3140: the Blender runner's proofs live in the worker's own vitest file (worker/src/blender-runner.test.ts, which
// drives the committed fake program, worker/src/fixtures/fake-blender.mjs; no test starts Blender). This file runs that
// vitest file and requires each acceptance criterion's block to have run and passed, so the proof is also visible to
// an AC trace that reads scripts/ only.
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
  dir = mkdtempSync(path.join(os.tmpdir(), 'ezd-3140-vitest-'));
  const out = path.join(dir, 'results.json');
  try {
    execFileSync(VITEST, ['run', 'src/blender-runner.test.ts', '--reporter=json', `--outputFile=${out}`], {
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

// The tests of the describe block named for one AC: each must have run and passed.
function block(acId) {
  const all = results.testResults.flatMap((f) => f.assertionResults);
  const mine = all.filter((t) => t.ancestorTitles.some((a) => a.includes(acId)));
  assert.ok(mine.length > 0, `no vitest test names ${acId}`);
  const failed = mine.filter((t) => t.status !== 'passed').map((t) => `${t.fullName}: ${t.status}`);
  assert.deepEqual(failed, []);
  return mine;
}

test('EZD-3140 AC-EZD-3140-1: with the fake program the runner starts it once with the no-window flag, the script and the job folder, and returns its PNG', () => {
  const tests = block('AC-EZD-3140-1');
  assert.ok(tests.some((t) => /once/i.test(t.title) || /once/i.test(t.ancestorTitles.join(' '))));
});

test('EZD-3140 AC-EZD-3140-2: non-zero exit, missing output and a non-PNG output each fail with their own code, keeping only the end of the output and no path outside the job folder', () => {
  block('AC-EZD-3140-2');
});

test('EZD-3140 AC-EZD-3140-3: the scene script sets Cycles, reads only job-folder files, and no Blender file is bundled', () => {
  block('AC-EZD-3140-3');
  // Checked here too, without vitest: the script sets the engine and refuses files outside the job folder.
  const script = readFileSync(path.join(WORKER, 'blender', 'build_scene.py'), 'utf8');
  assert.match(script, /render\.engine = 'CYCLES'/);
  assert.match(script, /os\.path\.commonpath\(\[FOLDER, path\]\) != FOLDER/);
});
