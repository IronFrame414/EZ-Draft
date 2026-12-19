// EZD-2197: a ticket requeued because develop kept moving keeps its commits for the next try; a branch with commits is
// kept under refs/kept/<T>/ before it is deleted or reset (none left after a merge); a leftover folder git does not
// list as a worktree is moved aside so the next try starts, and a failed worktree add is not a counted try.
// Git runs in a scratch repo; nothing here starts claude, docker or the database.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  WORKTREE_FAIL_CAP, carriedPrompt, carriesCommits, isListedWorktree, keptRefs, markCarry, recoverAll, recoverOne, removeWorktree,
  startWorktree, takeCarry, worktreeFailed, worktreeMade, worktreeOf,
} from '../recovery.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function repo() {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ezd-2197-'));
  const git = (args, cwd = dir) => { const r = spawnSync('git', args, { cwd, encoding: 'utf8' }); return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() }; };
  git(['init', '-q', '-b', 'develop']); git(['config', 'user.email', 't@t']); git(['config', 'user.name', 't']);
  writeFileSync(path.join(dir, '.gitignore'), '.claude/\n');
  writeFileSync(path.join(dir, 'a.txt'), 'a\n'); git(['add', '.']); git(['commit', '-q', '-m', 'base']);
  return { dir, git, done: () => rmSync(dir, { recursive: true, force: true }) };
}
const commitIn = (r, cwd, file, text, msg) => { writeFileSync(path.join(cwd, file), text); r.git(['add', '-A'], cwd); assert.ok(r.git(['commit', '-q', '-m', msg], cwd).ok); };
const tip = (r, ref) => r.git(['rev-parse', ref]).out;
const branchExists = (r, id) => r.git(['rev-parse', '-q', '--verify', `refs/heads/t/${id}`]).ok;
const asides = (r, id) => readdirSync(path.join(r.dir, '.claude/worktrees')).filter((n) => n.startsWith(`${id}.orphan-`));

test('AC-EZD-2197-1: a try requeued because develop kept moving starts from its commits with the latest develop merged in', () => {
  const r = repo();
  try {
    const id = 'EZD-950';
    const first = startWorktree({ root: r.dir, id, git: r.git });
    assert.equal(first.ok, true);
    assert.equal(first.mode, 'fresh');
    const wt = worktreeOf(r.dir, id);
    commitIn(r, wt, 'b.txt', 'b\n', 'feat(EZD-950): part one');
    commitIn(r, wt, 'c.txt', 'c\n', 'feat(EZD-950): part two');
    const done = tip(r, `t/${id}`);
    // develop moves on while the try loses its merge rounds.
    commitIn(r, r.dir, 'd.txt', 'd\n', 'feat(EZD-951): other lane');
    // The requeue: only "develop kept moving" carries; the worktree goes, the branch stays.
    assert.equal(carriesCommits('develop kept moving: 3 merge rounds'), true);
    assert.equal(carriesCommits('check still red after 2 fix rounds'), false);
    // The requeue, as setAside does it: mark, then remove the worktree only.
    const s = {};
    const carry = markCarry(s, id, 'develop kept moving: 3 merge rounds', r.git);
    assert.equal(carry, true);
    removeWorktree({ root: r.dir, id, git: r.git, keepBranch: carry });
    assert.equal(existsSync(wt), false);
    assert.equal(tip(r, `t/${id}`), done);
    // The next try, as doTicket starts it.
    const next = startWorktree({ root: r.dir, id, git: r.git, carry: takeCarry(s, id) });
    assert.equal(s.carried[id], undefined, 'the mark is used once');
    assert.equal(next.ok, true);
    assert.equal(next.mode, 'carried');
    assert.equal(next.conflict, false);
    assert.equal(r.git(['rev-parse', '--abbrev-ref', 'HEAD'], wt).out, `t/${id}`);
    assert.ok(r.git(['merge-base', '--is-ancestor', done, `t/${id}`]).ok, 'the finished commits are on t/<T>');
    assert.ok(r.git(['merge-base', '--is-ancestor', 'develop', `t/${id}`]).ok, 'the latest develop is merged in');
    const subjects = r.git(['log', '--format=%s', `develop..t/${id}`]).out;
    assert.match(subjects, /feat\(EZD-950\): part one/);
    assert.match(subjects, /feat\(EZD-950\): part two/);
    assert.ok(existsSync(path.join(wt, 'd.txt')));
    const p = carriedPrompt(id, next.commits, next.conflict);
    assert.match(p, /develop kept moving/);
    assert.match(p, /do not start over/);
    assert.match(p, /part one/);
  } finally { r.done(); }
});

