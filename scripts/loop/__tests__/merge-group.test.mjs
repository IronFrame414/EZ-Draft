// EZD-2207: reviewed tickets waiting for the merge turn merge as one checked group instead of one at a time.
// AC-EZD-2207-1 one combined check, fixed order, one commit per member; AC-EZD-2207-2 the checked tree is develop's
// tree; AC-EZD-2207-3 safeguards per member, migrations ordered, types regenerated once; AC-EZD-2207-4 fallbacks;
// AC-EZD-2207-5 develop moving costs one round for the group; AC-EZD-2207-6 group of one / switch off / cap;
// AC-EZD-2207-7 loop.log lines; AC-EZD-2207-8 one check through the loop's check(), new tests only.
// A temp repo with a main checkout on develop and one worktree per ticket; the check and the types regeneration are
// stubs (no database, no scripts/check.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { setImmediate } from 'node:timers';
import { fileURLToPath } from 'node:url';
import { DEFAULT_GROUP_MAX, buildCandidate, createBoard, formGroup, groupMax, groupOn, handOn, runGroup } from '../merge-group.mjs';
import { awaitTurn, endTurn, takeTurn } from '../merge-turn.mjs';
import { TYPES_FILE } from '../merge-files.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const LOOP = readFileSync(path.join(REPO, 'scripts/loop.mjs'), 'utf8');

function git(args, cwd, opts = {}) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', ...opts });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
}
const must = (args, cwd) => { const r = git(args, cwd); if (!r.ok) throw new Error(`git ${args.join(' ')}: ${r.err}`); return r.out; };
const put = (dir, f, text) => { mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); writeFileSync(path.join(dir, f), text); };

// A repo: root on develop with app/a.ts and one migration; worktrees made with ticket().
function repo() {
  const root = mkdtempSync(path.join(os.tmpdir(), 'ezd-2207-'));
  must(['init', '-q', '-b', 'develop'], root);
  must(['config', 'user.email', 't@t'], root); must(['config', 'user.name', 't'], root);
  put(root, 'app/a.ts', 'one\ntwo\nthree\n');
  put(root, 'supabase/migrations/20261220000000_base.sql', 'create table base();\n');
  put(root, TYPES_FILE, 'types: 20261220000000_base.sql\n');
  put(root, 'vault/build/wording-for-josh.md', 'develop\n');
  must(['add', '-A'], root); must(['commit', '-q', '-m', 'base'], root);
  const wts = path.join(root, '.wt');
  mkdirSync(wts);
  put(root, '.gitignore', '.wt/\n'); must(['add', '.gitignore'], root); must(['commit', '-q', '-m', 'ignore'], root);
  // A ticket: its worktree on t/<id> from develop, with `files` committed.
  const ticket = (id, files) => {
    const wt = path.join(wts, id);
    must(['worktree', 'add', '-q', '-b', `t/${id}`, wt, 'develop'], root);
    for (const [f, text] of Object.entries(files)) put(wt, f, text);
    must(['add', '-A'], wt); must(['commit', '-q', '-m', `feat(${id}): work`], wt);
    return wt;
  };
  const onDevelop = (files, msg = 'another lane') => { for (const [f, text] of Object.entries(files)) put(root, f, text); must(['add', '-A'], root); must(['commit', '-q', '-m', msg], root); };
  return { root, ticket, onDevelop, done: () => rmSync(root, { recursive: true, force: true }) };
}

// A stand-in for gen-types: the types file lists the migrations in the worktree, in order.
function regenIn(wt, calls) {
  return async () => {
    calls.push(wt);
    const names = readdirSync(path.join(wt, 'supabase/migrations')).sort();
    put(wt, TYPES_FILE, `types: ${names.join(' ')}\n`);
    return { ok: true, step: 'gen-types', out: '' };
  };
}

// Board entries as the loop's awaitTurn onWait makes them, in the order the tickets began waiting.
function waiting(board, holder, ids) {
  for (const id of ids) board.wait(id, holder, { branch: `t/${id}`, title: `${id} title`, kind: 'ticket', lane: 2, message: `feat(${id}): ${id} title` });
}

