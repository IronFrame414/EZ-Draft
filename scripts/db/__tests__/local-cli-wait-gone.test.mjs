// EZD-2225 AC-EZD-2225-2: when a CLI call passes its time limit, local.mjs kills the CLI and its child with SIGKILL and waits
// (up to 5 s) until both are gone before it exits. So the moment local.mjs returns, neither process is there, with no
// polling on the test's side. The setup is the stub CLI of local-cli-limits.test.mjs (EZD-1965), copied here.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

// The stub spawns a grandchild (as `node supabase.js` runs the Go binary) that ignores SIGTERM and ends itself after
// 60 s, records both pids, then hangs on the command named in FAKE_HANG; any other command fails at once.
const GRANDCHILD = "process.on('SIGTERM', () => {}); setTimeout(() => process.exit(0), 60000);";
const FAKE_CLI = `#!${process.execPath}
const { spawn } = require('node:child_process');
const { appendFileSync } = require('node:fs');
const a = process.argv.slice(2).join(' ');
if (a === process.env.FAKE_HANG) {
  process.on('SIGTERM', () => {});
  const g = spawn(process.execPath, ['-e', ${JSON.stringify(GRANDCHILD)}], { stdio: 'ignore' });
  appendFileSync(process.env.FAKE_PIDS, JSON.stringify({ cli: process.pid, grandchild: g.pid }) + '\\n');
  setTimeout(() => process.exit(0), 60000);
} else {
  process.stderr.write('not running\\n');
  process.exit(1);
}
`;

function copyRepo() {
  const tmp = mkdtempSync(path.join(os.tmpdir(), 'ezd-2225-cli-'));
  const dbDir = path.join(tmp, 'scripts', 'db');
  mkdirSync(dbDir, { recursive: true });
  const srcDir = path.join(ROOT, 'scripts', 'db');
  for (const f of readdirSync(srcDir).filter((n) => n.endsWith('.mjs'))) {
    if (statSync(path.join(srcDir, f)).isFile()) copyFileSync(path.join(srcDir, f), path.join(dbDir, f));
  }
  mkdirSync(path.join(tmp, 'vault', 'tools'), { recursive: true });
  copyFileSync(path.join(ROOT, 'vault', 'tools', 'trusted-git.mjs'), path.join(tmp, 'vault', 'tools', 'trusted-git.mjs'));
  mkdirSync(path.join(tmp, 'supabase'), { recursive: true });
  writeFileSync(path.join(tmp, 'supabase', 'config.toml'), 'project_id = "ezd1965"\n');
  const binDir = path.join(tmp, 'node_modules', '.bin');
  mkdirSync(binDir, { recursive: true });
  writeFileSync(path.join(binDir, 'supabase'), FAKE_CLI);
  chmodSync(path.join(binDir, 'supabase'), 0o755);
  return tmp;
}