test('AC-EZD-2197-1: a carried branch whose develop merge conflicts keeps its commits, unmerged, for the builder', () => {
  const r = repo();
  try {
    const id = 'EZD-952';
    startWorktree({ root: r.dir, id, git: r.git });
    const wt = worktreeOf(r.dir, id);
    commitIn(r, wt, 'a.txt', 'ticket\n', 'feat(EZD-952): change a');
    const done = tip(r, `t/${id}`);
    commitIn(r, r.dir, 'a.txt', 'develop\n', 'feat(EZD-953): also change a');
    removeWorktree({ root: r.dir, id, git: r.git, keepBranch: true });
    const next = startWorktree({ root: r.dir, id, git: r.git, carry: true });
    assert.equal(next.ok, true);
    assert.equal(next.mode, 'carried');
    assert.equal(next.conflict, true);
    assert.equal(tip(r, `t/${id}`), done);
    assert.equal(r.git(['status', '--porcelain'], wt).out, '', 'the merge was aborted, no conflict markers left');
    assert.match(carriedPrompt(id, next.commits, true), /git merge develop/);
  } finally { r.done(); }
});

test('AC-EZD-2197-2: a branch with commits is kept under a named ref, logged, before it is deleted or reset', () => {
  const r = repo();
  try {
    const id = 'EZD-954';
    startWorktree({ root: r.dir, id, git: r.git });
    const wt = worktreeOf(r.dir, id);
    commitIn(r, wt, 'b.txt', 'b\n', 'feat(EZD-954): work');
    const done = tip(r, `t/${id}`);
    const logs = [];
    // Deleted (a requeue for any other reason, a wait, a limit stop).
    removeWorktree({ root: r.dir, id, git: r.git, log: (m) => logs.push(m), now: Date.parse('2026-12-19T03:15:00Z') });
    assert.equal(branchExists(r, id), false);
    assert.deepEqual(keptRefs(r.git, id), [`refs/kept/${id}/20261219T031500Z`]);
    assert.equal(tip(r, `refs/kept/${id}/20261219T031500Z`), done);
    assert.ok(logs.some((l) => l.includes(`refs/kept/${id}/20261219T031500Z`) && l.includes(`KEPT ${id}`)), logs.join('\n'));
    // Reset: a fresh try over a branch that has commits keeps the tip before `-B`.
    startWorktree({ root: r.dir, id, git: r.git, now: Date.parse('2026-12-19T04:00:00Z') });
    commitIn(r, wt, 'c.txt', 'c\n', 'feat(EZD-954): second try');
    const second = tip(r, `t/${id}`);
    const logs2 = [];
    startWorktree({ root: r.dir, id, git: r.git, log: (m) => logs2.push(m), now: Date.parse('2026-12-19T05:00:00Z') });
    assert.equal(tip(r, `refs/kept/${id}/20261219T050000Z`), second);
    assert.ok(logs2.some((l) => l.includes(`refs/kept/${id}/20261219T050000Z`)));
    assert.equal(tip(r, `t/${id}`), tip(r, 'develop'), 'the new try starts from develop');
  } finally { r.done(); }
});