async function group({ r, holder, hwt, ids, check, regen, ready, now }) {
  const board = createBoard();
  waiting(board, holder, ids.slice(1));
  const lines = [];
  const landed = [];
  const checks = [];
  const res = await runGroup({
    git, wt: hwt, root: r.root, holder: { id: holder, branch: `t/${holder}`, message: `feat(${holder}): ${holder} title` }, ids, board,
    regen: regen || (async () => ({ ok: true })),
    check: async () => { checks.push(git(['rev-parse', 'HEAD^{tree}'], hwt).out); return check ? check() : { pass: true }; },
    ready, now, log: (m) => lines.push(m), onLanded: (commits) => landed.push(...commits.map((c) => c.id)),
  });
  return { res, board, lines, landed, checks };
}
const subjects = (root, n) => must(['log', '--format=%s', `-${n}`, 'develop'], root).split('\n').reverse();

test('AC-EZD-2207-1/2: a group of two merges after one check, holder first, one commit each; the checked tree is develop\'s', async () => {
  const r = repo();
  try {
    const hwt = r.ticket('EZD-H', { 'app/h.ts': 'h\n' });
    r.ticket('EZD-B', { 'app/b.ts': 'b\n' });
    r.onDevelop({ 'app/other.ts': 'x\n' }); // develop moved since both were cut
    const before = must(['rev-parse', 'develop'], r.root);
    const { res, lines, landed, checks } = await group({ r, holder: 'EZD-H', hwt, ids: ['EZD-H', 'EZD-B'] });
    assert.equal(res.result, 'merged');
    assert.equal(checks.length, 1, 'one combined check');
    assert.deepEqual(subjects(r.root, 2), ['feat(EZD-H): EZD-H title', 'feat(EZD-B): EZD-B title']);
    assert.deepEqual(landed, ['EZD-H', 'EZD-B']);
    // Each commit has one parent, chained on the develop that was checked.
    assert.equal(must(['rev-parse', 'develop~2'], r.root), before);
    assert.equal(must(['rev-list', '--parents', '-1', 'develop'], r.root).split(' ').length, 2);
    // The holder's commit holds only its change; the member's holds only its own.
    assert.deepEqual(must(['diff', '--name-only', 'develop~2', 'develop~1'], r.root).split('\n'), ['app/h.ts']);
    assert.deepEqual(must(['diff', '--name-only', 'develop~1', 'develop'], r.root).split('\n'), ['app/b.ts']);
    // AC-2: the tree the check ran on is the tree develop ends at.
    assert.equal(checks[0], must(['rev-parse', 'develop^{tree}'], r.root));
    assert.equal(res.checked, checks[0]);
    // The main checkout's files follow develop; the holder's worktree is back on its own branch, which never moved.
    assert.equal(readFileSync(path.join(r.root, 'app/b.ts'), 'utf8'), 'b\n');
    assert.equal(must(['rev-parse', '--abbrev-ref', 'HEAD'], hwt), 't/EZD-H');
    assert.equal(must(['log', '--format=%s', '-1', 't/EZD-H'], r.root), 'feat(EZD-H): work');
    // AC-7: who formed the group, the check's result and seconds.
    assert.ok(lines.includes('MERGE GROUP of EZD-H: EZD-H, EZD-B (holder first, then in the order they began waiting)'), lines.join('\n'));
    assert.ok(lines.some((l) => /^MERGE GROUP of EZD-H: combined check pass in \d+s \(EZD-H, EZD-B\)$/.test(l)), lines.join('\n'));
  } finally { r.done(); }
});

test('AC-EZD-2207-1: a group of three merges after one check, in the same order on every run', async () => {
  const orders = [];
  for (let run = 0; run < 3; run++) {
    const r = repo();
    try {
      const hwt = r.ticket('EZD-H', { 'app/h.ts': 'h\n' });
      r.ticket('EZD-C', { 'app/c.ts': 'c\n' });
      r.ticket('EZD-B', { 'app/b.ts': 'b\n' });
      // C began waiting before B: the order is the holder, then C, then B, whatever the ids.
      const board = createBoard();
      waiting(board, 'EZD-H', ['EZD-C', 'EZD-B']);
      const ids = formGroup({}, 'EZD-H', board.waitersFor('EZD-H'));
      assert.deepEqual(ids, ['EZD-H', 'EZD-C', 'EZD-B']);
      const { res, checks } = await group({ r, holder: 'EZD-H', hwt, ids });
      assert.equal(res.result, 'merged');
      assert.equal(checks.length, 1);
      assert.equal(checks[0], must(['rev-parse', 'develop^{tree}'], r.root));
      orders.push(subjects(r.root, 3));
    } finally { r.done(); }
  }
  assert.deepEqual(orders[0], ['feat(EZD-H): EZD-H title', 'feat(EZD-C): EZD-C title', 'feat(EZD-B): EZD-B title']);
  assert.deepEqual(orders[1], orders[0]);
  assert.deepEqual(orders[2], orders[0]);
});