function runUp(tmp, extraEnv) {
  const pids = path.join(tmp, 'pids.jsonl');
  const env = { ...process.env, FAKE_PIDS: pids, ...extraEnv };
  // The copied repo has no lane folder, so the child runs without a lane.
  delete env.EZD_LANE;
  delete env.SUPABASE_WORKDIR;
  const t0 = Date.now();
  const r = spawnSync(process.execPath, [path.join(tmp, 'scripts', 'db', 'local.mjs'), 'up'], { cwd: tmp, env, encoding: 'utf8', timeout: 30000 });
  const ids = existsSync(pids) ? readFileSync(pids, 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : [];
  return { ...r, secs: (Date.now() - t0) / 1000, ids };
}

function cleanup(tmp, ids) {
  for (const { cli, grandchild } of ids) for (const pid of [cli, grandchild]) { try { process.kill(pid, 'SIGKILL'); } catch {} }
  rmSync(tmp, { recursive: true, force: true });
}

for (const [hang, env, message] of [
  ['status', { EZD_SUPABASE_SHORT_LIMIT_MS: '1500', EZD_SUPABASE_LONG_LIMIT_MS: '60000' }, /supabase status did not finish within 1500 ms: killed it \(SIGKILL\)/],
  ['start', { EZD_SUPABASE_SHORT_LIMIT_MS: '60000', EZD_SUPABASE_LONG_LIMIT_MS: '2000' }, /supabase start did not finish within 2 s: killed it \(SIGKILL\)/],
]) {
  test(`a timed-out ${hang} call: the CLI and its child are already gone when local.mjs returns`, () => {
    const tmp = copyRepo();
    let r = { ids: [] };
    try {
      r = runUp(tmp, { FAKE_HANG: hang, ...env });
      // Checked straight away, before anything else: local.mjs itself waited for the killed processes.
      const cliGone = !alive(r.ids[0]?.cli);
      const childGone = !alive(r.ids[0]?.grandchild);
      assert.equal(r.ids.length, 1, 'the stub ran once');
      assert.equal(cliGone, true, 'the CLI process is gone when local.mjs returns');
      assert.equal(childGone, true, "the CLI's child is gone when local.mjs returns");
      // The wait keeps the timed-out exit: 1, naming the command and the limit.
      assert.equal(r.status, 1, `exit 1: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, message);
      assert.ok(r.secs < 15, `ended at the limit (${r.secs} s)`);
    } finally {
      cleanup(tmp, r.ids);
    }
  });
}

// The race only shows on a busy machine, so the wait is also pinned in the source: on a timeout the runner marks it,
// SIGKILLs the tree, then polls until every killed pid is gone (up to 5 s) before exiting; the child's 'exit' handler
// does nothing after a timeout, so the timed-out exit code stands.
test('on a timeout the runner waits up to 5 s for the killed processes before it exits', () => {
  const src = readFileSync(path.join(ROOT, 'scripts', 'db', 'local.mjs'), 'utf8');
  const start = src.indexOf('const timer = setTimeout(');
  assert.ok(start > 0, 'the runner has a timeout handler');
  const handler = src.slice(start, src.indexOf('}, Number(limit));', start));
  const order = ['timedOut = true', "killTree('SIGKILL')", 'Date.now() + 5000', 'pids.some(alive)', 'process.exit(${TIMED_OUT})'];
  let at = -1;
  for (const step of order) {
    const i = handler.indexOf(step, at + 1);
    assert.ok(i > at, `the timeout handler does "${step}" after the step before it`);
    at = i;
  }
  assert.match(src, /child\.on\('exit', \(code, signal\) => \{ if \(timedOut\) return;/);
});

// AC-EZD-2225-4: the timed-out call is cleaned up every time, 20 runs in a row: each run, the CLI and its child are
// gone the moment local.mjs returns. (The build-machine proof of 20 runs of both files beside another test run is in
// the EZD-2225 commit message.)
test('20 timed-out status calls in a row: each time both processes are gone when local.mjs returns', () => {
  for (let i = 1; i <= 20; i++) {
    const tmp = copyRepo();
    let r = { ids: [] };
    try {
      r = runUp(tmp, { FAKE_HANG: 'status', EZD_SUPABASE_SHORT_LIMIT_MS: '1000', EZD_SUPABASE_LONG_LIMIT_MS: '60000' });
      const cliGone = !alive(r.ids[0]?.cli);
      const childGone = !alive(r.ids[0]?.grandchild);
      assert.equal(r.ids.length, 1, `run ${i}: the stub ran once`);
      assert.equal(cliGone, true, `run ${i}: the CLI process is gone when local.mjs returns`);
      assert.equal(childGone, true, `run ${i}: the CLI's child is gone when local.mjs returns`);
      assert.equal(r.status, 1, `run ${i}: exit 1: ${r.stdout}${r.stderr}`);
      assert.match(r.stderr, /supabase status did not finish within 1 s: killed it \(SIGKILL\)/);
    } finally {
      cleanup(tmp, r.ids);
    }
  }
});
