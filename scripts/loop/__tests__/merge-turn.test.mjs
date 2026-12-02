// EZD-2060: a ticket that passed check and review gets a merge turn instead of losing every merge round to other lanes.
// AC-EZD-2060-1 merge turn, waiting tickets, end of the turn; AC-EZD-2060-2 held loop vault commits;
// AC-EZD-2060-3 claims, drift wait, recheck, merge_rounds and STOP drain unchanged, stubbed-check scenarios.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { setImmediate } from 'node:timers';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { DEFAULT_TURN_MAX_MIN, advisoryWaits, awaitTurn, commitParts, endTurn, flushHeld, holdCommit, holding, planHeldFor, takeTurn, turnEnd, turnOf, vaultGit, waitsFor } from '../merge-turn.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const LOOP = readFileSync(path.join(REPO, 'scripts/loop.mjs'), 'utf8');
const MIN = 60000;
const T0 = Date.parse('2026-12-02T10:00:00Z');

// Virtual time: sleep(ms) parks until the driver advances the clock to its wake time.
function clock(start = T0) {
  let t = start;
  const timers = [];
  return {
    now: () => t,
    sleep: (ms) => new Promise((r) => timers.push({ at: t + ms, r })),
    // Runs every task to completion, advancing virtual time to the next timer whenever all are parked.
    async run(tasks) {
      let done = false;
      const all = Promise.all(tasks).then((v) => { done = true; return v; });
      for (let guard = 0; !done && guard < 100000; guard++) {
        for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
        if (done) break;
        if (!timers.length) throw new Error('deadlock: every task waits and no timer is set');
        timers.sort((a, b) => a.at - b.at);
        const next = timers.shift();
        t = next.at;
        next.r();
      }
      return all;
    },
  };
}

// A small stand-in for the merge step of scripts/loop.mjs doTicket, using the real merge-turn functions at the same
// places: awaitTurn at the top of every round (before the ancestor test), the merge_rounds limit, takeTurn on a lost
// round, take in develop and the full stubbed re-check every round, squash and endRun on merge or set-aside.
function world({ mergeRounds = 3, maxMin = DEFAULT_TURN_MAX_MIN } = {}) {
  const c = clock();
  const s = { running: {}, done: [], set_aside: {} };
  const dev = { v: 1, log: [] };
  const lines = [];
  const log = (m) => lines.push(m);
  const finish = (why) => { const e = endTurn(s); if (e) log(`MERGE TURN of ${e.ticket} ended (${why})`); };
  const endRun = (id) => {
    delete s.running[id];
    if (turnOf(s)?.ticket === id) finish(s.done.includes(id) ? 'merged' : s.set_aside[id] ? 'set aside' : 'requeued or stopped');
  };
  async function mergeStep(t) {
    s.running[t.id] ||= { lane: t.lane };
    const r = { rounds: 0, checks: 0, result: '' };
    for (let round = 0; ; round++) {
      r.rounds = round;
      await awaitTurn(s, t.id, { now: c.now, maxMin, sleep: c.sleep, log, finish });
      if (t.base === dev.v) {
        dev.v++; dev.log.push(`${t.id}@${Math.round((c.now() - T0) / MIN)}`);
        s.done.push(t.id); endRun(t.id); r.result = 'merged'; return r;
      }
      if (round >= mergeRounds) { s.set_aside[t.id] = { reason: `develop kept moving: ${mergeRounds} merge rounds` }; endRun(t.id); r.result = 'aside'; return r; }
      if (takeTurn(s, t.id, round, { now: c.now })) log(`MERGE TURN ${t.id}: lost merge round ${round}`);
      t.base = dev.v;
      r.checks++;
      await c.sleep(t.checkMin * MIN);
      if (t.failCheck) { s.set_aside[t.id] = { reason: 'check red after merging newer develop' }; endRun(t.id); r.result = 'aside'; return r; }
    }
  }
  const later = (min, fn) => c.sleep(min * MIN).then(fn);
  return { c, s, dev, lines, mergeStep, later, endRun, finish };
}

