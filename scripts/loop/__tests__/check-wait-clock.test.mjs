// EZD-2249 (overwatch 2027-01-02): a check's 90 minute limit counts only the time it runs, not the time scripts/check.mjs
// waits for a heavy-check slot. EZD-2243 waited 4613 s for a slot and was stopped 89 s after it got one. Short limits
// stand in for the 90 minutes; every lock base is a fresh temporary folder, never the real one other lanes read.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCheck } from '../check-run.mjs';
import { WAIT_STALE_MS, heavyLockBase, markWaiting, release, tryTake, unmarkWaiting, waitDir, waitingNow } from '../heavy-lock.mjs';
import { MAX_LINE, failureSummary, withCheckTimes } from '../failure-lines.mjs';
import { idleGuard } from '../../../app/test-harness/timing/bounded-child.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'wait-clock-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// A child that marks itself waiting under `base` (rewriting the marker every 50 ms, as check.mjs does every poll) for
// waitMs, then removes the marker, runs runMs and exits 0.
const waiter = (base, waitMs, runMs) => `
const fs = require('node:fs'); const path = require('node:path');
const dir = ${JSON.stringify(waitDir(base))}; fs.mkdirSync(dir, { recursive: true });
const f = path.join(dir, String(process.pid));
const mark = () => fs.writeFileSync(f, 'EZD-T\\n');
mark(); const t = setInterval(mark, 50);
setTimeout(() => { clearInterval(t); fs.rmSync(f, { force: true }); console.log('got the slot');
  setTimeout(() => { console.log('CHECK PASS'); process.exit(0); }, ${runMs}); }, ${waitMs});
` + idleGuard();

