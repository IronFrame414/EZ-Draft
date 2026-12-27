// EZD-2058: an interrupted ticket keeps its work, a loop-code restart stops running builders instead of draining, and a
// footprint is tried twice before a ticket builds alone. Git runs in a scratch repo; claude runs are stubbed (a stub
// "builder" is a plain node process in its own group); nothing here starts docker, launchd or the database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  createAloneNote, interruptedFirst, interruptedPrompt, leftoverGroups, liveTargets, predictWithRetry, psList, recoverAll,
  recoverOne, resumeFiles, resumeWorktree, stopGroups, wipMessage, worktreeOf,
} from '../recovery.mjs';
import { createSelfRestart } from '../self-restart.mjs';
import { overlaps, readClaims, withClaims } from '../lanes.mjs';
// EZD-2224: never-ending helpers end by themselves when this test process is gone (and after 120 s).
import { idleGuard } from '../../../app/test-harness/timing/bounded-child.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

// A scratch main checkout on develop, with git(args, cwd) shaped like scripts/loop.mjs git().
function repo() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ezd-2058-'));
  const git = (args, cwd = dir) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8' }); return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() }; };
  git(['init', '-q', '-b', 'develop']); git(['config', 'user.email', 't@t']); git(['config', 'user.name', 't']);
  writeFileSync(path.join(dir, 'a.txt'), 'a\n'); git(['add', '.']); git(['commit', '-q', '-m', 'base']);
  return { dir, git, done: () => rmSync(dir, { recursive: true, force: true }) };
}
// A ticket worktree on t/<id>, as doTicket makes it.
function ticketTree(r, id) {
  const wt = worktreeOf(r.dir, id);
  mkdirSync(path.dirname(wt), { recursive: true });
  assert.ok(r.git(['worktree', 'add', '-q', '-B', `t/${id}`, wt, 'develop']).ok);
  return wt;
}
const commitIn = (r, wt, file, text, msg) => { writeFileSync(path.join(wt, file), text); r.git(['add', '-A'], wt); assert.ok(r.git(['commit', '-q', '-m', msg], wt).ok); };
const branchExists = (r, id) => r.git(['rev-parse', '-q', '--verify', `refs/heads/t/${id}`]).ok;

test('AC-EZD-2058-1, AC-EZD-2058-4: a branch with commits is kept and resumed, the try count is unchanged and the claim is taken again', () => {
  const r = repo();
  try {
    const wt = ticketTree(r, 'EZD-901');
    commitIn(r, wt, 'b.txt', 'b\n', 'feat(EZD-901): part one');
    commitIn(r, wt, 'c.txt', 'c\n', 'feat(EZD-901): part two');
    const s = { running: { 'EZD-901': { lane: 2, title: 'x', started: '2026-12-01T22:00:00Z' } }, retries: { 'EZD-901': 1 }, retry_log: {} };
    const before = JSON.stringify({ retries: s.retries, retry_log: s.retry_log });
    const logs = [];
    // claims.json before recovery cleared it: the footprint plus a file claimed with claim.mjs while it built.
    const claims = { 'EZD-901': { lane: 2, files: ['scripts/x.mjs', 'docs/extra.md'] } };
    recoverAll({ s, root: r.dir, git: r.git, log: (m) => logs.push(m), known: () => true, claims });
    // Kept: worktree and branch, both commits.
    assert.ok(existsSync(wt));
    assert.ok(branchExists(r, 'EZD-901'));
    assert.deepEqual(s.running, {});
    const mark = s.interrupted['EZD-901'];
    assert.equal(mark.commits.length, 2);
    assert.match(mark.commits[0], /feat\(EZD-901\): part two$/);
    assert.match(mark.commits[1], /feat\(EZD-901\): part one$/);
    // The interruption is not a failed try (EZD-2056 counter unchanged).
    assert.equal(JSON.stringify({ retries: s.retries, retry_log: s.retry_log }), before);
    assert.ok(logs.some((l) => /recovering: EZD-901 was interrupted; its work is kept \(2 commit\(s\) on t\/EZD-901\); it resumes first/.test(l)));
    assert.ok(!logs.some((l) => /starting it fresh/.test(l)));
    // Claim retaken: footprint plus what it held and changed; another ticket's overlapping claim keeps it out.
    const files = resumeFiles(['scripts/x.mjs', 'app/a.ts'], mark);
    for (const f of ['scripts/x.mjs', 'app/a.ts', 'docs/extra.md', 'b.txt', 'c.txt']) assert.ok(files.includes(f), f);
    mkdirSync(path.join(r.dir, 'vault/build'), { recursive: true });
    assert.equal(overlaps(files, { 'EZD-902': { lane: 1, files: ['docs/extra.md'] } }, 'EZD-901').length, 1);
    withClaims(r.dir, (cl) => { cl['EZD-901'] = { lane: 2, files }; });
    assert.deepEqual(readClaims(r.dir)['EZD-901'].files, files);
    // It goes first in line.
    assert.deepEqual(interruptedFirst([{ id: 'EZD-100' }, { id: 'EZD-901' }, { id: 'EZD-200' }], s.interrupted).map((t) => t.id), ['EZD-901', 'EZD-100', 'EZD-200']);
    // doTicket's worktree: the same one, on the kept branch, with the commits; the prompt names them.
    const rw = resumeWorktree({ root: r.dir, id: 'EZD-901', git: r.git });
    assert.equal(rw.ok, true);
    assert.equal(rw.commits.length, 2);
    assert.equal(r.git(['rev-parse', '--abbrev-ref', 'HEAD'], wt).out, 't/EZD-901');
    const p = interruptedPrompt('EZD-901', rw.commits);
    assert.match(p, /interrupted/);
    assert.match(p, /not a failed try/);
    assert.match(p, /feat\(EZD-901\): part one/);
    assert.match(p, /do not start over/);
    assert.match(p, /run the check/);
  } finally { r.done(); }
});

