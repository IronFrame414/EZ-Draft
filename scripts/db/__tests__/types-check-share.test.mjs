// EZD-2055: shared type runs (scripts/db/gen-types.mjs, `share`). A check that waited for the lock reuses the output
// of a CLI run that started after it asked; a run that started before it asked, or that failed, is never reused.
// The module is loaded in a child driver (as in types-check.test.mjs); the fake CLI numbers its runs and prints
// `run <n>`, so the file each driver writes names the run it used. AC-EZD-2055-2: the type runs are shared, not given
// more time.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
// EZD-2224: never-ending helpers end by themselves when this test process is gone (and after 120 s).
import { startSleeper } from '../../../app/test-harness/timing/bounded-child.mjs';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const genTypesUrl = pathToFileURL(path.join(repo, 'scripts', 'db', 'gen-types.mjs')).href;

// argv[1]: JSON options. The driver writes `asked-<pid>` in opts.dir just before it calls runGenTypes, then prints
// { code, err }. argv[2] is `--check` so a module that ran its CLI on import would write nothing (EZD-200 drivers).
const DRIVER = `
import { writeFileSync } from 'node:fs';
import path from 'node:path';
const m = await import(${JSON.stringify(genTypesUrl)});
const o = JSON.parse(process.argv[1]);
const err = [];
writeFileSync(path.join(o.dir, 'asked-' + process.pid), '');
const code = await m.runGenTypes({ check: false, share: o.share, bin: o.bin, file: o.file, lockDir: o.lockDir, out: () => {}, err: (s) => err.push(s) });
process.stdout.write(JSON.stringify({ code, err: err.join('') }));
`;

function startDriver(opts) {
  return new Promise((resolve) => {
    const env = { ...process.env };
    delete env.NODE_TEST_CONTEXT;
    const c = spawn(process.execPath, ['--input-type=module', '-e', DRIVER, JSON.stringify(opts), '--check'], { cwd: repo, env });
    let stdout = '';
    let stderr = '';
    c.stdout.on('data', (d) => (stdout += d));
    c.stderr.on('data', (d) => (stderr += d));
    c.on('close', (status) => {
      assert.equal(status, 0, `driver exit ${status}: ${stdout}${stderr}`);
      resolve(JSON.parse(stdout));
    });
  });
}

// A fake CLI that numbers its runs in <dir>/count and prints `run <n>`; with failFirst, run 1 exits 3.
function makeFake(dir, { failFirst = false } = {}) {
  const bin = path.join(dir, 'supabase');
  writeFileSync(
    bin,
    `#!/usr/bin/env node
const fs = require('node:fs');
const f = ${JSON.stringify(path.join(dir, 'count'))};
const n = (fs.existsSync(f) ? Number(fs.readFileSync(f, 'utf8')) : 0) + 1;
fs.writeFileSync(f, String(n));
if (${failFirst} && n === 1) { process.stderr.write('fake failure\\n'); process.exit(3); }
process.stdout.write('run ' + n + '\\n');
`,
  );
  chmodSync(bin, 0o755);
  return bin;
}

const runs = (dir) => (existsSync(path.join(dir, 'count')) ? Number(readFileSync(path.join(dir, 'count'), 'utf8')) : 0);
const until = async (cond, ms = 30000) => {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) throw new Error('timed out waiting');
    await new Promise((r) => setTimeout(r, 50));
  }
};