test('AC-EZD-2207-3: two members\' migrations apply in merge order and the types are regenerated once, for the combined tree', async () => {
  const r = repo();
  try {
    // B's migration sorts before H's, and both sort after develop's newest.
    const hwt = r.ticket('EZD-H', { 'supabase/migrations/20261221100000_h.sql': 'h\n', [TYPES_FILE]: 'types: h\n' });
    r.ticket('EZD-B', { 'supabase/migrations/20261221050000_b.sql': 'b\n', [TYPES_FILE]: 'types: b\n' });
    const calls = [];
    const { res, lines, checks } = await group({ r, holder: 'EZD-H', hwt, ids: ['EZD-H', 'EZD-B'], regen: regenIn(hwt, calls) });
    assert.equal(res.result, 'merged', lines.join('\n'));
    assert.equal(calls.length, 1, 'types regenerated once');
    const migs = must(['ls-tree', '--name-only', 'develop', 'supabase/migrations/'], r.root).split('\n');
    assert.deepEqual(migs, ['supabase/migrations/20261220000000_base.sql', 'supabase/migrations/20261221100000_h.sql', 'supabase/migrations/20261221100001_b.sql']);
    // The regenerated types match the combined migrations, and the checked tree is develop's.
    assert.equal(must(['show', `develop:${TYPES_FILE}`], r.root), 'types: 20261220000000_base.sql 20261221100000_h.sql 20261221100001_b.sql');
    assert.equal(checks[0], must(['rev-parse', 'develop^{tree}'], r.root));
    assert.ok(lines.some((l) => l.includes('EZD-B migrations renamed to apply after the group\'s newest: 20261221050000_b.sql -> 20261221100001_b.sql')), lines.join('\n'));
    // The member branch itself is untouched (a dropped group would leave it as it was).
    assert.equal(must(['ls-tree', '--name-only', 't/EZD-B', 'supabase/migrations/'], r.root).split('\n').at(-1), 'supabase/migrations/20261221050000_b.sql');
  } finally { r.done(); }
});

test('AC-EZD-2207-3: develop-owned files and generated conflicts are settled per member as on the single path', async () => {
  const r = repo();
  try {
    const hwt = r.ticket('EZD-H', { 'app/h.ts': 'h\n', 'vault/build/wording-for-josh.md': 'holder copy\n' });
    r.ticket('EZD-B', { 'app/b.ts': 'b\n', [TYPES_FILE]: 'types: b\n' });
    r.onDevelop({ [TYPES_FILE]: 'types: develop\n' }); // B's types conflict with develop's: generated, settled
    const calls = [];
    const { res, lines } = await group({ r, holder: 'EZD-H', hwt, ids: ['EZD-H', 'EZD-B'], regen: regenIn(hwt, calls) });
    assert.equal(res.result, 'merged', lines.join('\n'));
    assert.equal(must(['show', 'develop:vault/build/wording-for-josh.md'], r.root), 'develop', 'develop keeps its own wording checklist');
    assert.equal(calls.length, 1);
    assert.match(must(['show', `develop:${TYPES_FILE}`], r.root), /^types: 20261220000000_base\.sql$/);
  } finally { r.done(); }
});

test('AC-EZD-2207-4: members that clash with each other drop the group; nothing moves and no one is merged', async () => {
  const r = repo();
  try {
    const hwt = r.ticket('EZD-H', { 'app/a.ts': 'one\nH\nthree\n' });
    r.ticket('EZD-B', { 'app/a.ts': 'one\nB\nthree\n' });
    const dev = must(['rev-parse', 'develop'], r.root);
    const hTip = must(['rev-parse', 't/EZD-H'], r.root);
    const { res, board, lines, checks } = await group({ r, holder: 'EZD-H', hwt, ids: ['EZD-H', 'EZD-B'] });
    assert.equal(res.result, 'fallback');
    assert.match(res.reason, /EZD-B clashes with EZD-H in app\/a\.ts/);
    assert.equal(checks.length, 0);
    assert.equal(must(['rev-parse', 'develop'], r.root), dev);
    assert.equal(must(['rev-parse', 't/EZD-H'], r.root), hTip);
    assert.equal(must(['rev-parse', '--abbrev-ref', 'HEAD'], hwt), 't/EZD-H');
    assert.equal(git(['status', '--porcelain'], hwt).out, '');
    assert.equal(board.busy('EZD-B'), false, 'B goes back to waiting for its own turn');
    assert.equal(board.merged('EZD-B'), false);
    assert.ok(lines.some((l) => l.startsWith('MERGE GROUP of EZD-H dropped: EZD-B clashes with EZD-H') && l.endsWith('the members merge one at a time, EZD-H first')), lines.join('\n'));
  } finally { r.done(); }
});