test('AC-EZD-2058-1, AC-EZD-2058-4: uncommitted edits only are saved as a WIP commit and the ticket resumes on it', () => {
  const r = repo();
  try {
    const wt = ticketTree(r, 'EZD-903');
    writeFileSync(path.join(wt, 'a.txt'), 'edited\n');
    writeFileSync(path.join(wt, 'new.txt'), 'new\n');
    const s = { running: { 'EZD-903': { lane: 1 } }, retries: {} };
    recoverAll({ s, root: r.dir, git: r.git, log: () => {}, known: () => true });
    assert.equal(r.git(['status', '--porcelain'], wt).out, '');
    assert.equal(r.git(['log', '-1', '--format=%s', 't/EZD-903']).out, wipMessage('EZD-903'));
    assert.equal(readFileSync(path.join(wt, 'new.txt'), 'utf8'), 'new\n');
    assert.equal(r.git(['show', 't/EZD-903:a.txt']).out, 'edited');
    assert.equal(s.interrupted['EZD-903'].wip, true);
    assert.equal(s.interrupted['EZD-903'].commits.length, 1);
    assert.deepEqual(s.retries, {});
    assert.match(interruptedPrompt('EZD-903', s.interrupted['EZD-903'].commits, true), /not yet committed/);
  } finally { r.done(); }
});

test('AC-EZD-2058-1, AC-EZD-2058-4: a branch with no commits starts fresh (worktree and branch removed)', () => {
  const r = repo();
  try {
    const wt = ticketTree(r, 'EZD-904');
    const s = { running: { 'EZD-904': { lane: 0 } } };
    const logs = [];
    recoverAll({ s, root: r.dir, git: r.git, log: (m) => logs.push(m), known: () => true });
    assert.equal(existsSync(wt), false);
    assert.equal(branchExists(r, 'EZD-904'), false);
    assert.equal(s.interrupted['EZD-904'], undefined);
    assert.ok(logs.some((l) => /EZD-904 was interrupted before it made a commit; starting it fresh/.test(l)));
  } finally { r.done(); }
});

test('AC-EZD-2058-1: an unfinished merge is aborted before the WIP commit, so no conflict markers are committed', () => {
  const r = repo();
  try {
    const wt = ticketTree(r, 'EZD-905');
    commitIn(r, wt, 'a.txt', 'branch\n', 'feat(EZD-905): change a');
    writeFileSync(path.join(r.dir, 'a.txt'), 'develop\n'); r.git(['commit', '-q', '-am', 'develop moves']);
    assert.equal(r.git(['merge', '-q', '--no-edit', 'develop'], wt).ok, false); // conflict, MERGE_HEAD set
    const res = recoverOne({ root: r.dir, id: 'EZD-905', git: r.git });
    assert.equal(res.mode, 'resume');
    assert.deepEqual(res.aborted, ['merge']);
    assert.equal(res.wip, false);
    assert.equal(r.git(['show', 't/EZD-905:a.txt']).out, 'branch');
  } finally { r.done(); }
});