test('AC-EZD-2060-1: a ticket that lost one merge round takes the turn; round 0 (the first take-in) is not a lost round', () => {
  const s = { running: { 'EZD-1': {}, 'EZD-2': {} } };
  assert.equal(takeTurn(s, 'EZD-1', 0, { now: T0 }), false);
  assert.equal(turnOf(s), null);
  assert.equal(takeTurn(s, 'EZD-1', 1, { now: T0 }), true);
  assert.equal(turnOf(s).ticket, 'EZD-1');
  assert.equal(turnOf(s).since, '2026-12-02T10:00:00Z');
  // one at a time
  assert.equal(takeTurn(s, 'EZD-2', 1, { now: T0 }), false);
  assert.equal(turnOf(s).ticket, 'EZD-1');
  assert.equal(waitsFor(s, 'EZD-2', { now: T0 }), 'EZD-1');
  assert.equal(waitsFor(s, 'EZD-1', { now: T0 }), null, 'the holder never waits for itself');
});

test('AC-EZD-2060-1/3: a slow ticket that lost a round lands while another lane waits; the wait spends no round', async () => {
  const w = world();
  // A: re-check 30 min. develop has moved since A was cut (base 0, develop 1).
  const A = { id: 'EZD-A', lane: 1, base: 0, checkMin: 30 };
  // B1 is up to date and merges at 10 min (A loses round 0). B2 reaches the merge step up to date at 40 min.
  const B1 = { id: 'EZD-B1', lane: 2, base: 1, checkMin: 10 };
  const B2 = { id: 'EZD-B2', lane: 2, checkMin: 10 };
  const [ra, rb1, rb2] = await w.c.run([
    w.mergeStep(A),
    w.later(10, () => w.mergeStep(B1)),
    w.later(40, () => { B2.base = w.dev.v; return w.mergeStep(B2); }),
  ]);
  assert.equal(rb1.result, 'merged');
  assert.equal(ra.result, 'merged');
  assert.equal(rb2.result, 'merged');
  // A lost round 0 to B1, took the turn on round 1, re-checked in full every round (2 checks) and merged at 60 min.
  assert.equal(ra.rounds, 2);
  assert.equal(ra.checks, 2);
  assert.deepEqual(w.dev.log, ['EZD-B1@10', 'EZD-A@60', 'EZD-B2@70']);
  assert.ok(w.lines.includes('MERGE TURN EZD-A: lost merge round 1'));
  // B2 waited from 40 to 60 min without merging and without spending a round: logged once, then one take-in of
  // develop (round 0) and the merge on round 1.
  assert.deepEqual(w.lines.filter((l) => l.includes('waits for')), ["EZD-B2 waits for EZD-A's merge turn"]);
  assert.equal(rb2.rounds, 1);
  assert.equal(rb2.checks, 1);
  assert.ok(w.lines.includes('MERGE TURN of EZD-A ended (merged)'));
  assert.equal(turnOf(w.s), null);
});

test('AC-EZD-2060-3: without a holder, tickets merge as today (no waits, no turn)', async () => {
  const w = world();
  const B1 = { id: 'EZD-B1', lane: 1, base: 1, checkMin: 10 };
  const B2 = { id: 'EZD-B2', lane: 2, base: 0, checkMin: 10 };
  const [r1, r2] = await w.c.run([w.mergeStep(B1), w.mergeStep(B2)]);
  assert.equal(r1.result, 'merged');
  assert.equal(r2.result, 'merged');
  assert.equal(r2.rounds, 1);
  assert.equal(w.lines.filter((l) => l.includes('waits for')).length, 0);
  assert.equal(w.lines.filter((l) => l.startsWith('MERGE TURN')).length, 0);
});

