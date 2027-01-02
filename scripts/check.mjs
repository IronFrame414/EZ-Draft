#!/usr/bin/env node
// Build v3 gate (2026-11-13). Usage: node scripts/check.mjs [dir] [--fast | --part=checks|e2e]
// Runs: install, Docker check (EZD-1966), database up, typecheck, lint, unit and database tests, live scripts tests, then (heavy lock) build, database again,
// freeing the lane web port (EZD-1970), e2e (once more after db:up when it lost the lane database, EZD-2047).
// --fast skips build and e2e (for the builder's inner loop; the loop always runs the full check).
// --part=checks|e2e runs one part of the full check (EZD-1993: GitHub CI runs the parts in parallel jobs; the step
// list is in scripts/loop/check-steps.mjs).
// Full output: <dir>/check.log. On failure the failing step's last lines go to <dir>/check-failures.log. A failed
// database step (EZD-2069) writes its command, its first error line and its last 40 lines of output there.
// Exit 0 = CHECK PASS.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { heavyLockBase, markWaiting, release, slotsFrom, takeInTurn, tryTake, turnHolder, unmarkWaiting, waitLine } from './loop/heavy-lock.mjs';
import { dockerConfig, waitForDocker } from './loop/docker-wait.mjs';
import { freePort, listenerGroups, portConfig } from './loop/free-port.mjs';
import { sendSignal, signalLogPath } from './loop/signal-log.mjs';
import { partArg, selectPart } from './loop/check-steps.mjs';
import { databaseFailureText, failureBlock, isDatabaseStage } from './loop/failure-lines.mjs';
import { LANE_DOWN_PREFIX, LANE_RETRY_LINE, STACK_DOWN, laneDatabaseCause } from './e2e/lane-database.mjs';
import { MODE_PREFIX } from './db/db-copy.mjs';
import { buildEnv } from './lib/build-heap.mjs';

const args = process.argv.slice(2);
const fast = args.includes('--fast');
const dir = path.resolve(args.find((a) => !a.startsWith('--')) ?? process.cwd());
const logPath = path.join(dir, 'check.log');
const failPath = path.join(dir, 'check-failures.log');
const log = createWriteStream(logPath);
// EZD-2210: a failed step's check-failures.log text is written as before and its failing tests (or first failure
// lines) printed to stdout, before the CHECK FAIL line, so a failed GitHub check names them in its job log.
function writeFailures(text) {
  writeFileSync(failPath, text);
  for (const l of failureBlock(text, dir)) console.log(l);
}
const lane = process.env.EZD_LANE ?? '0';
const env = { ...process.env, EZD_LANE: lane, CI: process.env.CI ?? '' };
if (lane !== '0') env.SUPABASE_WORKDIR = path.join(dir, '.lanes', `lane${lane}`); else delete env.SUPABASE_WORKDIR;
const pkg = ['-r', '--if-present', '--filter', '!./spikes/**', 'run'];

// Tests of the scripts that are still live (Josh 2026-11-14): release and backup (they run against production), the
// conventions and migration checks, the local database and e2e harness, fixtures, perf, the small service checks, the
// loop and its launchd agents. The retired build machinery (the launcher, scripts/gate.mjs, unit-steps, ledger/ and
// launcher/ tests) was deleted by EZD-1951; the test folders left from it (process, hooks, budget, tooling, tools, ci,
// spec, records) are not run. Not run either:
//   perf/__tests__/pan.test.mjs       timing-sensitive on CI (EZD-398, retired 2026-11-14)
//   perf/__tests__/profiles.test.mjs  timing-sensitive on CI (EZD-399, retired 2026-11-14)
const LIVE_SCRIPT_DIRS = ['release', 'backup', 'conventions', 'db', 'e2e', 'test-harness', 'fixtures', 'email', 'errors',
  'auth', 'ai', 'hosting', 'perf', 'loop', 'launchd', 'local-gate'];
const SKIP_SCRIPT_TESTS = new Set(['perf/__tests__/pan.test.mjs', 'perf/__tests__/profiles.test.mjs']);
function liveScriptTests() {
  const out = [];
  const walk = (rel) => {
    for (const e of readdirSync(path.join(dir, 'scripts', rel), { withFileTypes: true })) {
      const r = `${rel}/${e.name}`;
      if (e.isDirectory() && e.name !== 'node_modules') walk(r);
      else if (e.isFile() && e.name.endsWith('.test.mjs') && !SKIP_SCRIPT_TESTS.has(r)) out.push(`scripts/${r}`);
    }
  };
  for (const d of LIVE_SCRIPT_DIRS) if (existsSync(path.join(dir, 'scripts', d))) walk(d);
  return out.sort();
}