test('AC-EZD-2058-1: a kept branch whose worktree is gone gets a new worktree on that branch', () => {
  const r = repo();
  try {
    const wt = ticketTree(r, 'EZD-906');
    commitIn(r, wt, 'b.txt', 'b\n', 'feat(EZD-906): work');
    rmSync(wt, { recursive: true, force: true });
    const s = { running: { 'EZD-906': { lane: 0 } } };
    recoverAll({ s, root: r.dir, git: r.git, log: () => {}, known: () => true });
    assert.equal(s.interrupted['EZD-906'].commits.length, 1);
    const rw = resumeWorktree({ root: r.dir, id: 'EZD-906', git: r.git });
    assert.equal(rw.ok, true);
    assert.equal(readFileSync(path.join(wt, 'b.txt'), 'utf8'), 'b\n');
  } finally { r.done(); }
});

test('AC-EZD-2058-1: a repair or perf run, and a try already counted as failed, start fresh', () => {
  const r = repo();
  try {
    for (const id of ['EZD-REPAIR-x1', 'EZD-907']) { const wt = ticketTree(r, id); commitIn(r, wt, `${id}.txt`, 'x\n', `fix: ${id}`); }
    const s = { running: { 'EZD-REPAIR-x1': { lane: 0 }, 'EZD-907': { lane: 1, counted: true } }, retries: { 'EZD-907': 1 } };
    recoverAll({ s, root: r.dir, git: r.git, log: () => {}, known: (id) => !id.startsWith('EZD-REPAIR') });
    assert.equal(branchExists(r, 'EZD-REPAIR-x1'), false);
    assert.equal(branchExists(r, 'EZD-907'), false);
    assert.deepEqual(s.interrupted, {});
    assert.deepEqual(s.retries, { 'EZD-907': 1 });
  } finally { r.done(); }
});

test('AC-EZD-2058-1: a worktree folder without its git link is never committed in; develop is untouched and the work resumes', () => {
  const r = repo();
  try {
    const wt = ticketTree(r, 'EZD-909');
    commitIn(r, wt, 'b.txt', 'b\n', 'feat(EZD-909): work');
    rmSync(path.join(wt, '.git'));
    writeFileSync(path.join(wt, 'stray.txt'), 'x\n');
    writeFileSync(path.join(r.dir, 'state.json'), '{}\n'); // the main checkout is dirty at loop start
    const head = r.git(['rev-parse', 'develop']).out;
    const status = r.git(['status', '--porcelain']).out;
    const s = { running: { 'EZD-909': { lane: 0 } } };
    recoverAll({ s, root: r.dir, git: r.git, log: () => {}, known: () => true });
    assert.equal(r.git(['rev-parse', 'develop']).out, head);
    assert.equal(r.git(['status', '--porcelain']).out, status);
    assert.equal(s.interrupted['EZD-909'].commits.length, 1);
    const rw = resumeWorktree({ root: r.dir, id: 'EZD-909', git: r.git });
    assert.equal(rw.ok, true);
    assert.equal(r.git(['rev-parse', '--abbrev-ref', 'HEAD'], wt).out, 't/EZD-909');
    assert.equal(r.git(['rev-parse', 'develop']).out, head);
  } finally { r.done(); }
});

// ---------- AC-2: the restart stops builders ----------
const stub = (code) => spawn(process.execPath, ['-e', code], { detached: true, stdio: 'ignore' });
const waitUp = async (pid) => { for (let i = 0; i < 50 && !liveTargets([pid], psList()).length; i++) await new Promise((res) => setTimeout(res, 50)); };