// Three drivers ask while a live process holds the lock, then the holder dies: every ask came before any CLI run.
async function threeWaiters(tmp, { failFirst }) {
  const lockDir = path.join(tmp, 'lock');
  mkdirSync(lockDir);
  const holder = startSleeper();
  const gone = new Promise((r) => holder.on('exit', r));
  writeFileSync(path.join(lockDir, 'owner.json'), JSON.stringify({ pid: holder.pid, startedAt: new Date().toISOString() }));
  const bin = makeFake(tmp, { failFirst });
  const files = [1, 2, 3].map((i) => path.join(tmp, `types-${i}.ts`));
  const all = Promise.all(files.map((file) => startDriver({ dir: tmp, share: true, bin, file, lockDir })));
  try {
    await until(() => readdirSync(tmp).filter((n) => n.startsWith('asked-')).length === 3);
    await new Promise((r) => setTimeout(r, 300));
    assert.equal(runs(tmp), 0, 'no CLI run before the holder lets go');
  } finally {
    holder.kill();
  }
  await gone;
  const results = await all;
  const written = files.map((f) => (existsSync(f) ? readFileSync(f, 'utf8') : null));
  return { results, written };
}

test('EZD-2055 S1 checks that asked before a run started reuse that one run', async () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'ezd-2055-s1-'));
  try {
    const { results, written } = await threeWaiters(tmp, { failFirst: false });
    assert.deepEqual(results.map((r) => r.code), [0, 0, 0], JSON.stringify(results));
    assert.equal(runs(tmp), 1, 'the CLI ran once for three checks');
    assert.deepEqual(written, ['run 1\n', 'run 1\n', 'run 1\n']);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('EZD-2055 S2 a failed run is never reused: the next check runs the CLI again', async () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'ezd-2055-s2-'));
  try {
    const { results, written } = await threeWaiters(tmp, { failFirst: true });
    const codes = results.map((r) => r.code).sort();
    assert.deepEqual(codes, [0, 0, 1], JSON.stringify(results));
    const failed = results.find((r) => r.code === 1);
    assert.match(failed.err.split('\n')[0], /^gen_types_cli_failed: .* exited 3 \(signal none\): fake failure$/);
    assert.equal(runs(tmp), 2, 'run 1 failed, run 2 served both other checks');
    assert.deepEqual(written.filter((w) => w !== null), ['run 2\n', 'run 2\n']);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('EZD-2055 S3 a check that asks after a run started never reuses it', async () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'ezd-2055-s3-'));
  try {
    const bin = makeFake(tmp);
    const lockDir = path.join(tmp, 'lock');
    const a = await startDriver({ dir: tmp, share: true, bin, file: path.join(tmp, 'a.ts'), lockDir });
    const b = await startDriver({ dir: tmp, share: true, bin, file: path.join(tmp, 'b.ts'), lockDir });
    assert.deepEqual([a.code, b.code], [0, 0]);
    assert.equal(runs(tmp), 2, 'one CLI run per check');
    assert.equal(readFileSync(path.join(tmp, 'a.ts'), 'utf8'), 'run 1\n');
    assert.equal(readFileSync(path.join(tmp, 'b.ts'), 'utf8'), 'run 2\n');
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});

test('EZD-2055 S4 without share every check runs the CLI', async () => {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'ezd-2055-s4-'));
  try {
    const lockDir = path.join(tmp, 'lock');
    mkdirSync(lockDir);
    const holder = startSleeper();
    const gone = new Promise((r) => holder.on('exit', r));
    writeFileSync(path.join(lockDir, 'owner.json'), JSON.stringify({ pid: holder.pid, startedAt: new Date().toISOString() }));
    const bin = makeFake(tmp);
    const files = [1, 2, 3].map((i) => path.join(tmp, `types-${i}.ts`));
    const all = Promise.all(files.map((file) => startDriver({ dir: tmp, share: false, bin, file, lockDir })));
    try {
      await until(() => readdirSync(tmp).filter((n) => n.startsWith('asked-')).length === 3);
    } finally {
      holder.kill();
    }
    await gone;
    const results = await all;
    assert.deepEqual(results.map((r) => r.code), [0, 0, 0], JSON.stringify(results));
    assert.equal(runs(tmp), 3, 'three checks, three CLI runs');
    assert.deepEqual(files.map((f) => readFileSync(f, 'utf8')).sort(), ['run 1\n', 'run 2\n', 'run 3\n']);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
});