test('AC-EZD-2197-2: a branch with no commits beyond develop leaves no ref; a merged ticket leaves none behind', () => {
  const r = repo();
  try {
    const id = 'EZD-955';
    startWorktree({ root: r.dir, id, git: r.git });
    removeWorktree({ root: r.dir, id, git: r.git });
    assert.deepEqual(keptRefs(r.git, id), []);
    // An earlier try kept a ref; this try merges (squash, so its commits stay outside develop's history).
    startWorktree({ root: r.dir, id, git: r.git, now: 1 });
    const wt = worktreeOf(r.dir, id);
    commitIn(r, wt, 'b.txt', 'b\n', 'feat(EZD-955): first try');
    startWorktree({ root: r.dir, id, git: r.git, now: 2 });
    assert.equal(keptRefs(r.git, id).length, 1);
    commitIn(r, wt, 'c.txt', 'c\n', 'feat(EZD-955): second try');
    assert.ok(r.git(['merge', '--squash', `t/${id}`]).ok);
    assert.ok(r.git(['commit', '-q', '-m', 'feat(EZD-955): squash']).ok);
    removeWorktree({ root: r.dir, id, git: r.git, merged: true });
    assert.equal(branchExists(r, id), false);
    assert.deepEqual(keptRefs(r.git, id), []);
  } finally { r.done(); }
});

test('AC-EZD-2197-3: an empty leftover folder (a bind mount recreated it) is moved aside and the try starts', () => {
  const r = repo();
  try {
    const id = 'EZD-956';
    const wt = worktreeOf(r.dir, id);
    mkdirSync(path.join(wt, '.lanes/lane3'), { recursive: true });
    assert.equal(isListedWorktree(wt, r.git), false);
    const logs = [];
    const sw = startWorktree({ root: r.dir, id, git: r.git, log: (m) => logs.push(m) });
    assert.equal(sw.ok, true, sw.error);
    assert.equal(isListedWorktree(wt, r.git), true);
    assert.equal(r.git(['rev-parse', '--abbrev-ref', 'HEAD'], wt).out, `t/${id}`);
    const moved = asides(r, id);
    assert.equal(moved.length, 1);
    assert.ok(existsSync(path.join(r.dir, '.claude/worktrees', moved[0], '.lanes/lane3')));
    assert.ok(logs.some((l) => /not a git worktree; moved aside/.test(l)));
  } finally { r.done(); }
});

test('AC-EZD-2197-3: a leftover folder holding a file is moved aside, never deleted, and the try starts', () => {
  const r = repo();
  try {
    const id = 'EZD-957';
    const wt = worktreeOf(r.dir, id);
    mkdirSync(wt, { recursive: true });
    writeFileSync(path.join(wt, 'notes.txt'), 'keep me\n');
    const sw = startWorktree({ root: r.dir, id, git: r.git });
    assert.equal(sw.ok, true, sw.error);
    assert.equal(r.git(['rev-parse', '--abbrev-ref', 'HEAD'], wt).out, `t/${id}`);
    const moved = asides(r, id);
    assert.equal(moved.length, 1);
    assert.equal(readFileSync(path.join(r.dir, '.claude/worktrees', moved[0], 'notes.txt'), 'utf8'), 'keep me\n');
    // The cleanup path too (scripts/loop/recovery.mjs line 76 gap): remove after the folder came back.
    removeWorktree({ root: r.dir, id, git: r.git });
    mkdirSync(wt, { recursive: true });
    writeFileSync(path.join(wt, 'again.txt'), 'x\n');
    removeWorktree({ root: r.dir, id, git: r.git, now: Date.now() + 1000 });
    assert.equal(existsSync(wt), false);
    assert.ok(asides(r, id).some((n) => existsSync(path.join(r.dir, '.claude/worktrees', n, 'again.txt'))));
    // Recovery of an interrupted ticket over such a folder starts fresh and keeps the file.
    mkdirSync(wt, { recursive: true });
    writeFileSync(path.join(wt, 'third.txt'), 'x\n');
    assert.equal(recoverOne({ root: r.dir, id, git: r.git, now: Date.now() + 2000 }).mode, 'fresh');
    assert.equal(existsSync(wt), false);
    assert.ok(asides(r, id).some((n) => existsSync(path.join(r.dir, '.claude/worktrees', n, 'third.txt'))));
  } finally { r.done(); }
});