test('AC-EZD-2058-2, AC-EZD-2058-4: after a good dry run the loop stops running builders at once, exits 75, and the restart resumes them', async () => {
  const r = repo();
  const procs = [];
  try {
    const wt = ticketTree(r, 'EZD-908');
    commitIn(r, wt, 'b.txt', 'b\n', 'feat(EZD-908): half done');
    writeFileSync(path.join(wt, 'c.txt'), 'not committed yet\n');
    // A stub builder in its own process group, with a child (its own check) in the same group.
    const builder = stub(`require('child_process').spawn(process.execPath, ['-e', ${JSON.stringify(idleGuard())}], { stdio: 'ignore' }); ${idleGuard()}`);
    procs.push(builder);
    await waitUp(builder.pid);
    const s = { running: { 'EZD-908': { lane: 1, groups: [{ pgid: builder.pid, boot: 1 }] } }, retries: {} };
    const sent = [];
    const exits = [];
    const logs = [];
    let saved = null;
    const self = createSelfRestart({
      log: (m) => logs.push(m), exit: (c) => exits.push(c), dryRun: () => ({ ok: true }),
      stop: () => {
        const res = stopGroups([-builder.pid], { by: 'test', graceMs: 3000, send: (t, sig) => { sent.push([t, sig]); try { process.kill(t, sig); } catch {} return true; } });
        assert.deepEqual(res.termed, [-builder.pid]);
        saved = JSON.parse(JSON.stringify(s)); // state written with the ticket still running
      },
    });
    self.onMerge('abc1234', ['scripts/loop/lanes.mjs']);
    // No STOP file: the running ticket does not hold the restart.
    assert.equal(self.tryRestart(1), 'restarting');
    assert.deepEqual(exits, [75]);
    assert.deepEqual(sent[0], [-builder.pid, 'SIGTERM']);
    assert.ok(logs.some((l) => /^RESTARTING for loop change abc1234; stopping 1 running ticket\(s\)/.test(l)));
    assert.equal(liveTargets([-builder.pid], psList()).length, 0, 'the whole builder group is gone');
    assert.ok(saved.running['EZD-908']);
    // The restarted loop: recovery keeps the work and the ticket resumes first.
    const logs2 = [];
    recoverAll({ s: saved, root: r.dir, git: r.git, log: (m) => logs2.push(m), known: () => true });
    assert.equal(saved.interrupted['EZD-908'].commits.length, 2); // its commit and the WIP commit
    assert.deepEqual(saved.retries, {});
    assert.equal(resumeWorktree({ root: r.dir, id: 'EZD-908', git: r.git }).ok, true);
  } finally { for (const p of procs) { try { process.kill(-p.pid, 'SIGKILL'); } catch {} } r.done(); }
});

test('AC-EZD-2058-2: the STOP file keeps the drain, and a failed dry run keeps building', () => {
  const stops = [];
  const exits = [];
  const logs = [];
  const self = createSelfRestart({ log: (m) => logs.push(m), exit: (c) => exits.push(c), dryRun: () => ({ ok: true }), stop: () => stops.push(1) });
  self.onMerge('abc1234', ['scripts/loop.mjs']);
  assert.equal(self.tryRestart(2, { waitForRunning: true }), 'waiting');
  assert.deepEqual(stops, []);
  assert.deepEqual(exits, []);
  assert.equal(self.tryRestart(0, { waitForRunning: true }), 'restarting');
  assert.deepEqual(exits, [75]);
  const bad = createSelfRestart({ log: (m) => logs.push(m), exit: (c) => exits.push(c), dryRun: () => ({ ok: false, error: 'SyntaxError: x' }), stop: () => stops.push(1) });
  bad.onMerge('def5678', ['scripts/loop/lanes.mjs']);
  assert.equal(bad.tryRestart(3), 'not-loaded');
  assert.deepEqual(stops, [1]); // only the first loop's stop ran (with nothing running)
  assert.deepEqual(exits, [75]);
  assert.ok(logs.includes('LOOP CHANGE NOT LOADED: SyntaxError: x'));
});

test('AC-EZD-2058-2: a process that ignores SIGTERM is killed after the grace time', async () => {
  const p = stub("process.on('SIGTERM', () => {}); " + idleGuard());
  try {
    await waitUp(p.pid);
    await new Promise((res) => setTimeout(res, 200)); // its SIGTERM handler is set
    const res = stopGroups([-p.pid], { by: 'test', graceMs: 600, send: (t, sig) => { try { process.kill(t, sig); } catch {} return true; } });
    assert.deepEqual(res.termed, [-p.pid]);
    assert.deepEqual(res.killed, [-p.pid]);
    await new Promise((res2) => setTimeout(res2, 300));
    assert.equal(liveTargets([-p.pid], psList()).length, 0);
  } finally { try { process.kill(-p.pid, 'SIGKILL'); } catch {} }
});

test('AC-EZD-2058-1: after a crash, recovery stops only the claude groups of this boot', () => {
  const procs = [
    { pid: 500, pgid: 500, stat: 'S', command: 'claude -p --output-format json' },
    { pid: 600, pgid: 600, stat: 'S', command: '/usr/bin/some-other-thing' },
  ];
  const run = { groups: [{ pgid: 500, boot: 7 }, { pgid: 600, boot: 7 }, { pgid: 700, boot: 7 }, { pgid: 500, boot: 6 }] };
  assert.deepEqual(leftoverGroups(run, 7, procs), [-500]);
  assert.deepEqual(leftoverGroups(run, 8, procs), []);
  assert.deepEqual(leftoverGroups({}, 7, procs), []);
});