test('AC-EZD-2249-1: a check whose slot wait alone is longer than the limit still runs to its end', async () => {
  const d = tmp();
  const base = path.join(d, 'ezdraft-check-heavy.lock');
  try {
    const r = await runCheck({ cmd: process.execPath, args: ['-e', waiter(base, 4000, 200)], cwd: ROOT, env: process.env,
      timeoutMs: 2500, graceMs: 300, tickMs: 25, isWaiting: (p) => waitingNow(base, p.pid) });
    assert.equal(r.timedOut, false, r.out);
    assert.equal(r.code, 0);
    assert.equal(r.signal, null);
    assert.match(r.out, /got the slot[\s\S]*CHECK PASS/);
    assert.ok(r.waitedMs > 2500, `waited ${r.waitedMs} ms, longer than the 2500 ms limit`);
    assert.ok(r.ranMs < 2500, `ran ${r.ranMs} ms`);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('AC-EZD-2249-1: the real check.mjs keeps its waiting mark fresh while it waits, and its wait does not count', async () => {
  const d = tmp();
  const work = path.join(d, 'work');
  const bin = path.join(d, 'bin');
  const tmpdir = path.join(d, 'tmp');
  for (const p of [bin, tmpdir, path.join(work, 'app/test-harness/net-guard'), path.join(work, 'scripts/loop/__tests__')]) mkdirSync(p, { recursive: true });
  writeFileSync(path.join(work, 'package.json'), '{}\n');
  writeFileSync(path.join(work, 'app/test-harness/net-guard/preload.mjs'), '');
  writeFileSync(path.join(work, 'scripts/loop/__tests__/probe.test.mjs'), '');
  // Stubs: every pnpm step and docker pass at once; the port lookup finds nothing (the same stubs as heavy-lock.test.mjs).
  writeFileSync(path.join(bin, 'pnpm'), '#!/bin/sh\nexit 0\n');
  writeFileSync(path.join(bin, 'docker'), '#!/bin/sh\nexit 0\n');
  writeFileSync(path.join(bin, 'lsof-none'), '#!/bin/sh\nexit 1\n');
  for (const f of ['pnpm', 'docker', 'lsof-none']) chmodSync(path.join(bin, f), 0o755);
  const base = path.join(tmpdir, 'ezdraft-check-heavy.lock');
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: tmpdir, EZD_BUILD_ROOT: work, EZD_LANE: '0',
    EZD_DOCKER_CMD: path.join(bin, 'docker'), EZD_PORT_LSOF_CMD: path.join(bin, 'lsof-none'), EZD_CHECK_WEB_PORT: '59971',
    EZD_HEAVY_POLL_MS: '100', EZD_TICKET: 'EZD-T' };
  delete env.EZD_HEAVY_LOCK;
  delete env.NODE_TEST_CONTEXT;
  const other = tryTake(base, 1, 'other lane', process.pid); // this test process holds the only slot
  let pid = 0;
  try {
    assert.equal(other, base);
    const limit = 8000;
    const run = runCheck({ cmd: process.execPath, args: [path.join(ROOT, 'scripts/check.mjs'), work], cwd: work, env,
      timeoutMs: limit, graceMs: 500, tickMs: 50, onSpawn: (p) => { pid = p.pid; }, isWaiting: (p) => waitingNow(base, p.pid) });
    const mark = () => path.join(waitDir(base), String(pid));
    const until = Date.now() + limit;
    while (!(pid && existsSync(mark())) && Date.now() < until) await sleep(50);
    assert.ok(existsSync(mark()), 'check.mjs marked itself waiting before the limit');
    const first = statSync(mark()).mtimeMs;
    await sleep(limit + 1500); // the slot stays held longer than the whole limit
    assert.ok(statSync(mark()).mtimeMs > first, 'check.mjs rewrites its waiting mark while it waits');
    release(other);
    const r = await run;
    assert.equal(r.timedOut, false, `ran ${r.ranMs} ms, waited ${r.waitedMs} ms\n${r.out}`);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /CHECK PASS/);
    assert.ok(r.waitedMs >= limit, `waited ${r.waitedMs} ms`);
    console.log(`real check.mjs: ran ${r.ranMs} ms, waited ${r.waitedMs} ms`);
    assert.equal(existsSync(mark()), false, 'the mark is gone once the slot is taken');
  } finally { release(other); rmSync(d, { recursive: true, force: true }); }
});

test('AC-EZD-2249-2: a check that runs past the limit without waiting gets SIGTERM, then SIGKILL after the grace', async () => {
  const d = tmp();
  const base = path.join(d, 'ezdraft-check-heavy.lock');
  try {
    const script = "process.on('SIGTERM', () => console.log('SIGTERM at ' + Date.now())); console.log('started');" + idleGuard();
    const t0 = Date.now();
    const r = await runCheck({ cmd: process.execPath, args: ['-e', script], cwd: ROOT, env: process.env,
      timeoutMs: 500, graceMs: 700, tickMs: 25, isWaiting: (p) => waitingNow(base, p.pid) });
    const end = Date.now();
    assert.equal(r.timedOut, true);
    assert.equal(r.signal, 'SIGKILL');
    assert.equal(r.waitedMs, 0);
    assert.ok(r.ranMs >= 500, `ran ${r.ranMs} ms`);
    const term = Number(/SIGTERM at (\d+)/.exec(r.out)?.[1]);
    assert.ok(term - t0 >= 500, 'SIGTERM comes at the limit, not before');
    assert.ok(end - term >= 600, 'SIGKILL follows the grace after SIGTERM');
    assert.ok(end - t0 < 8000);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('AC-EZD-2249-3: a waiting mark left behind (no longer rewritten) goes stale, the clock runs again, and the hung check is stopped', async () => {
  const d = tmp();
  const base = path.join(d, 'ezdraft-check-heavy.lock');
  try {
    // Marks itself waiting once, then hangs with the mark left in place.
    const script = `const fs = require('node:fs'); fs.mkdirSync(${JSON.stringify(waitDir(base))}, { recursive: true });
fs.writeFileSync(require('node:path').join(${JSON.stringify(waitDir(base))}, String(process.pid)), 'EZD-T\\n'); console.log('hung');` + idleGuard();
    const t0 = Date.now();
    const r = await runCheck({ cmd: process.execPath, args: ['-e', script], cwd: ROOT, env: process.env,
      timeoutMs: 2000, graceMs: 300, tickMs: 25, isWaiting: (p) => waitingNow(base, p.pid, { staleMs: 1000 }) });
    assert.equal(r.timedOut, true, 'the hung check is stopped');
    assert.match(r.out, /hung/);
    assert.ok(r.waitedMs > 0 && r.waitedMs < 2500, `waited ${r.waitedMs} ms, until the mark went stale`);
    assert.ok(r.ranMs >= 2000);
    assert.ok(Date.now() - t0 < 12000);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('AC-EZD-2249-3: a waiting check that dies ends the run at once; its left-behind mark never counts as waiting', async () => {
  const d = tmp();
  const base = path.join(d, 'ezdraft-check-heavy.lock');
  try {
    const script = `const fs = require('node:fs'); fs.mkdirSync(${JSON.stringify(waitDir(base))}, { recursive: true });
fs.writeFileSync(require('node:path').join(${JSON.stringify(waitDir(base))}, String(process.pid)), 'EZD-T\\n'); process.exit(3);`;
    let pid = 0;
    const t0 = Date.now();
    const r = await runCheck({ cmd: process.execPath, args: ['-e', script], cwd: ROOT, env: process.env,
      timeoutMs: 60000, graceMs: 300, tickMs: 25, onSpawn: (p) => { pid = p.pid; }, isWaiting: (p) => waitingNow(base, p.pid) });
    assert.equal(r.code, 3);
    assert.equal(r.timedOut, false);
    assert.ok(Date.now() - t0 < 8000);
    assert.ok(existsSync(path.join(waitDir(base), String(pid))), 'the dead check left its mark behind');
    assert.equal(waitingNow(base, pid), false, 'a fresh mark of an ended process is not waiting');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('AC-EZD-2249-3: waitingNow is true only for a live process with a fresh mark', () => {
  const d = tmp();
  const base = path.join(d, 'ezdraft-check-heavy.lock');
  try {
    assert.equal(waitingNow(base, process.pid), false, 'no mark');
    markWaiting(base, 'EZD-T', process.pid);
    assert.equal(waitingNow(base, process.pid), true, 'fresh mark, live process');
    const f = path.join(waitDir(base), String(process.pid));
    const old = (Date.now() - WAIT_STALE_MS - 5000) / 1000;
    utimesSync(f, old, old);
    assert.equal(waitingNow(base, process.pid), false, 'a mark not rewritten for longer than the stale limit');
    markWaiting(base, 'EZD-T', process.pid);
    assert.equal(waitingNow(base, process.pid), true, 'rewriting the mark makes it fresh again');
    unmarkWaiting(base, process.pid);
    assert.equal(waitingNow(base, process.pid), false, 'mark removed');
    assert.equal(waitingNow(base, 0), false);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('AC-EZD-2249-4: the loop.log line of a check stopped at its limit says how long it ran and how long it waited', () => {
  const s = failureSummary({ failures: '', out: 'e2e\n', timedOut: true });
  const line = withCheckTimes(s, { ranMs: 90 * 60000, waitedMs: 4613000 });
  assert.match(line, /^check stopped at its time limit after 90 min running and 77 min waiting for a heavy-check slot \(stage /);
  assert.ok(line.endsWith(s.slice('check stopped at its time limit'.length)), 'the rest of the line is unchanged');
  assert.equal(withCheckTimes('check stopped at its time limit (stage e2e); no failing test named; see check.log', { ranMs: 5400000, waitedMs: 0 }),
    'check stopped at its time limit after 90 min running and 0 min waiting for a heavy-check slot (stage e2e); no failing test named; see check.log');
  assert.equal(withCheckTimes('stage lint; 1 failing test: a', { ranMs: 1, waitedMs: 1 }), 'stage lint; 1 failing test: a', 'only a stopped check changes');
  assert.ok(withCheckTimes(`check stopped at its time limit (stage e2e); ${'x '.repeat(400)}`, { ranMs: 1, waitedMs: 1 }).length <= MAX_LINE + 2);
});

test('AC-EZD-2249-4: the loop pauses the 90 minute clock on the check\'s waiting mark and logs both times; the figures stay', () => {
  const loop = readFileSync(path.join(ROOT, 'scripts/loop.mjs'), 'utf8');
  assert.match(loop, /runCheck\(\{[^}]*scripts\/check\.mjs[^}]*timeoutMs: 90 \* 60000[^}]*isWaiting: \(p\) => waitingNow\(heavyLockBase\(\), p\.pid\)/);
  assert.match(loop, /if \(timedOut\) summary = withCheckTimes\(summary, \{ ranMs, waitedMs \}\)/);
  const check = readFileSync(path.join(ROOT, 'scripts/check.mjs'), 'utf8');
  assert.match(check, /const heavyLock = heavyLockBase\(\);/);
  assert.equal(heavyLockBase(), path.join(os.tmpdir(), 'ezdraft-check-heavy.lock'));
  assert.equal(WAIT_STALE_MS, 60000);
});
