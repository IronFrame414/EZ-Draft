// Heavy-check slots (Josh 2026-11-20): up to heavy_slots lanes run the build and e2e stretch at once.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { holderWaits, holders, markWaiting, release, slotPath, slotsFrom, takeInTurn, tryTake, turnHolder, unmarkWaiting, waitDir, waitLine } from '../heavy-lock.mjs';

const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'heavy-'));

test('slot 1 keeps the old lock name; slot n adds .n', () => {
  assert.equal(slotPath('/t/lock', 0), '/t/lock');
  assert.equal(slotPath('/t/lock', 1), '/t/lock.2');
});

test('the slot count comes from heavy_slots, 1 when missing or out of range', () => {
  const d = tmp();
  try {
    const f = path.join(d, 'config.json');
    for (const [v, want] of [[2, 2], [1, 1], [0, 1], [9, 1], ['2', 2], [1.5, 1]]) { writeFileSync(f, JSON.stringify({ heavy_slots: v })); assert.equal(slotsFrom(f), want, `heavy_slots ${v}`); }
    writeFileSync(f, '{}'); assert.equal(slotsFrom(f), 1);
    assert.equal(slotsFrom(path.join(d, 'missing.json')), 1);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('with 2 slots two holders get in and a third waits; with 1 slot only one gets in', () => {
  const d = tmp();
  try {
    const base = path.join(d, 'lock');
    const a = tryTake(base, 2, 'lane 1', process.pid);
    const b = tryTake(base, 2, 'lane 2', process.pid);
    assert.deepEqual([a, b], [base, `${base}.2`]);
    assert.equal(tryTake(base, 2, 'lane 3', process.pid), null);
    assert.equal(holders(base).length, 2);
    release(b);
    assert.equal(tryTake(base, 1, 'lane 3', process.pid), null, 'one slot: slot 1 is still held');
    assert.equal(tryTake(base, 2, 'lane 3', process.pid), `${base}.2`);
    release(a); release(`${base}.2`);
    assert.deepEqual(holders(base), []);
  } finally { rmSync(d, { recursive: true, force: true }); }
});

test('a slot whose process has ended is taken back', async () => {
  const d = tmp();
  try {
    const base = path.join(d, 'lock');
    const child = spawn(process.execPath, ['-e', '']);
    await new Promise((r) => child.on('exit', r));
    assert.equal(tryTake(base, 1, 'gone', child.pid), base);
    assert.equal(tryTake(base, 1, 'new', process.pid), base);
    assert.match(holders(base)[0], new RegExp(`^${process.pid} new$`));
  } finally { rmSync(d, { recursive: true, force: true }); }
});

// EZD-1947 (audit 2026-11-23 P3): the scripts tests run outside the heavy lock. The real scripts/check.mjs runs on a
// throwaway folder with stub `pnpm` and `docker`; each step records which process holds the heavy lock as it starts.
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const probe = (step) => `
const { appendFileSync, readFileSync } = require('node:fs');
let pid = 'none';
try { pid = readFileSync(process.env.PROBE_LOCK + '/pid', 'utf8').split(' ')[0]; } catch {}
appendFileSync(process.env.PROBE_RECORD, ${step} + ' ' + pid + '\\n');
`;

function checkFixture() {
  const d = tmp();
  const work = path.join(d, 'work');
  const bin = path.join(d, 'bin');
  const tmpdir = path.join(d, 'tmp');
  for (const p of [bin, tmpdir, path.join(work, 'app/test-harness/net-guard'), path.join(work, 'scripts/loop/__tests__')]) mkdirSync(p, { recursive: true });
  writeFileSync(path.join(work, 'package.json'), '{}\n');
  writeFileSync(path.join(work, 'app/test-harness/net-guard/preload.mjs'), '');
  writeFileSync(path.join(work, 'scripts/loop/__tests__/probe.test.mjs'),
    `import { createRequire } from 'node:module';\nconst require = createRequire(import.meta.url);\n${probe("'scripts tests'")}`);
  // pnpm stub: the step is named by its plain arguments (install, db:up, typecheck, lint, test, build, test:e2e).
  writeFileSync(path.join(bin, 'pnpm'), `#!${process.execPath}\n${probe("process.argv.slice(2).filter((a) => !a.startsWith('-') && !a.includes('/') && a !== 'run').join(' ')")}`);
  writeFileSync(path.join(bin, 'docker'), '#!/bin/sh\nexit 0\n');
  chmodSync(path.join(bin, 'pnpm'), 0o755);
  chmodSync(path.join(bin, 'docker'), 0o755);
  // EZD-1970: the check frees the lane web port before e2e. Here the lookup is a stub that finds nothing and the port
  // is not a lane's, so this test never signals a real server on port 3000.
  writeFileSync(path.join(bin, 'lsof-none'), '#!/bin/sh\nexit 1\n');
  chmodSync(path.join(bin, 'lsof-none'), 0o755);
  const record = path.join(d, 'record.txt');
  writeFileSync(record, '');
  const lock = path.join(tmpdir, 'ezdraft-check-heavy.lock');
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: tmpdir, EZD_BUILD_ROOT: work, EZD_LANE: '0',
    EZD_DOCKER_CMD: path.join(bin, 'docker'), EZD_PORT_LSOF_CMD: path.join(bin, 'lsof-none'), EZD_CHECK_WEB_PORT: '59970',
    PROBE_RECORD: record, PROBE_LOCK: lock };
  delete env.EZD_HEAVY_LOCK;
  delete env.NODE_TEST_CONTEXT; // so the check's own node --test runs the probe file, not as this runner's child
  // EZD-2204: extra environment for one run (its ticket, a fast poll); none for the tests above.
  const run = (extra = {}) => {
    const p = spawn(process.execPath, [path.join(ROOT, 'scripts/check.mjs'), work], { cwd: work, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (b) => { out += b; });
    p.stderr.on('data', (b) => { out += b; });
    return { pid: String(p.pid), done: new Promise((resolve) => p.on('close', (code) => resolve({ code, out }))) };
  };
  const steps = () => readFileSync(record, 'utf8').trim().split('\n').filter(Boolean);
  return { d, work, lock, run, steps };
}

test('check.mjs takes the heavy lock just before build and releases it after e2e; the scripts tests run before it', async () => {
  const f = checkFixture();
  try {
    const c = f.run();
    const r = await c.done;
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /CHECK PASS in/);
    const who = (s) => s.replace(` ${c.pid}`, ' check');
    assert.deepEqual(f.steps().map(who), [
      'install none', 'db:up none', 'typecheck none', 'lint none', 'test none',
      'scripts tests none',
      'build check', 'db:up check', 'test:e2e check',
    ]);
    assert.equal(existsSync(f.lock), false, 'the lock is released after e2e');
  } finally { rmSync(f.d, { recursive: true, force: true }); }
});

test('while another lane holds the only heavy slot, the scripts tests still run and the build waits for the slot', async () => {
  const f = checkFixture();
  const other = tryTake(f.lock, 1, 'other lane', process.pid); // this test process plays the other lane
  try {
    assert.equal(other, f.lock);
    const c = f.run();
    const until = Date.now() + 60000;
    while (!f.steps().some((s) => s.startsWith('scripts tests')) && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
    assert.ok(f.steps().includes(`scripts tests ${process.pid}`), `the scripts tests ran while the other lane held the slot: ${f.steps()}`);
    await new Promise((r) => setTimeout(r, 1000));
    assert.ok(!f.steps().some((s) => s.startsWith('build')), 'the build has not started');
    release(other);
    const r = await c.done;
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /waiting for it/);
    assert.deepEqual(f.steps().slice(-3), [`build ${c.pid}`, `db:up ${c.pid}`, `test:e2e ${c.pid}`]);
  } finally { release(other); rmSync(f.d, { recursive: true, force: true }); }
});

test('the running loop picks up a changed check.mjs at the next gate: each gate spawns scripts/check.mjs anew', () => {
  const loop = readFileSync(path.join(ROOT, 'scripts/loop.mjs'), 'utf8');
  assert.match(loop, /runCheck\(\{[^}]*scripts\/check\.mjs/);
  assert.doesNotMatch(loop, /import[^;]*['"][./]*check\.mjs['"]/);
});

// EZD-2204 (overwatch 2026-12-20): the ticket holding the merge turn takes the next free slot ahead of other waiting
// lanes. In the unit tests this test process plays every lane; live child processes stand in for other waiting lanes.
const sleeper = () => spawn(process.execPath, ['-e', 'setTimeout(() => {}, 600000)'], { stdio: 'ignore' });
const stop = (c) => { try { c.kill('SIGKILL'); } catch {} };

// AC-EZD-2204-1: a freed slot goes to the waiting holder before any other waiting lane.
test('a freed slot goes to the waiting merge-turn holder, not to another waiting lane that polls first', () => {
  const d = tmp();
  const h = sleeper();
  try {
    const base = path.join(d, 'lock');
    const other = tryTake(base, 1, 'other lane');
    markWaiting(base, 'EZD-H', h.pid);
    markWaiting(base, 'EZD-X', process.pid);
    release(other);
    assert.equal(takeInTurn(base, 1, 'lane x', { ticket: 'EZD-X', holder: 'EZD-H' }), null, 'the other lane polls first and leaves the slot');
    assert.equal(takeInTurn(base, 1, 'lane h', { ticket: 'EZD-H', holder: 'EZD-H', pid: h.pid }), base, 'the holder takes it');
    unmarkWaiting(base, h.pid);
    assert.equal(takeInTurn(base, 1, 'lane x', { ticket: 'EZD-X', holder: 'EZD-H' }), null, 'one slot: the holder has it');
    release(base);
    assert.equal(takeInTurn(base, 1, 'lane x', { ticket: 'EZD-X', holder: 'EZD-H' }), base, 'with the holder in, the other lane gets the next slot');
  } finally { stop(h); rmSync(d, { recursive: true, force: true }); }
});

// AC-EZD-2204-2 (no holder: order as before); AC-EZD-2204-4 (never more lanes in the heavy stretch than heavy_slots).
test('with no merge turn held, waiting lanes get slots as before: the first to poll takes it', () => {
  const d = tmp();
  const y = sleeper();
  try {
    const base = path.join(d, 'lock');
    markWaiting(base, 'EZD-Y', y.pid);
    markWaiting(base, 'EZD-X', process.pid);
    assert.equal(takeInTurn(base, 2, 'lane x', { ticket: 'EZD-X', holder: '' }), base);
    assert.equal(takeInTurn(base, 2, 'lane y', { ticket: 'EZD-Y', holder: '', pid: y.pid }), `${base}.2`);
    assert.equal(takeInTurn(base, 2, 'lane z', { ticket: 'EZD-Z', holder: '' }), null, 'never more than heavy_slots');
  } finally { stop(y); rmSync(d, { recursive: true, force: true }); }
});

// AC-EZD-2204-2: two slots, one holder.
test('two slots, one holder: the holder takes the first slot that frees and the other slot is given as before', () => {
  const d = tmp();
  const h = sleeper();
  try {
    const base = path.join(d, 'lock');
    const a = tryTake(base, 2, 'lane a');
    const b = tryTake(base, 2, 'lane b');
    markWaiting(base, 'EZD-H', h.pid);
    markWaiting(base, 'EZD-X', process.pid);
    release(b);
    assert.equal(takeInTurn(base, 2, 'lane x', { ticket: 'EZD-X', holder: 'EZD-H' }), null);
    assert.equal(takeInTurn(base, 2, 'lane h', { ticket: 'EZD-H', holder: 'EZD-H', pid: h.pid }), `${base}.2`);
    unmarkWaiting(base, h.pid);
    release(a);
    assert.equal(takeInTurn(base, 2, 'lane x', { ticket: 'EZD-X', holder: 'EZD-H' }), base, 'the next slot goes to the first lane to poll');
    assert.equal(holders(base).length, 2);
  } finally { stop(h); rmSync(d, { recursive: true, force: true }); }
});

// AC-EZD-2204-3: a running heavy stretch is never made to give up its slot.
test('a check already in its heavy stretch keeps its slot while the merge-turn holder waits', () => {
  const d = tmp();
  const h = sleeper();
  try {
    const base = path.join(d, 'lock');
    tryTake(base, 2, 'lane a');
    tryTake(base, 2, 'lane b');
    const before = holders(base);
    markWaiting(base, 'EZD-H', h.pid);
    for (let i = 0; i < 3; i++) assert.equal(takeInTurn(base, 2, 'lane h', { ticket: 'EZD-H', holder: 'EZD-H', pid: h.pid }), null);
    assert.deepEqual(holders(base), before, 'both running checks still hold their slots');
  } finally { stop(h); rmSync(d, { recursive: true, force: true }); }
});

test('the holder goes first only while its check lives and waits; markers of ended checks are removed', async () => {
  const d = tmp();
  try {
    const base = path.join(d, 'lock');
    const gone = spawn(process.execPath, ['-e', '']);
    await new Promise((r) => gone.on('exit', r));
    markWaiting(base, 'EZD-H', gone.pid);
    assert.equal(holderWaits(base, 'EZD-H'), false);
    assert.equal(existsSync(path.join(waitDir(base), String(gone.pid))), false);
    assert.equal(takeInTurn(base, 1, 'lane x', { ticket: 'EZD-X', holder: 'EZD-H' }), base, 'a holder not waiting for a slot holds nobody back');
    const s = path.join(d, 'state.json');
    writeFileSync(s, JSON.stringify({ merge_turn: { ticket: 'EZD-H', since: '2026-12-20T17:22:41Z', round: 1, held: [] } }));
    assert.equal(turnHolder(s), 'EZD-H');
    writeFileSync(s, JSON.stringify({ running: {} }));
    assert.equal(turnHolder(s), '');
    assert.equal(turnHolder(path.join(d, 'missing.json')), '');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

// AC-EZD-2204-5: the loop.log line's wording.
test('the wait line names the ticket, whether it held the merge turn, and the wait in seconds', () => {
  assert.equal(waitLine({ ticket: 'EZD-3004', held: true, secs: 2280 }), 'EZD-3004 waited 2280s for a heavy-check slot (held the merge turn)');
  assert.equal(waitLine({ ticket: 'EZD-3008', held: false, secs: 12 }), 'EZD-3008 waited 12s for a heavy-check slot (did not hold the merge turn)');
});

// AC-EZD-2204-1 and AC-EZD-2204-5 end to end: the real check.mjs, and one loop.log line per check that waited.
test('check.mjs: the merge-turn holder that started waiting last builds first, and each wait is one loop.log line', async () => {
  const f = checkFixture();
  const build = path.join(f.work, 'vault/build');
  mkdirSync(build, { recursive: true });
  writeFileSync(path.join(build, 'state.json'), JSON.stringify({ merge_turn: { ticket: 'EZD-H', since: '2026-12-20T17:22:41Z', round: 1, held: [] } }));
  const other = tryTake(f.lock, 1, 'other lane', process.pid);
  const until = Date.now() + 90000;
  const waitFor = async (ok, what) => { while (!ok()) { assert.ok(Date.now() < until, what); await new Promise((r) => setTimeout(r, 100)); } };
  const waiting = (pid) => existsSync(path.join(waitDir(f.lock), pid));
  try {
    // Lane x polls 20 times as often as the holder: without the merge-turn order it would take the freed slot.
    const x = f.run({ EZD_TICKET: 'EZD-X', EZD_HEAVY_POLL_MS: '50' });
    await waitFor(() => waiting(x.pid), 'lane x waits for a slot');
    const h = f.run({ EZD_TICKET: 'EZD-H', EZD_HEAVY_POLL_MS: '1000' });
    await waitFor(() => waiting(h.pid), 'the holder waits for a slot');
    await new Promise((r) => setTimeout(r, 1500));
    release(other);
    const [rx, rh] = await Promise.all([x.done, h.done]);
    assert.equal(rx.code, 0, rx.out);
    assert.equal(rh.code, 0, rh.out);
    const builds = f.steps().filter((s) => s.startsWith('build '));
    assert.deepEqual(builds, [`build ${h.pid}`, `build ${x.pid}`], 'the holder built first');
    const lines = readFileSync(path.join(build, 'loop.log'), 'utf8').trim().split('\n');
    assert.equal(lines.length, 2, lines.join('\n'));
    const m = lines.map((l) => l.match(/^\[\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ\] (EZD-[HX]) waited (\d+)s for a heavy-check slot \((held|did not hold) the merge turn\)$/));
    assert.ok(m.every(Boolean), lines.join('\n'));
    const by = Object.fromEntries(m.map((r) => [r[1], { secs: Number(r[2]), held: r[3] === 'held' }]));
    assert.equal(by['EZD-H'].held, true);
    assert.equal(by['EZD-X'].held, false);
    assert.ok(by['EZD-H'].secs >= 1, 'the holder waited at least the 1.5 s the slot stayed held');
    assert.ok(by['EZD-X'].secs >= by['EZD-H'].secs, 'lane x waited longer: it started first and built second');
    assert.deepEqual(readdirSync(waitDir(f.lock)), [], 'no waiting marker is left');
  } finally { release(other); rmSync(f.d, { recursive: true, force: true }); }
});