// ---------- AC-3: footprint retry and the alone note ----------
test('AC-EZD-2058-3, AC-EZD-2058-4: a failed footprint is tried once more with a longer limit before the ticket builds alone', async () => {
  const t = { id: 'EZD-910' };
  const calls = [];
  const logs = [];
  const okSecond = await predictWithRetry(t, async (_, m) => { calls.push(m); return calls.length === 1 ? { error: 'no footprint: timed out' } : { fp: { files: ['a'] } }; }, { timeoutMin: 15, retryMin: 30, log: (l) => logs.push(l) });
  assert.deepEqual(calls, [15, 30]);
  assert.deepEqual(okSecond, { fp: { files: ['a'] } });
  assert.match(logs[0], /FOOTPRINT EZD-910 failed \(no footprint: timed out\); trying once more with 30 min/);
  calls.length = 0;
  const alone = await predictWithRetry(t, async (_, m) => { calls.push(m); return { error: `bad ${m}` }; }, { timeoutMin: 15 });
  assert.deepEqual(calls, [15, 30]);
  assert.deepEqual(alone, { alone: true, error: 'bad 30' });
  calls.length = 0;
  const limited = await predictWithRetry(t, async (_, m) => { calls.push(m); return calls.length === 1 ? { error: 'x' } : { limited: true }; }, { timeoutMin: 15 });
  assert.deepEqual(limited, { limited: true });
  calls.length = 0;
  const first = await predictWithRetry(t, async (_, m) => { calls.push(m); return { fp: { files: [] } }; }, { timeoutMin: 15 });
  assert.deepEqual(calls, [15]);
  assert.ok(first.fp);
});

test('AC-EZD-2058-3: an alone ticket that keeps lanes idle is logged once an hour', () => {
  const logs = [];
  const note = createAloneNote({ log: (m) => logs.push(m) });
  const h = 3600000;
  assert.equal(note(['EZD-911'], 2, 0), true);
  assert.equal(note(['EZD-911'], 2, 60000), false);
  assert.equal(note(['EZD-911'], 2, h - 1), false);
  assert.equal(note(['EZD-911'], 2, h), true);
  assert.equal(note(['EZD-911'], 0, h + 1), false); // no idle lane, no line
  assert.equal(note([], 3, h + 2), false);
  assert.equal(note(['EZD-912'], 1, h + 3), true); // a new stretch logs at once
  assert.equal(logs.length, 3);
  assert.match(logs[0], /^ALONE EZD-911: .*builds alone; 2 lane\(s\) idle/);
});

test('AC-EZD-2058-1, AC-EZD-2058-2, AC-EZD-2058-3: scripts/loop.mjs wires recovery, the restart stop, the footprint retry and the alone note', () => {
  const src = readFileSync(path.join(ROOT, 'scripts/loop.mjs'), 'utf8');
  assert.doesNotMatch(src, /starting it fresh'\); cleanupWorktree\(id\)/);
  assert.match(src, /recoverAll\(\{ s, root: ROOT, git, log, known:/);
  assert.match(src, /stop: \(\) => stopForRestart\(loadState\(\)\)/);
  assert.match(src, /SELF\.tryRestart\(active\.size, \{ waitForRunning: stopFile \}\)/);
  assert.match(src, /spawnFn: groupSpawn\(ticket\)/);
  assert.match(src, /onSpawn: \(p\) => track\(p, path\.basename\(cwd\), false\)/);
  assert.match(src, /predictWithRetry\(t, predictFootprint,/);
  assert.match(src, /aloneNote\(alone, free\.length\)/);
  assert.match(src, /interruptedFirst\(eligible\(s\), s\.interrupted\)/);
  assert.match(src, /beginRun\(s, t, lane, resumeFiles\(fps\[t\.id\]\.files, s\.interrupted\?\.\[t\.id\]\)\)/);
  assert.match(src, /resumeWorktree\(\{ root: ROOT, id: t\.id, git \}\)/);
  // The STOP file, claims, the drift wait and the recheck stay.
  assert.match(src, /existsSync\(P\.stop\) \|\| SELF\.draining\(\)/);
  assert.match(src, /while \(d\.clashes\.length\)/);
  assert.match(src, /check red after merging newer develop/);
  assert.doesNotMatch(src, /process\.exit\(0\)/);
});

test('AC-EZD-2058-5: the changed loop modules load and the dry run the restart needs passes, so the gate can run them', () => {
  for (const f of ['scripts/loop.mjs', 'scripts/loop/recovery.mjs', 'scripts/loop/self-restart.mjs', 'scripts/loop/check-run.mjs']) {
    const r = spawnSync(process.execPath, ['--check', path.join(ROOT, f)], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${f}: ${r.stderr}`);
  }
  const dry = spawnSync(process.execPath, ['scripts/loop.mjs', '--plan', '1'], { cwd: ROOT, encoding: 'utf8', timeout: 120000 });
  assert.equal(dry.status, 0, dry.stderr);
});