test('AC-EZD-2197-3: failing to create a worktree is not a counted try; repeated failures set it aside for overwatch', () => {
  const s = { retries: { 'EZD-958': 1 }, retry_log: { 'EZD-958': { try: 1 } } };
  const before = JSON.stringify({ retries: s.retries, retry_log: s.retry_log });
  for (let i = 1; i < WORKTREE_FAIL_CAP; i++) assert.equal(worktreeFailed(s, 'EZD-958'), 'requeue');
  assert.equal(worktreeFailed(s, 'EZD-958'), 'aside');
  assert.equal(JSON.stringify({ retries: s.retries, retry_log: s.retry_log }), before);
  worktreeMade(s, 'EZD-958');
  assert.equal(s.worktree_fails['EZD-958'], undefined);
  // A worktree add that fails returns an error instead of throwing (branch checked out in another folder).
  const r = repo();
  try {
    const other = path.join(r.dir, 'elsewhere');
    assert.ok(r.git(['worktree', 'add', '-q', '-b', 't/EZD-959', other, 'develop']).ok);
    const sw = startWorktree({ root: r.dir, id: 'EZD-959', git: r.git });
    assert.equal(sw.ok, false);
    assert.ok(sw.error);
  } finally { r.done(); }
  // scripts/loop.mjs: the create failure no longer goes through setAside (which counts a try and assesses it).
  const src = readFileSync(path.join(ROOT, 'scripts/loop.mjs'), 'utf8');
  assert.doesNotMatch(src, /setAside\(s, t, 'could not create worktree'/);
  assert.match(src, /startWorktree\(\{ root: ROOT, id: t\.id, git, log, carry \}\)/);
  assert.match(src, /worktreeFailed\(s, t\.id\)/);
  assert.match(src, /markCarry\(s, t\.id, reason, git\)/);
  assert.match(src, /takeCarry\(s, t\.id\)/);
  assert.match(src, /s\.running\[t\.id\]\.carry = carriesCommits\(reason\)/);
  assert.match(src, /cleanupWorktree\(t\.id, \{ merged: true \}\)/);
  assert.match(src, /removeWorktree\(\{ root: ROOT, id, git, log, \.\.\.opts \}\)/);
});

test('AC-EZD-2197-1: a requeue for another reason starts fresh, its tip kept under refs/kept/', () => {
  const r = repo();
  try {
    const id = 'EZD-960';
    startWorktree({ root: r.dir, id, git: r.git });
    commitIn(r, worktreeOf(r.dir, id), 'b.txt', 'b\n', 'feat(EZD-960): work');
    const done = tip(r, `t/${id}`);
    const s = {};
    const carry = markCarry(s, id, 'check still red after 2 fix rounds', r.git);
    assert.equal(carry, false);
    removeWorktree({ root: r.dir, id, git: r.git, keepBranch: carry });
    const next = startWorktree({ root: r.dir, id, git: r.git, carry: takeCarry(s, id) });
    assert.equal(next.mode, 'fresh');
    assert.equal(tip(r, `t/${id}`), tip(r, 'develop'));
    assert.equal(keptRefs(r.git, id).length, 1);
    assert.equal(tip(r, keptRefs(r.git, id)[0]), done);
  } finally { r.done(); }
});

test('AC-EZD-2197-1: a restart during the assessment of a try that lost its merge rounds still carries its commits', () => {
  const r = repo();
  try {
    const id = 'EZD-961';
    startWorktree({ root: r.dir, id, git: r.git });
    const wt = worktreeOf(r.dir, id);
    commitIn(r, wt, 'b.txt', 'b\n', 'feat(EZD-961): work');
    const done = tip(r, `t/${id}`);
    commitIn(r, r.dir, 'd.txt', 'd\n', 'feat(EZD-962): other lane');
    const s = { running: { [id]: { lane: 1, counted: true, carry: true } }, retries: { [id]: 1 } };
    const logs = [];
    recoverAll({ s, root: r.dir, git: r.git, log: (m) => logs.push(m), known: () => true });
    assert.equal(tip(r, `t/${id}`), done);
    assert.ok(s.carried[id]);
    assert.equal(s.interrupted[id], undefined);
    assert.ok(logs.some((l) => /commits are kept for the next try/.test(l)));
    const next = startWorktree({ root: r.dir, id, git: r.git, carry: takeCarry(s, id) });
    assert.equal(next.mode, 'carried');
    assert.ok(r.git(['merge-base', '--is-ancestor', done, `t/${id}`]).ok);
    assert.ok(r.git(['merge-base', '--is-ancestor', 'develop', `t/${id}`]).ok);
  } finally { r.done(); }
});