const allSteps = [
  ['install', 'pnpm', ['install', '--frozen-lockfile']],
  ['database', 'pnpm', ['run', 'db:up']],
  ['typecheck', 'pnpm', ['run', 'typecheck']],
  ['lint', 'pnpm', ['run', 'lint']],
  ['test', 'pnpm', [...pkg, 'test']],
  ...(fast ? [] : [
    // EZD-1947 (audit 2026-11-23 P3): the scripts tests run before the build, outside the heavy lock, so their
    // 236-387 s no longer hold a heavy slot. None of them reads the build output.
    ['scripts tests', process.execPath, ['--import', './app/test-harness/net-guard/preload.mjs', '--test',
      '--test-concurrency=4', '--test-timeout=300000', ...liveScriptTests()]],
    ['build', 'pnpm', ['run', 'build']],
    // Database tests rotate the API gate secret; db:up stores it again so the e2e server and the stack agree.
    ['database again', 'pnpm', ['run', 'db:up']],
    ['e2e', 'pnpm', [...pkg, 'test:e2e']],
  ]),
];
const part = partArg(args);
let steps;
try {
  steps = selectPart(allSteps, { part, fast });
} catch (e) {
  console.log(`CHECK FAIL: ${e.message}`);
  process.exit(1);
}

function run(name, cmd, argv) {
  return new Promise((resolve) => {
    const started = Date.now();
    log.write(`\n===== ${name}: ${cmd} ${argv.join(' ')}\n`);
    const tail = [];
    const keyLines = [];
    // EZD-2047: the first line carrying the Playwright config's "Local Supabase is not running" error, from any line.
    let laneCause = null;
    // EZD-2206: db:up's `Lane database:` line (restored from the saved copy, or a full reset, with its seconds).
    let dbMode = null;
    // EZD-1965: each step runs in its own process group, so a stopped check can kill the step's whole tree.
    // 2026-12-26: `next build` type-checks the app in Node's default heap (about 4 GB on this Mac) and ran out of it on
    // develop (release 112's local gate, EZD-3106, EZD-3041). The build step gets the heap the typecheck script already
    // uses (app/package.json: 8192 MB). Nothing else changes: same command, same pass rule. EZD-2223: the value lives
    // in scripts/lib/build-heap.mjs, which the daily perf trend build reads too.
    const stepEnv = name === 'build' ? buildEnv(env) : env;
    const p = spawn(cmd, argv, { cwd: dir, env: stepEnv, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    if (p.pid) groups.add(p.pid);
    const onData = (d) => {
      log.write(d);
      for (const raw of d.toString().split('\n')) {
        const line = raw.replace(/\x1b\[[0-9;]*m/g, '');
        if (!line.trim() || /^\s*✓/.test(line)) continue;
        if (laneCause === null && line.includes(STACK_DOWN)) laneCause = laneDatabaseCause(line);
        if (line.startsWith(MODE_PREFIX)) dbMode = line.slice(MODE_PREFIX.length).trim();
        tail.push(line); if (tail.length > 400) tail.shift();
        // node:test TAP: a passing `ok N - ...` line or a `# Subtest:` header can name a failure case; skip both.
        if (/^\s*(ok \d|# Subtest:)/.test(line)) continue;
        if (/(FAIL|✗|×|✖|not ok|Error|AssertionError|expected|Expected|Received|failed|location:|error:|PERF OVER BUDGET|PERF ROW ERROR)/.test(line) && keyLines.length < 120) keyLines.push(line);
      }
    };
    p.stdout.on('data', onData);
    p.stderr.on('data', onData);
    p.on('close', (code) => {
      // An ended step whose group is empty is forgotten: the OS may reuse its id for a process this check does not
      // own. A group with a leftover process stays recorded (its id cannot be reused while it lives) and is killed.
      if (p.pid && !groupAlive(p.pid)) groups.delete(p.pid);
      resolve({ code, secs: Math.round((Date.now() - started) / 1000), tail, keyLines, laneCause, dbMode });
    });
    p.on('error', (e) => resolve({ code: 1, secs: 0, tail: [String(e)], keyLines: [], laneCause: null, dbMode: null }));
  });
}

// Build lanes (2026-11-16): several checks run at once on this Mac, one per lane. The build and e2e hold timing tests
// (page load) that fail falsely when two Next builds or two browsers compete for the machine, so that stretch runs on a
// limited number of lanes at a time (heavy_slots, below). The lock is taken just before the build and released as soon
// as e2e ends; every other step (the scripts tests too, EZD-1947) runs in parallel. EZD_HEAVY_LOCK=0 skips it.
const HEAVY = new Set(['build', 'database again', 'e2e']);
const heavyLock = heavyLockBase();
// Josh 2026-11-20: up to `heavy_slots` lanes run the heavy stretch at once (scripts/loop/heavy-lock.mjs). The count is
// read from vault/build/config.json in the build loop's checkout (EZD_BUILD_ROOT) each time a check waits; default 1.
const heavySlots = () => slotsFrom(path.join(process.env.EZD_BUILD_ROOT || dir, 'vault/build/config.json'));
let heavyHeld = null;
// EZD-2204: the ticket holding the merge turn (state.json in the build root) takes the next free slot before any
// other waiting lane; the ticket is EZD_TICKET or the worktree folder's name. A check that waited writes one line to
// the build root's vault/build/loop.log (when that folder exists): the ticket, whether it held the turn, the wait.
const buildDir = path.join(process.env.EZD_BUILD_ROOT || dir, 'vault/build');
const ticket = process.env.EZD_TICKET || path.basename(dir);
const pollMs = () => { const n = Number(process.env.EZD_HEAVY_POLL_MS); return n > 0 ? n : 5000; };
async function takeHeavy() {
  if (heavyHeld || process.env.EZD_HEAVY_LOCK === '0') return;
  let said = false;
  const started = Date.now();
  markWaiting(heavyLock, ticket);
  try {
    for (;;) {
      // EZD-2249: the marker is rewritten on every poll, so the loop's check timer knows this check still waits.
      markWaiting(heavyLock, ticket);
      const holder = turnHolder(path.join(buildDir, 'state.json'));
      heavyHeld = takeInTurn(heavyLock, heavySlots(), `lane ${lane} ${dir}`, { ticket, holder });
      if (heavyHeld) {
        if (said) {
          const line = waitLine({ ticket, held: holder === ticket, secs: Math.round((Date.now() - started) / 1000) });
          console.log(line);
          try { if (existsSync(buildDir)) appendFileSync(path.join(buildDir, 'loop.log'), `[${new Date().toISOString().replace(/\.\d+Z$/, 'Z')}] ${line}\n`); } catch {}
        }
        return;
      }
      if (!said) { console.log('wait another lane is running its build and e2e; waiting for it'); said = true; }
      await new Promise((r) => setTimeout(r, pollMs()));
    }
  } finally { unmarkWaiting(heavyLock); }
}
function dropHeavy() { release(heavyHeld); heavyHeld = null; }

// 2026-12-29 (Josh: "the build keep crashing my computer"): the kernel panics of 12-24, 12-27 and 12-29 all show about
// 15 MB of free memory, Docker's virtual machine at 12.3 GB and a large node process on top. The type-aware steps take
// 3 to 8 GB each and typecheck and lint ran with no limit across lanes, beside another lane's build. One of these steps
// runs at a time on this Mac, whatever heavy_slots says. A lane waiting here may hold a heavy slot (build); a lane
// holding this lock never waits for one, so the two locks cannot block each other. EZD_HEAVY_LOCK=0 skips it.
const MEMORY = new Set(['typecheck', 'lint', 'build']);
const memoryLock = path.join(os.tmpdir(), 'ezdraft-check-memory.lock');
let memoryHeld = null;
async function takeMemory(name) {
  if (memoryHeld || process.env.EZD_HEAVY_LOCK === '0') return;
  let said = false;
  while (!(memoryHeld = tryTake(memoryLock, 1, `lane ${lane} ${dir}`))) {
    if (!said) { console.log(`wait another lane is running a step that needs a lot of memory; ${name} waits for it`); said = true; }
    await new Promise((r) => setTimeout(r, pollMs()));
  }
}
function dropMemory() { release(memoryHeld); memoryHeld = null; }

// EZD-1965 (2026-11-23: `supabase db reset` processes outlived their checks by days): when the check is stopped
// (SIGTERM, SIGINT) or exits early, every step group still alive gets SIGTERM, then SIGKILL 10 s later. The SIGKILL
// comes from a detached reaper in its own process group, because the loop SIGKILLs a stopped check itself 10 s after
// its SIGTERM (scripts/loop/check-run.mjs) and this process may not live to send it.
const KILL_GRACE_MS = 10000;
const groups = new Set();
const groupAlive = (g) => { try { process.kill(-g, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
// EZD-1988: the reaper and the step-group stop record each signal in the shared signal record
// (scripts/loop/signal-log.mjs) before sending it, so a CLAUDE DIED line can name them.
const REAPER = `
const { appendFileSync } = require('node:fs');
const [file, grace, ...groups] = process.argv.slice(1).map((a, i) => (i === 0 ? a : Number(a)));
const alive = (g) => { try { process.kill(-g, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const note = (g) => { try { appendFileSync(file, JSON.stringify({ ts: new Date().toISOString(), by: 'check SIGKILL reaper (scripts/check.mjs)', from: process.pid, target: -g, signal: 'SIGKILL' }) + '\\n'); } catch {} };
const until = Date.now() + grace;
const tick = setInterval(() => {
  const live = groups.filter(alive);
  if (!live.length) process.exit(0);
  if (Date.now() >= until) { for (const g of live) { note(g); try { process.kill(-g, 'SIGKILL'); } catch {} } process.exit(0); }
}, 200);
`;
// EZD-1970: Playwright starts the e2e web server in its own process group, out of reach of the step-group kill, so once
// e2e has started the groups listening on the lane web port are killed with the steps.
const webPort = portConfig(env, lane);
let e2eStarted = false;
let stopped = false;
function stopSteps() {
  if (stopped) return [];
  stopped = true;
  if (e2eStarted) { try { for (const g of listenerGroups(webPort)) groups.add(g); } catch {} }
  const live = [...groups].filter(groupAlive);
  if (!live.length) return [];
  for (const g of live) sendSignal(-g, 'SIGTERM', 'check step-group stop (scripts/check.mjs)');
  try {
    spawn(process.execPath, ['-e', REAPER, signalLogPath(), String(KILL_GRACE_MS), ...live.map(String)], { detached: true, stdio: 'ignore' }).unref();
  } catch {}
  return live;
}
process.on('exit', () => { stopSteps(); dropHeavy(); dropMemory(); try { unmarkWaiting(heavyLock); } catch {} });
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.on(sig, () => {
    dropHeavy();
    dropMemory();
    const live = stopSteps();
    // Wait (up to the grace and a little) for the groups to go, so the next check does not meet them; the reaper
    // sends the SIGKILL.
    const until = Date.now() + KILL_GRACE_MS + 1000;
    const wait = () => (live.some(groupAlive) && Date.now() < until ? setTimeout(wait, 200) : process.exit(1));
    wait();
  });
}

// EZD-2047: e2e failed because the Playwright config could not read the lane database ("Local Supabase is not
// running"), though the database again step had just passed. Run db:up once more (after the Docker check, as the
// database steps do) and e2e once more; any other e2e failure is not retried. Resolves the rerun's result, or one with
// `down` set (the LANE DATABASE DOWN line) when db:up fails or the rerun loses the database again.
async function laneRetry(first, cmd, argv) {
  // No FAIL word here: the first failure line of a check that stays red is the LANE DATABASE DOWN line.
  const said = `e2e (${first.secs}s) could not read the lane database; running db:up and e2e once more`;
  console.log(said); log.write(`\n${said}\n`);
  const cause = first.laneCause;
  const d = await waitForDocker({ env, track: (g) => groups.add(g), untrack: (g) => { if (!groupAlive(g)) groups.delete(g); } });
  if (d.line) { console.log(d.line); log.write(`\n${d.line}\n`); }
  if (!d.ok) return { ...first, down: `${LANE_DOWN_PREFIX}${cause}; ${d.line}` };
  const up = await run('database retry', 'pnpm', ['run', 'db:up']);
  if (up.code !== 0) {
    const last = (up.keyLines.length ? up.keyLines : up.tail).slice(-1)[0] || 'no output';
    return { ...up, down: `${LANE_DOWN_PREFIX}${cause}; db:up failed again (exit ${up.code}: ${last.trim()})` };
  }
  console.log(`ok   database retry (${up.secs}s)`);
  const f = await freePort(webPort, (l) => { console.log(l); log.write(`\n${l}\n`); });
  if (!f.ok) return { ...first, code: 1, keyLines: [f.lines[f.lines.length - 1]], tail: f.lines };
  const again = await run('e2e', cmd, argv);
  console.log(LANE_RETRY_LINE); log.write(`\n${LANE_RETRY_LINE}\n`);
  if (again.code !== 0 && again.laneCause) return { ...again, down: `${LANE_DOWN_PREFIX}${again.laneCause}` };
  return { ...again, secs: first.secs + up.secs + again.secs };
}

// The lane database stayed down: the DOWN line is the first failure line on stdout and in check-failures.log.
function failDown(line, r) {
  dropHeavy();
  console.log(line);
  log.write(`\n${line}\n`);
  writeFailures(`${line}\nstep: e2e\nfull log: ${logPath}\n\n== failure lines ==\n${line}\n\n== last lines ==\n${(r.tail || []).slice(-200).join('\n')}\n`);
  log.end();
  console.log(`CHECK FAIL at e2e after ${Math.round((Date.now() - t0) / 1000)}s; details: ${failPath}`);
  process.exit(1);
}

if (!existsSync(path.join(dir, 'package.json'))) { console.log(`CHECK FAIL: no package.json in ${dir}`); process.exit(1); }
const t0 = Date.now();
for (const [name, cmd, argv] of steps) {
  if (HEAVY.has(name)) await takeHeavy();
  if (name === 'database' || name === 'database again') {
    // EZD-1966: a Docker that is down (crash, update) is waited for, not reported as a failed ticket.
    const d = await waitForDocker({ env, track: (g) => groups.add(g), untrack: (g) => { if (!groupAlive(g)) groups.delete(g); } });
    if (d.line) { console.log(d.line); log.write(`\n${d.line}\n`); }
    if (!d.ok) {
      writeFailures(databaseFailureText({ step: `${name} (Docker check before it)`, command: `${dockerConfig(env).docker} info`, logPath, first: d.line }));
      log.end();
      console.log(`CHECK FAIL at ${name} after ${Math.round((Date.now() - t0) / 1000)}s; details: ${failPath}`);
      process.exit(1);
    }
  }
  if (name === 'e2e') {
    // EZD-1970: a stale server left on this lane's web port would be reused by Playwright; free the port first.
    e2eStarted = true;
    const f = await freePort(webPort, (l) => { console.log(l); log.write(`\n${l}\n`); });
    if (!f.ok) {
      const busy = f.lines[f.lines.length - 1];
      dropHeavy();
      writeFailures(`step: e2e\ncommand: free port ${webPort.port} before e2e\nfull log: ${logPath}\n\n== failure lines ==\n${busy}\n`);
      log.end();
      console.log(`CHECK FAIL at e2e after ${Math.round((Date.now() - t0) / 1000)}s; details: ${failPath}`);
      process.exit(1);
    }
  }
  if (MEMORY.has(name)) await takeMemory(name);
  let r = await run(name, cmd, argv);
  dropMemory();
  if (name === 'e2e' && r.code !== 0 && r.laneCause) r = await laneRetry(r, cmd, argv);
  if (r.down) failDown(r.down, r);
  if (name === 'database' && r.code === 0) {
    // Next.js bakes NEXT_PUBLIC_* into the build, so the build and the e2e server need this lane's stack values.
    const e = spawnSync(process.execPath, [path.join(dir, 'scripts/db/local.mjs'), 'env'], { cwd: dir, env, encoding: 'utf8', timeout: 150000, killSignal: 'SIGKILL' });
    if (e.status === 0) { try { Object.assign(env, JSON.parse(e.stdout.trim())); } catch {} }
  }
  if (name === 'e2e') dropHeavy();
  // EZD-2206: whether the database step restored the saved copy or did the full reset, with the seconds.
  if (r.dbMode) { const m = `${name}: ${r.dbMode}`; console.log(m); log.write(`\n${m}\n`); }
  console.log(`${r.code === 0 ? 'ok  ' : 'FAIL'} ${name} (${r.secs}s)`);
  if (r.code !== 0) {
    if (isDatabaseStage(name)) writeFailures(databaseFailureText({ step: name, command: `${cmd} ${argv.join(' ')}`, logPath, keyLines: r.keyLines || [], tail: r.tail }));
    else writeFailures(`step: ${name}\ncommand: ${cmd} ${argv.join(' ')}\nfull log: ${logPath}\n\n== failure lines ==\n${(r.keyLines || []).join('\n')}\n\n== last lines ==\n${r.tail.slice(-200).join('\n')}\n`);
    log.end();
    console.log(`CHECK FAIL at ${name} after ${Math.round((Date.now() - t0) / 1000)}s; details: ${failPath}`);
    process.exit(1);
  }
}
log.end();
try { if (existsSync(failPath)) writeFileSync(failPath, ''); } catch {}
console.log(`CHECK PASS${fast ? ' (fast)' : ''}${part ? ` (part ${part})` : ''} in ${Math.round((Date.now() - t0) / 1000)}s`);
