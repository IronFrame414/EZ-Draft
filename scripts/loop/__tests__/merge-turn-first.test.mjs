// EZD-2209: the first reviewed ticket at the merge step takes the merge turn at its first take-in of develop, so
// tickets reviewed close together wait for it and merge as one group instead of re-checking side by side.
// AC-EZD-2209-1 first take-in takes the turn; AC-EZD-2209-2 late arrivals before the check join the group;
// AC-EZD-2209-3 arrivals during the check wait and form the next group; AC-EZD-2209-4 grouping off and the caps;
// AC-EZD-2209-5 a lone ticket; AC-EZD-2209-6 scenarios (a)-(e). Node built-ins only, virtual time, stubbed checks.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { setImmediate } from 'node:timers';
import { fileURLToPath } from 'node:url';
import { awaitTurn, endTurn, takeFirstTurn, takeTurn, turnOf } from '../merge-turn.mjs';
import { createBoard, formGroup, passTurn } from '../merge-group.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const LOOP = readFileSync(path.join(REPO, 'scripts/loop.mjs'), 'utf8');
const GROUP_SRC = readFileSync(path.join(REPO, 'scripts/loop/merge-group.mjs'), 'utf8');
const MIN = 60000;
const T0 = Date.parse('2026-12-21T16:00:00Z');