test('AC-EZD-2207-4: a red combined check drops the group with no try counted and no member set aside', async () => {
  const r = repo();
  try {
    const hwt = r.ticket('EZD-H', { 'app/h.ts': 'h\n' });
    r.ticket('EZD-B', { 'app/b.ts': 'b\n' });
    const dev = must(['rev-parse', 'develop'], r.root);
    const { res, board, lines, checks } = await group({ r, holder: 'EZD-H', hwt, ids: ['EZD-H', 'EZD-B'], check: () => ({ pass: false, summary: 'e2e x.spec.ts' }) });
    assert.equal(res.result, 'fallback');
    assert.equal(checks.length, 1);
    assert.equal(must(['rev-parse', 'develop'], r.root), dev);
    assert.equal(board.busy('EZD-B'), false);
    assert.equal(must(['rev-parse', '--abbrev-ref', 'HEAD'], hwt), 't/EZD-H');
    assert.ok(lines.some((l) => /^MERGE GROUP of EZD-H: combined check red in \d+s/.test(l)));
    assert.ok(lines.some((l) => l.includes('dropped: the combined check was red (not counted as a failed try for anyone)')));
  } finally { r.done(); }
  // In the loop a dropped group goes on to the holder's own take-in of develop: the only set-aside in the group
  // block is for a worktree that could not return to its branch; no retry, no round is spent.
  const block = LOOP.slice(LOOP.indexOf('const group = turnOf(s)?.ticket === t.id'), LOOP.indexOf("if (g.result === 'moved') continue;"));
  assert.ok(block.length > 0);
  assert.equal(block.split('setAside(').length - 1, 1);
  assert.match(block, /if \(g\.result === 'stuck'\) \{ await setAside\(/);
  assert.doesNotMatch(block, /retries|red_streak/);
});

test('AC-EZD-2207-4: a member that conflicts with develop leaves the group for its builder; the rest go on', async () => {
  const r = repo();
  try {
    const hwt = r.ticket('EZD-H', { 'app/h.ts': 'h\n' });
    r.ticket('EZD-B', { 'app/a.ts': 'one\nB\nthree\n' });
    r.ticket('EZD-C', { 'app/c.ts': 'c\n' });
    r.onDevelop({ 'app/a.ts': 'one\nDEV\nthree\n' });
    const { res, board, lines } = await group({ r, holder: 'EZD-H', hwt, ids: ['EZD-H', 'EZD-B', 'EZD-C'] });
    assert.equal(res.result, 'merged');
    assert.deepEqual(subjects(r.root, 2), ['feat(EZD-H): EZD-H title', 'feat(EZD-C): EZD-C title']);
    assert.equal(board.merged('EZD-B'), false);
    assert.equal(board.busy('EZD-B'), false);
    assert.ok(lines.includes('MERGE GROUP of EZD-H: EZD-B leaves the group (conflicts with develop in app/a.ts; its builder resolves it on its own turn)'), lines.join('\n'));
  } finally { r.done(); }
});

test('AC-EZD-2207-4: a holder that conflicts with develop drops the group (its builder resolves it as today)', async () => {
  const r = repo();
  try {
    const hwt = r.ticket('EZD-H', { 'app/a.ts': 'one\nH\nthree\n' });
    r.ticket('EZD-B', { 'app/b.ts': 'b\n' });
    r.onDevelop({ 'app/a.ts': 'one\nDEV\nthree\n' });
    const { res } = await group({ r, holder: 'EZD-H', hwt, ids: ['EZD-H', 'EZD-B'] });
    assert.equal(res.result, 'fallback');
    assert.match(res.reason, /^EZD-H conflicts with develop in app\/a\.ts/);
    assert.equal(must(['rev-parse', '--abbrev-ref', 'HEAD'], hwt), 't/EZD-H');
  } finally { r.done(); }
});

test('AC-EZD-2207-5: develop moving during the combined check costs one merge round for the group, which takes develop in again together', async () => {
  const r = repo();
  try {
    const hwt = r.ticket('EZD-H', { 'app/h.ts': 'h\n' });
    r.ticket('EZD-B', { 'app/b.ts': 'b\n' });
    r.ticket('EZD-C', { 'app/c.ts': 'c\n' });
    const board = createBoard();
    waiting(board, 'EZD-H', ['EZD-B', 'EZD-C']);
    const lines = [];
    const groups = [];
    let checks = 0;
    // The holder's merge rounds as scripts/loop.mjs runs them: a moved group spends the round and goes round again.
    let round = 0;
    let result = '';
    for (; round <= 3; round++) {
      const ids = formGroup({}, 'EZD-H', board.waitersFor('EZD-H'));
      groups.push(ids.join(' '));
      const g = await runGroup({
        git, wt: hwt, root: r.root, holder: { id: 'EZD-H', branch: 't/EZD-H', message: 'feat(EZD-H): EZD-H title' }, ids, board,
        regen: async () => ({ ok: true }), log: (m) => lines.push(m),
        // Round 0: a ticket that passed awaitTurn before the turn existed merges during the combined check.
        check: async () => { checks++; if (round === 0) r.onDevelop({ 'app/late.ts': 'late\n' }, 'feat(EZD-L): late merge'); return { pass: true }; },
      });
      result = g.result;
      if (g.result === 'merged') break;
      assert.equal(g.result, 'moved');
      assert.equal(board.busy('EZD-B'), false); assert.equal(board.merged('EZD-B'), false);
    }
    assert.equal(result, 'merged');
    assert.equal(round, 1, 'one round spent for the whole group');
    assert.equal(checks, 2, 'one combined check per round, not one per member');
    assert.deepEqual(groups, ['EZD-H EZD-B EZD-C', 'EZD-H EZD-B EZD-C'], 'the same group takes develop in again together');
    assert.deepEqual(subjects(r.root, 4), ['feat(EZD-L): late merge', 'feat(EZD-H): EZD-H title', 'feat(EZD-B): EZD-B title', 'feat(EZD-C): EZD-C title']);
    assert.ok(lines.includes('MERGE GROUP of EZD-H: develop moved during the combined check; the group takes develop in again (one merge round for the group)'));
  } finally { r.done(); }
  // In the loop the moved result continues the holder's own round loop, after its merge_rounds limit.
  const rounds = LOOP.indexOf('for (let round = 0; ; round++) {');
  const limit = LOOP.indexOf('if (round >= c.merge_rounds)', rounds);
  const moved = LOOP.indexOf("if (g.result === 'moved') continue;", rounds);
  const takeIn = LOOP.indexOf("git(['merge', '-q', '--no-edit', 'develop'], wt)", rounds);
  assert.ok(rounds > 0 && limit > rounds && moved > limit && takeIn > moved);
});

test('AC-EZD-2207-6: a group of one is today\'s path; merge_group switches grouping off; merge_group_max caps it', () => {
  const b = createBoard();
  assert.equal(formGroup({}, 'EZD-H', []), null, 'no one waits: no group');
  waiting(b, 'EZD-H', ['EZD-B', 'EZD-C', 'EZD-D']);
  assert.deepEqual(formGroup({}, 'EZD-H', b.waitersFor('EZD-H')), ['EZD-H', 'EZD-B', 'EZD-C'], 'default cap 3');
  assert.equal(DEFAULT_GROUP_MAX, 3);
  assert.deepEqual(formGroup({ merge_group_max: 2 }, 'EZD-H', b.waitersFor('EZD-H')), ['EZD-H', 'EZD-B']);
  assert.equal(formGroup({ merge_group_max: 1 }, 'EZD-H', b.waitersFor('EZD-H')), null, 'a cap of one is today\'s path');
  assert.equal(formGroup({ merge_group: false }, 'EZD-H', b.waitersFor('EZD-H')), null);
  assert.equal(groupOn({}), true);
  assert.equal(groupOn({ merge_group: false }), false);
  assert.equal(groupMax({ merge_group_max: 'x' }), 3);
  // Documented with the other loop settings, default on and 3.
  assert.match(LOOP, /\/\/ EZD-2207 \(Josh 2026-12-21\)[^\n]*\n(\s*\/\/[^\n]*\n)+\s*merge_group: true,\n\s*merge_group_max: 3,/);
});

test('AC-EZD-2207-6: with grouping off the turn ends and waiting tickets go on exactly as today', async () => {
  const waiters = (b) => b.waitersFor('EZD-H');
  for (const c of [{ merge_group: false }, {}]) {
    const s = { running: { 'EZD-H': {}, 'EZD-B': {}, 'EZD-C': {} } };
    const b = createBoard();
    waiting(b, 'EZD-H', ['EZD-B', 'EZD-C']);
    takeTurn(s, 'EZD-H', 1, { now: Date.parse('2026-12-21T00:00:00Z') });
    endTurn(s);
    const next = handOn(s, c, waiters(b), { now: Date.parse('2026-12-21T00:40:00Z') });
    if (c.merge_group === false) {
      assert.equal(next, '');
      assert.equal(s.merge_turn, undefined, 'no turn after the holder merged');
      assert.equal(s.running['EZD-B'].merge_turn_taken, undefined);
    } else {
      // On: the oldest waiter takes the turn and gathers the others when it takes in develop.
      assert.equal(next, 'EZD-B');
      assert.deepEqual(s.merge_turn, { ticket: 'EZD-B', since: '2026-12-21T00:40:00Z', round: 0, held: [], handed: true });
      assert.equal(s.running['EZD-B'].merge_turn_taken, true);
    }
  }
  // One waiter only: EZD-2209 hands the turn on to it as well (it holds the turn while it re-checks alone).
  const s = { running: { 'EZD-B': {} } };
  const b = createBoard();
  waiting(b, 'EZD-H', ['EZD-B']);
  assert.equal(handOn(s, {}, b.waitersFor('EZD-H')), 'EZD-B');
  // The loop asks whenever a turn ends (EZD-2209: whatever ended it), and forms a group only for the turn holder.
  assert.match(LOOP, /const \{ next, waiters \} = passTurn\(s, cfg\(\), GROUPS, e\.ticket\);/);
  assert.match(LOOP, /const group = turnOf\(s\)\?\.ticket === t\.id \? formGroup\(cfg\(\), t\.id, GROUPS\.waitersFor\(t\.id\)\) : null;\n\s*if \(group\) \{/);
});

// Virtual time for awaitTurn.
function clock(start = Date.parse('2026-12-21T00:00:00Z')) {
  let t = start;
  const timers = [];
  return {
    now: () => t,
    sleep: (ms) => new Promise((r) => timers.push({ at: t + ms, r })),
    async run(tasks) {
      let done = false;
      const all = Promise.all(tasks).then((v) => { done = true; return v; });
      for (let guard = 0; !done && guard < 10000; guard++) {
        for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r));
        if (done) break;
        if (!timers.length) throw new Error('deadlock');
        timers.sort((a, b) => a.at - b.at);
        const next = timers.shift(); t = next.at; next.r();
      }
      return all;
    },
  };
}

test('AC-EZD-2207-1/4: a waiter taken into a group keeps waiting even when the turn ends, and returns once merged', async () => {
  const c = clock();
  const s = { running: { 'EZD-H': {}, 'EZD-B': {} } };
  takeTurn(s, 'EZD-H', 1, { now: c.now });
  const b = createBoard();
  const lines = [];
  const MIN = 60000;
  let returnedAt = 0;
  await c.run([
    awaitTurn(s, 'EZD-B', { now: c.now, maxMin: 60, sleep: c.sleep, log: (m) => lines.push(m), finish: () => endTurn(s),
      onWait: (h) => b.wait('EZD-B', h, { branch: 't/EZD-B' }), hold: () => b.busy('EZD-B'), done: () => b.merged('EZD-B') }).then(() => { returnedAt = c.now(); }),
    c.sleep(5 * MIN).then(() => { b.get('EZD-B').busy = true; }),
    // The turn times out at 60 min during the combined check; B stays put until the group lands it at 70 min.
    c.sleep(70 * MIN).then(() => { b.get('EZD-B').merged = { sha: 'abc' }; }),
  ]);
  assert.equal(returnedAt - Date.parse('2026-12-21T00:00:00Z'), 70 * MIN);
  assert.deepEqual(lines, ["EZD-B waits for EZD-H's merge turn"]);
  assert.equal(b.get('EZD-B').holder, 'EZD-H');
});

test('AC-EZD-2207-3/8: the loop wires each safeguard and the one check into the group', () => {
  // The group sits after the merge_rounds limit and the turn, before the holder's own take-in of develop, inside the
  // one merge loop, and the members are only those already through the claims and drift wait (they wait at awaitTurn).
  const drift = LOOP.indexOf('while (d.clashes.length) {');
  const rounds = LOOP.indexOf('for (let round = 0; ; round++) {');
  const wait = LOOP.indexOf('await awaitTurn(s, t.id', rounds);
  const merged = LOOP.indexOf("if (GROUPS.leave(t.id)?.merged) return 'merged';", wait);
  const keep = LOOP.indexOf('const ko = keepDevelopOwned(git, wt, t.id);', rounds);
  const grp = LOOP.indexOf('await mergeGroup(s, t, wt, lane, group,', rounds);
  assert.ok(drift > 0 && rounds > drift && wait > rounds && merged > wait && keep > merged && grp > keep);
  // One full check via the loop's check() on the holder's lane (its heavy-check slot), and the types once.
  const fn = LOOP.slice(LOOP.indexOf('async function mergeGroup('), LOOP.indexOf('function groupReady('));
  assert.match(fn, /check: \(\) => check\(wt, lane\),/);
  assert.match(fn, /regen: \(\) => regenerateTypes\(laneRun\(wt, lane\), wt\),/);
  // The squash path's own pre-merge tests run before develop takes the group.
  const ready = LOOP.slice(LOOP.indexOf('function groupReady('), LOOP.indexOf('function recordGroupMerge('));
  assert.match(ready, /!== 'develop'\) return 'main checkout is not on develop';/);
  assert.match(ready, /git\(\['reset', '-q', '--', \.\.\.BUILD_FILES\]\);/);
  // Each member's own records, as the single merge writes them, and the restart hook per merged commit.
  const rec = LOOP.slice(LOOP.indexOf('function recordGroupMerge('), LOOP.indexOf('function push(s) {'));
  for (const bit of ['s.done.push(m.id);', 'endRun(s, m.id);', 'saveFootprint(m.id, null);', 'cleanupWorktree(m.id, { merged: true });', 'SELF.onMerge(sha, changedFiles(sha, git))', 'log(`MERGED ${m.id} as ${sha}']) assert.ok(rec.includes(bit), bit);
  // The STOP drain is unchanged.
  assert.match(LOOP, /if \(existsSync\(P\.stop\) \|\| SELF\.draining\(\)\) \{/);
});

test('AC-EZD-2207-2: the pre-merge test can stop the landing; nothing reaches develop', async () => {
  const r = repo();
  try {
    const hwt = r.ticket('EZD-H', { 'app/h.ts': 'h\n' });
    r.ticket('EZD-B', { 'app/b.ts': 'b\n' });
    const dev = must(['rev-parse', 'develop'], r.root);
    const { res } = await group({ r, holder: 'EZD-H', hwt, ids: ['EZD-H', 'EZD-B'], ready: () => 'main checkout is not on develop' });
    assert.equal(res.result, 'fallback');
    assert.equal(must(['rev-parse', 'develop'], r.root), dev);
  } finally { r.done(); }
});

test('buildCandidate leaves member branches as they were', () => {
  const r = repo();
  try {
    const hwt = r.ticket('EZD-H', { 'app/h.ts': 'h\n' });
    r.ticket('EZD-B', { 'supabase/migrations/20261219000000_b.sql': 'b\n' });
    const bTip = must(['rev-parse', 't/EZD-B'], r.root);
    const b = buildCandidate({ git, wt: hwt, members: [{ id: 'EZD-H', branch: 't/EZD-H' }, { id: 'EZD-B', branch: 't/EZD-B' }] });
    assert.equal(b.ok, true);
    assert.deepEqual(b.steps.map((st) => [st.id, st.schema]), [['EZD-H', false], ['EZD-B', true]]);
    assert.deepEqual(b.steps[1].renames, [{ from: 'supabase/migrations/20261219000000_b.sql', to: 'supabase/migrations/20261220000001_b.sql' }]);
    assert.equal(must(['rev-parse', 't/EZD-B'], r.root), bTip);
  } finally { r.done(); }
});

test('AC-EZD-2207-8: a restart during the combined check keeps the holder\'s work and resumes it on its own branch', async () => {
  const { recoverOne, resumeWorktree } = await import('../recovery.mjs');
  const r = repo();
  try {
    put(r.root, '.gitignore', '.wt/\n.claude/\n'); must(['add', '.gitignore'], r.root); must(['commit', '-q', '-m', 'ignore claude'], r.root);
    const hwt = path.join(r.root, '.claude/worktrees/EZD-H');
    must(['worktree', 'add', '-q', '-b', 't/EZD-H', hwt, 'develop'], r.root);
    put(hwt, 'app/h.ts', 'h\n'); must(['add', '-A'], hwt); must(['commit', '-q', '-m', 'feat(EZD-H): work'], hwt);
    r.ticket('EZD-B', { 'app/b.ts': 'b\n' });
    // The group is built and its check is running when the loop stops (a loop change merged by another ticket).
    const b = buildCandidate({ git, wt: hwt, members: [{ id: 'EZD-H', branch: 't/EZD-H' }, { id: 'EZD-B', branch: 't/EZD-B' }] });
    assert.equal(b.ok, true);
    put(hwt, TYPES_FILE, 'half-written types\n');
    const rec = recoverOne({ root: r.root, id: 'EZD-H', git: (a, cwd = r.root, o) => git(a, cwd, o) });
    assert.equal(rec.mode, 'resume');
    assert.deepEqual(rec.commits.map((c) => c.replace(/^\S+ /, '')), ['feat(EZD-H): work'], 'only the holder\'s own commits, none of the group\'s');
    const rw = resumeWorktree({ root: r.root, id: 'EZD-H', git: (a, cwd = r.root, o) => git(a, cwd, o) });
    assert.equal(rw.ok, true);
    assert.equal(must(['rev-parse', '--abbrev-ref', 'HEAD'], hwt), 't/EZD-H');
    assert.equal(git(['cat-file', '-e', 'HEAD:app/b.ts'], hwt).ok, false, 'no member change on the holder\'s branch');
    assert.equal(must(['log', '--format=%s', '-1', 't/EZD-B'], r.root), 'feat(EZD-B): work');
  } finally { r.done(); }
});

test('AC-EZD-2207-4: a member busy in one holder\'s group is never taken into another holder\'s group', () => {
  const b = createBoard();
  waiting(b, 'EZD-H', ['EZD-B', 'EZD-C']);
  b.get('EZD-B').busy = true; // in H's group, whose check is running
  // H's turn timed out and X took a turn; B's awaitTurn now sees X as the holder.
  b.wait('EZD-B', 'EZD-X');
  b.wait('EZD-C', 'EZD-X');
  assert.equal(b.get('EZD-B').holder, 'EZD-H', 'a busy entry keeps its group\'s holder');
  assert.deepEqual(b.waitersFor('EZD-X').map((e) => e.id), ['EZD-C']);
  assert.deepEqual(formGroup({}, 'EZD-X', b.waitersFor('EZD-X')), ['EZD-X', 'EZD-C']);
});

test('AC-EZD-2207-4: after a dropped group its members go one at a time: no hand-on and no regrouping of them', async () => {
  const r = repo();
  try {
    const hwt = r.ticket('EZD-H', { 'app/h.ts': 'h\n' });
    r.ticket('EZD-B', { 'app/b.ts': 'b\n' });
    r.ticket('EZD-C', { 'app/c.ts': 'c\n' });
    const board = createBoard();
    waiting(board, 'EZD-H', ['EZD-B', 'EZD-C']);
    const res = await runGroup({ git, wt: hwt, root: r.root, holder: { id: 'EZD-H', branch: 't/EZD-H', message: 'm' }, ids: ['EZD-H', 'EZD-B', 'EZD-C'], board,
      regen: async () => ({ ok: true }), check: async () => ({ pass: false, summary: 'red' }) });
    assert.equal(res.result, 'fallback');
    assert.equal(board.busy('EZD-B'), false);
    // H then merges alone: the turn is not handed on to a dropped member, and no group forms from them.
    const s = { running: { 'EZD-B': {}, 'EZD-C': {} } };
    assert.deepEqual(board.waitersFor('EZD-H'), []);
    assert.equal(handOn(s, {}, board.waitersFor('EZD-H')), '');
    assert.equal(formGroup({}, 'EZD-B', board.waitersFor('EZD-B')), null);
    // A develop move is not a drop: those members stay together for the next round (AC-EZD-2207-5 test above).
  } finally { r.done(); }
});