test('AC-EZD-2060-1/3: the turn ends when the holder is set aside; the waiting ticket continues as today', async () => {
  const w = world();
  const A = { id: 'EZD-A', lane: 1, base: 0, checkMin: 30 };
  const B1 = { id: 'EZD-B1', lane: 2, base: 1, checkMin: 10 };
  const B2 = { id: 'EZD-B2', lane: 3, checkMin: 10 };
  const [ra, , , rb2] = await w.c.run([
    w.mergeStep(A),
    w.later(10, () => w.mergeStep(B1)),
    // A took the turn at 30 min; its second re-check goes red at 60 min: set aside. B2 waits from 40 min.
    w.later(45, () => { A.failCheck = true; }),
    w.later(40, () => { B2.base = w.dev.v; return w.mergeStep(B2); }),
  ]);
  assert.equal(ra.result, 'aside');
  assert.ok(w.lines.includes('MERGE TURN of EZD-A ended (set aside)'));
  assert.deepEqual(w.lines.filter((l) => l.includes('waits for')), ["EZD-B2 waits for EZD-A's merge turn"]);
  assert.ok(w.dev.log.includes('EZD-B2@60'), w.dev.log.join(' '));
  assert.equal(rb2.result, 'merged');
  assert.equal(rb2.rounds, 0, 'B2 merges at once once the turn is over; its round count never moved');
  assert.equal(turnOf(w.s), null);
});

test('AC-EZD-2060-1/3: the turn ends after merge_turn_max_min; a waiting ticket then continues as today', async () => {
  const w = world({ maxMin: 60 });
  // A's re-check takes 90 min: longer than the turn may be held.
  const A = { id: 'EZD-A', lane: 1, base: 0, checkMin: 90 };
  const B1 = { id: 'EZD-B1', lane: 2, base: 1, checkMin: 10 };
  const B2 = { id: 'EZD-B2', lane: 3, checkMin: 10 };
  const [, , rb2] = await w.c.run([
    w.mergeStep(A),
    w.later(10, () => w.mergeStep(B1)),
    w.later(100, () => { B2.base = w.dev.v; return w.mergeStep(B2); }),
  ]);
  // A took the turn at 90 min; B2 waited from 100 min until the turn was 60 min old (150 min) and then merged.
  assert.ok(w.lines.includes('MERGE TURN of EZD-A ended (timed out after 60 min)'));
  assert.ok(w.dev.log.includes('EZD-B2@150'), w.dev.log.join(' '));
  assert.equal(rb2.result, 'merged');
  assert.equal(rb2.rounds, 0);
});

test('AC-EZD-2060-1: turnEnd reports timeout and a holder that left running; the default is 60 min', () => {
  assert.equal(DEFAULT_TURN_MAX_MIN, 60);
  const s = { running: { 'EZD-1': {} } };
  takeTurn(s, 'EZD-1', 1, { now: T0 });
  assert.equal(turnEnd(s, { now: T0 + 59 * MIN }), '');
  assert.equal(turnEnd(s, { now: T0 + 60 * MIN }), 'timed out after 60 min');
  assert.equal(turnEnd(s, { now: T0 + 30 * MIN, maxMin: 30 }), 'timed out after 30 min');
  assert.equal(waitsFor(s, 'EZD-2', { now: T0 + 60 * MIN }), null);
  delete s.running['EZD-1'];
  assert.equal(turnEnd(s, { now: T0 }), 'no longer running');
  // A holder whose turn timed out does not take it again in the same try.
  const s2 = { running: { 'EZD-1': {} } };
  takeTurn(s2, 'EZD-1', 1, { now: T0 });
  endTurn(s2);
  assert.equal(takeTurn(s2, 'EZD-1', 2, { now: T0 + 61 * MIN }), false);
});

test('AC-EZD-2060-1: a waiting ticket logs once per holder and a finished turn is ended through finish', async () => {
  const c = clock();
  const s = { running: { 'EZD-1': {}, 'EZD-2': {} } };
  takeTurn(s, 'EZD-1', 1, { now: c.now });
  const lines = [];
  const ended = [];
  const [waited] = await c.run([
    awaitTurn(s, 'EZD-2', { now: c.now, maxMin: 60, sleep: c.sleep, log: (m) => lines.push(m), finish: (why) => { ended.push(why); endTurn(s); } }),
    c.sleep(20 * MIN).then(() => { delete s.running['EZD-1']; }),
  ]);
  assert.equal(waited, 'EZD-1');
  assert.deepEqual(lines, ["EZD-2 waits for EZD-1's merge turn"]);
  assert.deepEqual(ended, ['no longer running']);
});