function clock(start = T0) {
  let t = start;
  const timers = [];
  return {
    now: () => t,
    sleep: (ms) => new Promise((r) => timers.push({ at: t + ms, r })),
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

// A stand-in for the merge rounds of scripts/loop.mjs doTicket with the real turn and group functions at the same
// places (the wiring test below pins them in loop.mjs): awaitTurn at the top of each round (a waiter goes on the
// board), the ancestor test, takeTurn on a lost round, takeFirstTurn on round 0, formGroup at the take-in, the take-in
// (t.preMin of conflict fix or types regeneration), formGroup again right before the check, the full check, and
// finishTurn's passTurn whenever a turn ends. A group runs one combined check and lands each member in order.
function world({ cfg = {}, mergeRounds = 3, maxMin = 60 } = {}) {
  const c = clock();
  const s = { running: {}, done: [], set_aside: {} };
  const board = createBoard();
  const dev = { v: 1, log: [] };
  const lines = [];
  const checks = { n: 0, active: 0, max: 0, by: [] };
  const log = (m) => lines.push(m);
  const at = () => Math.round((c.now() - T0) / MIN);
  const finish = (why) => {
    const e = endTurn(s);
    if (!e) return;
    log(`MERGE TURN of ${e.ticket} ended (${why})`);
    const { next, waiters } = passTurn(s, cfg, board, e.ticket, { now: c.now() });
    if (next) log(`MERGE TURN ${next}: handed on by ${e.ticket} (${waiters.length} waiting)`);
  };
  const endRun = (id) => {
    delete s.running[id];
    if (turnOf(s)?.ticket === id) finish(s.done.includes(id) ? 'merged' : s.set_aside[id] ? 'set aside' : 'requeued or stopped');
  };
  const land = (id, tail = '') => { dev.v++; dev.log.push(`${id}@${at()}`); s.done.push(id); log(`MERGED ${id}${tail}`); endRun(id); };
  async function runCheck(t, label) {
    checks.n++; checks.by.push(label); checks.active++; checks.max = Math.max(checks.max, checks.active);
    await c.sleep(t.checkMin * MIN);
    checks.active--;
  }
  async function group(t, ids, tickets) {
    log(`MERGE GROUP of ${t.id}: ${ids.join(', ')} (holder first, then in the order they began waiting)`);
    const entries = ids.slice(1).map((id) => board.get(id));
    for (const e of entries) e.busy = true;
    const base = dev.v;
    await runCheck(t, `group ${ids.join('+')}`);
    log(`MERGE GROUP of ${t.id}: combined check pass in ${t.checkMin * 60}s (${ids.join(', ')})`);
    if (dev.v !== base) { for (const e of entries) e.busy = false; return 'moved'; }
    for (const e of entries) e.merged = { sha: 'x' };
    ids.forEach((id, i) => land(id, ` (merge group of ${t.id}, ${i + 1} of ${ids.length})`));
    for (const e of entries) e.busy = false;
    return 'merged';
  }
  async function mergeStep(t, tickets) {
    s.running[t.id] ||= {};
    const r = { rounds: 0, checks: 0, result: '', bases: [] };
    for (let round = 0; ; round++) {
      r.rounds = round;
      await awaitTurn(s, t.id, { now: c.now, maxMin, sleep: c.sleep, log, finish,
        onWait: (h) => { board.wait(t.id, h, { branch: `t/${t.id}` }); r.bases.push(t.base); },
        hold: () => board.busy(t.id), done: () => board.merged(t.id) });
      if (board.leave(t.id)?.merged) { r.result = 'merged'; return r; }
      if (t.base === dev.v) { land(t.id); r.result = 'merged'; return r; }
      if (round >= mergeRounds) { s.set_aside[t.id] = {}; endRun(t.id); r.result = 'aside'; return r; }
      if (takeTurn(s, t.id, round, { now: c.now })) log(`MERGE TURN ${t.id}: lost merge round ${round}`);
      if (round === 0 && takeFirstTurn(s, t.id, { now: c.now })) log(`MERGE TURN ${t.id}: first take-in of develop (no ticket held the turn)`);
      const g = turnOf(s)?.ticket === t.id ? formGroup(cfg, t.id, board.waitersFor(t.id)) : null;
      if (g) {
        const res = await group(t, g, tickets);
        if (res === 'merged') { r.result = 'merged'; return r; }
        continue;
      }
      t.base = dev.v;
      log(`${t.id} takes in develop at ${at()}`);
      if (t.preMin) await c.sleep(t.preMin * MIN);
      const late = turnOf(s)?.ticket === t.id ? formGroup(cfg, t.id, board.waitersFor(t.id)) : null;
      if (late) {
        const res = await group(t, late, tickets);
        if (res === 'merged') { r.result = 'merged'; return r; }
        continue;
      }
      r.checks++;
      await runCheck(t, t.id);
      if (t.failCheck) { s.set_aside[t.id] = {}; endRun(t.id); r.result = 'aside'; return r; }
    }
  }
  const later = (min, fn) => c.sleep(min * MIN).then(fn);
  return { c, s, dev, lines, checks, board, mergeStep, later };
}

// ---------- unit: takeFirstTurn and passTurn ----------
test('AC-EZD-2209-1: the first take-in (round 0) takes the turn when no ticket holds it, once per try', () => {
  const s = { running: { 'EZD-1': {}, 'EZD-2': {} } };
  assert.equal(takeFirstTurn(s, 'EZD-1', { now: T0 }), true);
  assert.deepEqual(s.merge_turn, { ticket: 'EZD-1', since: '2026-12-21T16:00:00Z', round: 0, held: [], first: true });
  assert.equal(takeFirstTurn(s, 'EZD-2', { now: T0 }), false, 'one holder at a time');
  assert.equal(turnOf(s).ticket, 'EZD-1');
  endTurn(s);
  assert.equal(takeFirstTurn(s, 'EZD-1', { now: T0 }), false, 'once per try');
  assert.equal(takeFirstTurn({ running: {} }, 'EZD-9', { now: T0 }), false, 'only a running ticket');
});

test('AC-EZD-2209-3: when a turn ends the waiting tickets form the next group, also with one waiting', () => {
  for (const n of [1, 2]) {
    const s = { running: { 'EZD-H': {}, 'EZD-B': {}, 'EZD-C': {} } };
    const b = createBoard();
    b.wait('EZD-B', 'EZD-H');
    if (n === 2) b.wait('EZD-C', 'EZD-H');
    takeFirstTurn(s, 'EZD-H', { now: T0 });
    endTurn(s);
    const { next, waiters } = passTurn(s, {}, b, 'EZD-H', { now: T0 + 40 * MIN });
    assert.equal(next, 'EZD-B', 'the oldest takes the turn');
    assert.equal(waiters.length, n);
    assert.equal(turnOf(s).ticket, 'EZD-B');
    assert.equal(s.running['EZD-B'].merge_turn_taken, true);
    assert.deepEqual(b.waitersFor('EZD-B').map((e) => e.id), n === 2 ? ['EZD-C'] : [], 'the others now wait for the new holder');
  }
  // Grouping off or a cap of one: the turn just ends (the next take-in takes it).
  for (const c of [{ merge_group: false }, { merge_group_max: 1 }]) {
    const s = { running: { 'EZD-B': {} } };
    const b = createBoard();
    b.wait('EZD-B', 'EZD-H');
    assert.equal(passTurn(s, c, b, 'EZD-H').next, '');
    assert.equal(turnOf(s), null);
  }
});

// ---------- scenarios (AC-EZD-2209-6) ----------
test('AC-EZD-2209-6a/2: two tickets reviewed minutes apart, with no lost round, merge as one group after one check', async () => {
  const w = world();
  // A reaches the merge step at 0 behind develop; its take-in needs 5 min (a conflict fix) before the check starts.
  // B (reviewed 3 min later) reaches the merge step at 3 min, also behind.
  const A = { id: 'EZD-3024', base: 0, preMin: 5, checkMin: 43 };
  const B = { id: 'EZD-2208', base: 0, checkMin: 50 };
  const [ra, rb] = await w.c.run([w.mergeStep(A), w.later(3, () => w.mergeStep(B))]);
  assert.equal(ra.result, 'merged');
  assert.equal(rb.result, 'merged');
  assert.equal(w.checks.n, 1, 'one check for both');
  assert.deepEqual(w.checks.by, ['group EZD-3024+EZD-2208']);
  assert.equal(rb.checks, 0);
  assert.deepEqual(w.dev.log, ['EZD-3024@48', 'EZD-2208@48']);
  assert.ok(w.lines.includes('MERGE TURN EZD-3024: first take-in of develop (no ticket held the turn)'));
  assert.deepEqual(w.lines.filter((l) => l.includes('waits for')), ["EZD-2208 waits for EZD-3024's merge turn"]);
  assert.equal(w.lines.filter((l) => l.includes('lost merge round')).length, 0, 'no lost round');
  // (e) the log names the group and its members.
  assert.ok(w.lines.includes('MERGE GROUP of EZD-3024: EZD-3024, EZD-2208 (holder first, then in the order they began waiting)'));
  assert.ok(w.lines.includes('MERGED EZD-3024 (merge group of EZD-3024, 1 of 2)'));
  assert.ok(w.lines.includes('MERGED EZD-2208 (merge group of EZD-3024, 2 of 2)'));
  assert.equal(turnOf(w.s), null);
});

test('AC-EZD-2209-6b/3: tickets arriving during the holder\'s check wait, run no check, take in no develop, and form the next group', async () => {
  const w = world();
  const A = { id: 'EZD-A', base: 0, checkMin: 40 };
  const B = { id: 'EZD-B', base: 0, checkMin: 40 };
  const C = { id: 'EZD-C', base: 0, checkMin: 40 };
  const seen = [];
  const [ra, rb, rc] = await w.c.run([
    w.mergeStep(A),
    w.later(10, () => w.mergeStep(B)),
    w.later(20, () => w.mergeStep(C)),
    // While A's check runs: B and C have taken in nothing and run nothing.
    w.later(39, () => seen.push({ bBase: B.base, cBase: C.base, checks: w.checks.n, holder: turnOf(w.s)?.ticket })),
  ]);
  assert.deepEqual([ra.result, rb.result, rc.result], ['merged', 'merged', 'merged']);
  assert.deepEqual(seen, [{ bBase: 0, cBase: 0, checks: 1, holder: 'EZD-A' }]);
  // A merges at 40; the turn passes to B (the oldest waiter), which takes C in at its take-in: one more check.
  assert.ok(w.lines.includes('MERGE TURN EZD-B: handed on by EZD-A (2 waiting)'));
  assert.ok(w.lines.includes('MERGE GROUP of EZD-B: EZD-B, EZD-C (holder first, then in the order they began waiting)'));
  assert.deepEqual(w.checks.by, ['EZD-A', 'group EZD-B+EZD-C']);
  assert.equal(w.checks.max, 1, 'one merge re-check at a time');
  assert.equal(rb.checks + rc.checks, 0, 'the waiters never ran a check of their own');
  assert.deepEqual(w.dev.log.map((l) => l.split('@')[0]), ['EZD-A', 'EZD-B', 'EZD-C']);
  assert.equal(w.lines.filter((l) => l.includes('lost merge round')).length, 0);
});

test('AC-EZD-2209-3: one waiter takes the turn when the holder is set aside or its turn times out', async () => {
  // Set aside: A's check goes red at 40 min.
  {
    const w = world();
    const A = { id: 'EZD-A', base: 0, checkMin: 40, failCheck: true };
    const B = { id: 'EZD-B', base: 0, checkMin: 30 };
    const [ra, rb] = await w.c.run([w.mergeStep(A), w.later(10, () => w.mergeStep(B))]);
    assert.equal(ra.result, 'aside');
    assert.equal(rb.result, 'merged');
    assert.ok(w.lines.includes('MERGE TURN of EZD-A ended (set aside)'));
    assert.ok(w.lines.includes('MERGE TURN EZD-B: handed on by EZD-A (1 waiting)'));
    assert.equal(w.checks.max, 1);
  }
  // Time limit: A's check runs 50 min, the turn may be held 30.
  {
    const w = world({ maxMin: 30 });
    const A = { id: 'EZD-A', base: 0, checkMin: 50 };
    const B = { id: 'EZD-B', base: 0, checkMin: 30 };
    const [, rb] = await w.c.run([w.mergeStep(A), w.later(10, () => w.mergeStep(B))]);
    assert.equal(rb.result, 'merged');
    assert.ok(w.lines.includes('MERGE TURN of EZD-A ended (timed out after 30 min)'));
    assert.ok(w.lines.includes('MERGE TURN EZD-B: handed on by EZD-A (1 waiting)'));
  }
});

test('AC-EZD-2209-6c/5: a lone ticket holds the turn from its first take-in and merges as before', async () => {
  const w = world();
  const A = { id: 'EZD-A', base: 0, checkMin: 30 };
  const during = [];
  const [ra] = await w.c.run([w.mergeStep(A), w.later(10, () => during.push(turnOf(w.s)?.ticket))]);
  assert.equal(ra.result, 'merged');
  assert.deepEqual(during, ['EZD-A']);
  assert.equal(ra.rounds, 1, 'take in develop on round 0, merge on round 1');
  assert.equal(ra.checks, 1);
  assert.deepEqual(w.dev.log, ['EZD-A@30']);
  assert.deepEqual(w.lines, [
    'MERGE TURN EZD-A: first take-in of develop (no ticket held the turn)',
    'EZD-A takes in develop at 0',
    'MERGED EZD-A',
    'MERGE TURN of EZD-A ended (merged)',
  ]);
  // Up to date already: it merges at once, takes in nothing and takes no turn.
  const w2 = world();
  const [r2] = await w2.c.run([w2.mergeStep({ id: 'EZD-B', base: 1, checkMin: 30 })]);
  assert.equal(r2.result, 'merged');
  assert.deepEqual(w2.lines, ['MERGED EZD-B']);
});

test('AC-EZD-2209-6d/4: with merge_group false two reviewed tickets merge one after the other, one check at a time', async () => {
  const w = world({ cfg: { merge_group: false } });
  const A = { id: 'EZD-A', base: 0, preMin: 5, checkMin: 40 };
  const B = { id: 'EZD-B', base: 0, checkMin: 40 };
  const [ra, rb] = await w.c.run([w.mergeStep(A), w.later(3, () => w.mergeStep(B))]);
  assert.equal(ra.result, 'merged');
  assert.equal(rb.result, 'merged');
  assert.deepEqual(w.checks.by, ['EZD-A', 'EZD-B']);
  assert.equal(w.checks.max, 1);
  assert.equal(w.lines.filter((l) => l.startsWith('MERGE GROUP')).length, 0);
  assert.ok(w.lines.includes('MERGE TURN of EZD-A ended (merged)'));
  // B takes the turn itself at its first take-in after the turn ended (no hand-on with grouping off).
  assert.ok(w.lines.includes('MERGE TURN EZD-B: first take-in of develop (no ticket held the turn)'));
  assert.equal(w.dev.log[0], 'EZD-A@45');
});

test('AC-EZD-2209-4: merge_group_max caps a group, holder included', async () => {
  const w = world({ cfg: { merge_group_max: 2 } });
  const A = { id: 'EZD-A', base: 0, preMin: 5, checkMin: 30 };
  const B = { id: 'EZD-B', base: 0, checkMin: 30 };
  const C = { id: 'EZD-C', base: 0, checkMin: 30 };
  await w.c.run([w.mergeStep(A), w.later(1, () => w.mergeStep(B)), w.later(2, () => w.mergeStep(C))]);
  assert.ok(w.lines.includes('MERGE GROUP of EZD-A: EZD-A, EZD-B (holder first, then in the order they began waiting)'));
  assert.deepEqual(w.checks.by, ['group EZD-A+EZD-B', 'EZD-C']);
  assert.ok(w.lines.includes('MERGE TURN EZD-C: handed on by EZD-A (1 waiting)'));
  assert.equal(w.checks.max, 1);
});

// ---------- wiring in scripts/loop.mjs ----------
test('AC-EZD-2209-1/2/3: the loop takes the turn at the first take-in, gathers right before the check, and passes the turn on every end', () => {
  const rounds = LOOP.indexOf('for (let round = 0; ; round++) {');
  const wait = LOOP.indexOf('await awaitTurn(s, t.id', rounds);
  const lost = LOOP.indexOf('if (takeTurn(s, t.id, round))', rounds);
  const first = LOOP.indexOf('if (round === 0 && takeFirstTurn(s, t.id)) { log(`MERGE TURN ${t.id}: first take-in of develop (no ticket held the turn); other tickets wait before taking in develop`); saveState(s); }', rounds);
  const grp = LOOP.indexOf('const group = turnOf(s)?.ticket === t.id ? formGroup(cfg(), t.id, GROUPS.waitersFor(t.id)) : null;', rounds);
  const takeIn = LOOP.indexOf("git(['merge', '-q', '--no-edit', 'develop'], wt)", rounds);
  const late = LOOP.indexOf('const late = !group && turnOf(s)?.ticket === t.id ? formGroup(cfg(), t.id, GROUPS.waitersFor(t.id)) : null;', rounds);
  const lateRun = LOOP.indexOf('await mergeGroup(s, t, wt, lane, late,', rounds);
  const ck = LOOP.indexOf('ck = await check(wt, lane);', rounds);
  assert.ok(rounds > 0 && wait > rounds && lost > wait && first > lost && grp > first && takeIn > grp && late > takeIn && lateRun > late && ck > lateRun, 'order of the merge round');
  // A late group that moved or merged is handled like the take-in group.
  const lateBlock = LOOP.slice(late, ck);
  assert.match(lateBlock, /if \(g\.result === 'merged'\) return 'merged';/);
  assert.match(lateBlock, /if \(g\.result === 'moved'\) continue;/);
  assert.match(lateBlock, /if \(g\.result === 'stuck'\)/);
  // finishTurn passes the turn on whatever ended it (no `why === 'merged'` condition).
  const fin = LOOP.slice(LOOP.indexOf('function finishTurn(s, why) {'), LOOP.indexOf('function tickTurn(s) {'));
  assert.match(fin, /const \{ next, waiters \} = passTurn\(s, cfg\(\), GROUPS, e\.ticket\);/);
  assert.doesNotMatch(fin, /why === 'merged'/);
  // Turns now follow one another: a due advisory check runs between two turns, before the turn is passed on.
  assert.ok(fin.indexOf('checkAdvisories(s, cfg())') > fin.indexOf('const e = endTurn(s);') && fin.indexOf('checkAdvisories(s, cfg())') < fin.indexOf('passTurn('));
  // The real group logs the lines the scenarios rely on.
  assert.ok(GROUP_SRC.includes("log(`${label}: ${ids.join(', ')} (holder first, then in the order they began waiting)`);"));
  assert.ok(LOOP.includes('log(`MERGED ${m.id} as ${sha} (lane ${m.lane}, merge group of ${holderId}, ${n} of ${of})`'));
});