// ---------- held loop vault commits (AC-EZD-2060-2), on a real git repository ----------
const git = (args, cwd) => {
  const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', ...args], { cwd, encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
};
const write = (root, f, text) => { mkdirSync(path.dirname(path.join(root, f)), { recursive: true }); writeFileSync(path.join(root, f), text); };
function tempRepo() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'merge-turn-'));
  git(['init', '-q', '-b', 'develop'], root);
  write(root, 'vault/build/state.json', '{}\n');
  write(root, 'vault/plans/EZD-2.md', '# EZD-2\n');
  git(['add', '-A'], root); git(['commit', '-q', '-m', 'base'], root);
  return root;
}

test('AC-EZD-2060-2: loop vault commits for other tickets wait for the turn, unstaged, and are committed when it ends', () => {
  const root = tempRepo();
  try {
    const s = { running: { 'EZD-1': {}, 'EZD-2': {} } };
    takeTurn(s, 'EZD-1', 1, { now: T0 });
    const head0 = git(['rev-parse', 'HEAD'], root).out;
    const heldLog = [];
    // EZD-2's Attempt note (scripts/loop/attempts.mjs recordAttempt: add, then commit by pathspec).
    const g2 = vaultGit(s, (a) => git(a, root), 'EZD-2', { onHold: (h, holder) => heldLog.push(`${holder}: ${h.msg}`) });
    write(root, 'vault/plans/EZD-2.md', '# EZD-2\n\n## Attempt 1\n');
    assert.equal(g2(['rev-parse', '--abbrev-ref', 'HEAD']).out, 'develop', 'other git calls pass through');
    assert.equal(g2(['add', '--', 'vault/plans/EZD-2.md']).ok, true);
    const cm = g2(['commit', '-q', '-m', 'docs(plans): EZD-2 attempt 1 note (build loop assessment)', '--', 'vault/plans/EZD-2.md']);
    assert.equal(cm.ok, true);
    assert.equal(cm.held, true);
    // EZD-2's aside record (commitBuildFiles holds without staging).
    write(root, 'vault/build/state.json', '{"set_aside":{"EZD-2":{}}}\n');
    assert.equal(holding(s, 'EZD-2'), true);
    holdCommit(s, 'EZD-2', 'docs(build): EZD-2 aside', ['vault/build/state.json']);
    // A second build-files commit with nothing new by the time of the flush is skipped.
    holdCommit(s, 'EZD-2', 'docs(build): EZD-3 aside', ['vault/build/state.json']);
    // develop did not move and nothing is staged for the holder's squash.
    assert.equal(git(['rev-parse', 'HEAD'], root).out, head0);
    assert.equal(git(['diff', '--cached', '--name-only'], root).out, '');
    assert.equal(turnOf(s).held.length, 3);
    assert.deepEqual(heldLog, ['EZD-1: docs(plans): EZD-2 attempt 1 note (build loop assessment)']);
    // The holder's own commits run at once (its squash never uses this git at all).
    assert.equal(holding(s, 'EZD-1'), false);
    write(root, 'own.txt', 'x\n');
    const g1 = vaultGit(s, (a) => git(a, root), 'EZD-1');
    g1(['add', '--', 'own.txt']);
    assert.equal(g1(['commit', '-q', '-m', 'holder', '--', 'own.txt']).ok, true);
    assert.equal(git(['log', '-1', '--format=%s'], root).out, 'holder');
    // The turn ends (merge): the held commits are committed in order with their own messages.
    const e = endTurn(s);
    assert.equal(e.ticket, 'EZD-1');
    const f = flushHeld(e.held, { git: (a, cwd) => git(a, cwd), root });
    assert.deepEqual(f, { committed: 2, skipped: 1, failed: [] });
    assert.deepEqual(git(['log', '-3', '--format=%s'], root).out.split('\n'), ['docs(build): EZD-2 aside', 'docs(plans): EZD-2 attempt 1 note (build loop assessment)', 'holder']);
    assert.equal(git(['status', '--porcelain'], root).out, '');
    // No turn: vault commits run at once again.
    assert.equal(holding(s, 'EZD-2'), false);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('AC-EZD-2060-2: commitParts reads the message and the pathspec', () => {
  assert.deepEqual(commitParts(['commit', '-q', '-m', 'msg', '--', 'a', 'b']), { msg: 'msg', files: ['a', 'b'] });
});

// ---------- wiring in scripts/loop.mjs ----------
test('AC-EZD-2060-1: the loop waits for the turn at the top of every merge round, before the ancestor test', () => {
  const loopStart = LOOP.indexOf('for (let round = 0; ; round++)');
  const wait = LOOP.indexOf('await awaitTurn(s, t.id', loopStart);
  const ancestor = LOOP.indexOf("git(['merge-base', '--is-ancestor', 'develop', 'HEAD'], wt)", loopStart);
  const limit = LOOP.indexOf('if (round >= c.merge_rounds)', loopStart);
  const take = LOOP.indexOf('takeTurn(s, t.id, round)', loopStart);
  const takeIn = LOOP.indexOf("git(['merge', '-q', '--no-edit', 'develop'], wt)", loopStart);
  assert.ok(loopStart > 0 && wait > loopStart && wait < ancestor, 'awaitTurn sits before the ancestor test');
  assert.ok(ancestor < limit && limit < take && take < takeIn, 'the turn is taken after the merge_rounds limit, before taking in develop');
  // No other await between the ancestor test and the squash (EZD-1941) beyond the types check's own continue.
  assert.match(LOOP, /merge_turn_max_min: 60/);
  // The turn ends with the run (merge, requeue, set-aside) and each main-loop pass ends an expired one.
  assert.match(LOOP, /function endRun\(s, id\) \{[\s\S]*?if \(turnOf\(s\)\?\.ticket === id\) finishTurn/);
  assert.match(LOOP, /adoptHandEdits\(s\);\n\s*tickTurn\(s\);/);
});

test('AC-EZD-2060-2: the loop routes its vault commits through the turn', () => {
  assert.match(LOOP, /const git = vaultGit\(s, rootGit, t\.id, [^\n]*\n\s*a = await assessFailure\(\{[^\n]*line, git, log,/, 'Attempt notes');
  assert.match(LOOP, /commitBuildFiles\(`\$\{t\.id\} \$\{res\}`, t\.id\)/, 'aside and merged records');
  assert.match(LOOP, /function commitBuildFiles\(msg, owner = ''\) \{[\s\S]*?if \(holding\(st, owner\)\)/);
  assert.match(LOOP, /const g = loopGit\(loadState\(\), id\);\n\s*g\(\['add'/, 'assumptions index');
  assert.match(LOOP, /loopGit\(loadState\(\), id\)\(\['commit', '-q', '-m', `chore\(tickets\): \$\{id\} depends on/, 'depends_on additions');
});

test('AC-EZD-2060-3: claims, the drift wait, the recheck, merge_rounds and the STOP drain are unchanged', () => {
  assert.match(LOOP, /merge_rounds: 3,/);
  assert.match(LOOP, /if \(round >= c\.merge_rounds\) \{ await setAside\(s, t, `develop kept moving: \$\{c\.merge_rounds\} merge rounds`/);
  assert.match(LOOP, /while \(d\.clashes\.length\) \{/);
  assert.match(LOOP, /ck = await check\(wt, lane\);\n\s*if \(!ck\.pass\) \{ await setAside\(s, t, 'check red after merging newer develop'/);
  assert.match(LOOP, /if \(existsSync\(P\.stop\) \|\| SELF\.draining\(\)\) \{/);
});

test('AC-EZD-2060-4: the changed loop modules load and the dry run the restart needs passes, so the gate can run them', () => {
  for (const f of ['scripts/loop.mjs', 'scripts/loop/merge-turn.mjs']) {
    const r = spawnSync(process.execPath, ['--check', path.join(REPO, f)], { encoding: 'utf8' });
    assert.equal(r.status, 0, `${f}: ${r.stderr}`);
  }
  const dry = spawnSync(process.execPath, ['scripts/loop.mjs', '--plan', '1'], { cwd: REPO, encoding: 'utf8', timeout: 120000 });
  assert.equal(dry.status, 0, dry.stderr);
});

test('AC-EZD-2060-2: a ticket requeued during another ticket\'s turn starts again only once its Attempt note is on develop', async () => {
  const { recordAttempt } = await import('../attempts.mjs');
  const root = tempRepo();
  try {
    const s = { running: { 'EZD-1': {}, 'EZD-2': {} } };
    takeTurn(s, 'EZD-1', 1, { now: T0 });
    let heldBy = '';
    const g2 = vaultGit(s, (a) => git(a, root), 'EZD-2', { onHold: (h, holder) => { heldBy = holder; } });
    // EZD-2 fails while EZD-1 holds the turn: its note is written in the main checkout and its commit held.
    const r = recordAttempt({ root, t: { id: 'EZD-2', title: 'two' }, section: '## Attempt 1 (2026-12-02, m)\n- What failed: x\n', git: g2 });
    assert.equal(heldBy, 'EZD-1', 'the loop sees the note as held, not committed');
    assert.equal(r.file, 'vault/plans/EZD-2.md');
    delete s.running['EZD-2'];
    assert.doesNotMatch(git(['show', 'develop:vault/plans/EZD-2.md'], root).out, /## Attempt 1/);
    // So EZD-2 is not started (a worktree cut from develop would lack the note); other tickets are.
    assert.equal(planHeldFor(s, 'EZD-2'), true);
    assert.equal(planHeldFor(s, 'EZD-3'), false);
    // The turn ends: the note is committed on develop and EZD-2 may start, its worktree carrying the note.
    const e = endTurn(s);
    assert.equal(flushHeld(e.held, { git: (a, cwd) => git(a, cwd), root }).committed, 1);
    assert.equal(planHeldFor(s, 'EZD-2'), false);
    assert.match(git(['show', 'develop:vault/plans/EZD-2.md'], root).out, /## Attempt 1 \(2026-12-02, m\)/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('AC-EZD-2060-2: the loop holds a requeued ticket back while its note is held and logs a held note as held', () => {
  assert.match(LOOP, /interruptedFirst\(eligible\(s\), s\.interrupted\)\.filter\(\(t\) => !planHeldFor\(s, t\.id\)\)/);
  assert.match(LOOP, /if \(a\.committed && heldBy\) log\(`\$\{t\.id\} Attempt \$\{a\.n\} note held until/);
  assert.match(LOOP, /else if \(a\.committed\) \{ s\.push_pending = true;/);
});

test('AC-EZD-2060-2: the advisory check waits for the turn, so a fix ticket never starts without its record on develop', () => {
  const s = { running: { 'EZD-1': { lane: 1 } } };
  assert.equal(advisoryWaits(s), false, 'no turn: the check runs as today');
  assert.equal(takeTurn(s, 'EZD-1', 1, { now: T0 }), true);
  assert.equal(advisoryWaits(s), true, 'a ticket holds the turn: the check waits');
  endTurn(s);
  assert.equal(advisoryWaits(s), false, 'the turn ended: the check runs on the next pass');
  // In the loop: the wait returns before advisories_checked_at is set (so the check is not pushed back 6 h), and the
  // fix-ticket commit is never held.
  const fn = LOOP.slice(LOOP.indexOf('function checkAdvisories(s, c) {'));
  const body = fn.slice(0, fn.indexOf('\n}\n'));
  const wait = body.indexOf('if (advisoryWaits(s)) return;');
  assert.ok(wait > 0, 'checkAdvisories waits for the turn');
  assert.ok(wait < body.indexOf('s.advisories_checked_at = now()'), 'before the check time is recorded');
  assert.ok(wait < body.indexOf('recordFixTicket('), 'before the fix ticket is written');
  assert.doesNotMatch(body, /loopGit\(/, 'the fix-ticket commit is not routed through the turn');
});
