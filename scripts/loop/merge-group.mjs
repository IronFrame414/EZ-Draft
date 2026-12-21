// Merge groups (EZD-2207, Josh 2026-12-21). Under the merge turn (EZD-2060, scripts/loop/merge-turn.mjs) every
// reviewed ticket took in develop and ran its own full check one after another, so each merge cost a whole check
// (34 to 48 min overnight on 2026-12-21). Now the ticket holding the turn, when it is about to take in develop and
// re-check, gathers the reviewed tickets waiting for its turn (up to merge_group_max, holder first, then in the order
// they began waiting), builds one combined candidate (develop, then each member's branch in that order), runs ONE full
// check on it, and on a pass lands each member on develop in that order as its own commit with its own message.
// EZD-2209: the first ticket to take in develop holds the turn (takeFirstTurn), gathers again right before its check
// starts (tickets that reached the merge step after its take-in), and when any turn ends the waiting tickets form the
// next group (passTurn), so tickets reviewed close together no longer re-check side by side.
//
// How it is built: in the holder's worktree on a detached HEAD (its branch t/<H> is never moved, so a restart finds
// the holder's own work as before and a dropped group leaves every branch as it was). For each member, in order:
//   - a real conflict with develop alone (git merge-tree, no checkout) needs that member's builder: it leaves the group
//     and waits for its own turn; for the holder this drops the group (it resolves it on today's path);
//   - `git merge <its branch>`; a conflict only in generated files is settled as today (settleGeneratedConflicts);
//     any other conflict is a clash between members and drops the group;
//   - orderMigrations against the combined tree so far (a later member's migrations apply after an earlier one's);
//   - keepDevelopOwned (EZD-2051);
//   - the tree after it is that member's commit on develop.
// Then the database types are regenerated once for the combined tree and committed (equal by construction, as the
// single-ticket path reasons), and put into every member commit from the last member that changed the schema onward,
// so the last commit's tree is exactly the checked tree. A red combined check, a clash or any failure drops the group:
// members go one at a time as today, the holder first, and nothing counts as a failed try. If develop moved during
// the check the holder's merge round is spent (one round for the group) and the group takes develop in again.
// Landing is synchronous from the ancestor test to the last commit: one commit per member is made with commit-tree,
// chained on develop, and develop is fast-forwarded to the last in one step, so the group lands whole or not at all.
//
// Node built-ins only; scripts/loop.mjs passes in git, the check, the types regeneration, the log and the clock.
import { rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { DEVELOP_OWNED, TYPES_FILE, keepDevelopOwned, orderMigrations, settleGeneratedConflicts, touchesSchema } from './merge-files.mjs';

export const DEFAULT_GROUP_MAX = 3;

// merge_group (default on) switches grouping; merge_group_max caps the group (default 3, at least 1).
export const groupOn = (c) => c?.merge_group !== false;
export function groupMax(c) {
  const n = Number(c?.merge_group_max);
  return Number.isInteger(n) && n >= 1 ? n : DEFAULT_GROUP_MAX;
}

const lines = (t) => String(t || '').split('\n').map((l) => l.trim()).filter(Boolean);
const generated = (f) => f === TYPES_FILE || DEVELOP_OWNED.includes(f);

// The tickets waiting for a merge turn, in memory (they are coroutines of one loop process). A ticket enters when it
// starts waiting for a holder, with what the holder needs to land it (branch, message, lane, kind). `busy` is set while
// a holder has taken it into a group (it keeps waiting); `merged` once the group has landed it.
export function createBoard() {
  let seq = 0;
  const waiting = new Map();
  return {
    wait(id, holder, info = {}) {
      const e = waiting.get(id);
      if (e) { if (!e.busy) e.holder = holder; return e; }
      const n = { id, seq: ++seq, holder, busy: false, merged: null, solo: '', ...info };
      waiting.set(id, n);
      return n;
    },
    get: (id) => waiting.get(id) || null,
    leave(id) { const e = waiting.get(id) || null; waiting.delete(id); return e; },
    busy: (id) => !!waiting.get(id)?.busy,
    merged: (id) => !!waiting.get(id)?.merged,
    // The tickets waiting for `holder`'s turn that a group may take, in the order they began waiting: not merged, not
    // in another holder's group now (busy), and not dropped from a group during this wait (solo: they go one at a time).
    waitersFor: (holder) => [...waiting.values()].filter((e) => e.holder === holder && e.id !== holder && !e.merged && !e.busy && !e.solo).sort((a, b) => a.seq - b.seq),
  };
}

// The group for a holder about to take in develop: [holder, ...waiters in wait order], capped. null when grouping is
// off or no one waits (a group of one is today's path).
export function formGroup(c, holder, waiters) {
  if (!groupOn(c)) return null;
  const ids = [holder, ...waiters.map((w) => w.id).filter((id) => id !== holder)].slice(0, groupMax(c));
  return ids.length >= 2 ? ids : null;
}

// When a holder's turn ends and reviewed tickets wait for it, the turn passes to the oldest of them, so it gathers the
// others at its take-in of develop instead of all of them re-checking alone. Returns the new holder or ''. With
// grouping off (or a cap of one), or no one waiting, nothing changes (the turn ends as today).
// EZD-2209: also with one ticket waiting, and whatever ended the turn (merge, requeue, set-aside, time limit); before,
// only a merge with two or more waiting handed it on.
export function handOn(s, c, waiters, { now = Date.now() } = {}) {
  if (!groupOn(c) || groupMax(c) < 2 || !waiters.length || s.merge_turn?.ticket) return '';
  const next = waiters.find((w) => s.running?.[w.id]);
  if (!next) return '';
  s.running[next.id].merge_turn_taken = true;
  s.merge_turn = { ticket: next.id, since: new Date(now).toISOString().replace(/\.\d+Z$/, 'Z'), round: 0, held: [], handed: true };
  return next.id;
}

// EZD-2209: after a turn ended (endTurn) for `ended`, the tickets waiting for it form the next group: handOn gives the
// oldest the turn and the others now wait for it. Returns { next, waiters } (next '' when the turn simply ended).
export function passTurn(s, c, board, ended, opts = {}) {
  const waiters = board.waitersFor(ended);
  const next = handOn(s, c, waiters, opts);
  if (next) for (const w of waiters) w.holder = next;
  return { next, waiters };
}

// A tree with one file set to a blob (or removed when blob is empty), through a temporary index. Synchronous.
function treeWith(git, wt, tree, file, blob, mode = '100644') {
  const idx = path.join(os.tmpdir(), `ezd-merge-group-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2)}.index`);
  const env = { ...process.env, GIT_INDEX_FILE: idx };
  try {
    if (!git(['read-tree', tree], wt, { env }).ok) return '';
    const u = blob ? git(['update-index', '--add', '--cacheinfo', `${mode},${blob},${file}`], wt, { env }) : git(['update-index', '--force-remove', '--', file], wt, { env });
    if (!u.ok) return '';
    const w = git(['write-tree'], wt, { env });
    return w.ok ? w.out : '';
  } finally { rmSync(idx, { force: true }); }
}

const headTree = (git, wt) => git(['rev-parse', 'HEAD^{tree}'], wt).out;

// Builds the combined candidate in wt (the holder's worktree) on a detached HEAD. members: [{ id, branch }], holder
// first. Synchronous. Returns { ok, steps: [{ id, tree, schema, renames, restored }], left: [{ id, reason }], base }
// or { ok: false, reason }. The worktree is left detached; restore() puts it back on the holder's branch.
export function buildCandidate({ git, wt, members }) {
  const base = git(['rev-parse', 'develop'], wt).out;
  if (!base) return { ok: false, reason: 'develop could not be read' };
  if (git(['status', '--porcelain', '--untracked-files=no'], wt).out) return { ok: false, reason: `${members[0].id}'s worktree has uncommitted changes` };
  const co = git(['checkout', '-q', '--detach', base], wt);
  if (!co.ok) return { ok: false, reason: `could not start the combined candidate (${lines(co.err || co.out)[0] || 'git checkout failed'})` };
  const steps = [];
  const left = [];
  let prev = base;
  for (const [i, m] of members.entries()) {
    // A real conflict with develop alone needs the member's own builder.
    const mt = git(['merge-tree', '--write-tree', '--name-only', '--no-messages', 'develop', m.branch], wt);
    if (!mt.ok) {
      const files = lines(mt.out).slice(1);
      const real = files.filter((f) => !generated(f));
      if (real.length || !files.length) {
        const why = real.length ? `conflicts with develop in ${real.slice(0, 5).join(', ')}` : `could not be merged with develop (${lines(mt.err)[0] || 'git merge-tree failed'})`;
        if (i === 0) return { ok: false, reason: `${m.id} ${why}; its builder resolves it on its own` };
        left.push({ id: m.id, reason: `${why}; its builder resolves it on its own turn` });
        continue;
      }
    }
    const mg = git(['merge', '-q', '--no-edit', m.branch], wt);
    if (!mg.ok) {
      const conflicted = lines(git(['diff', '--name-only', '--diff-filter=U'], wt).out);
      const rest = conflicted.length ? settleGeneratedConflicts(conflicted, git, wt) : ['(merge failed)'];
      if (rest.length) {
        git(['merge', '--abort'], wt);
        return { ok: false, reason: `${m.id} clashes with ${steps.map((st) => st.id).join(', ')} in ${rest.slice(0, 5).join(', ')}` };
      }
      const cm = git(['commit', '-q', '--no-edit'], wt);
      if (!cm.ok) { git(['merge', '--abort'], wt); return { ok: false, reason: `${m.id} merge commit failed (${lines(cm.err || cm.out)[0] || ''})` }; }
    }
    const om = orderMigrations(git, wt, m.id, { base: prev });
    if (!om.ok) return { ok: false, reason: `renaming ${m.id}'s migrations failed (${om.error})` };
    const ko = keepDevelopOwned(git, wt, m.id);
    if (!ko.ok) return { ok: false, reason: `keeping develop's ${DEVELOP_OWNED.join(', ')} for ${m.id} failed (${ko.error})` };
    const changed = lines(git(['diff', '--name-only', prev, 'HEAD'], wt).out);
    if (!changed.length) { left.push({ id: m.id, reason: 'changes nothing beyond the group so far' }); prev = git(['rev-parse', 'HEAD'], wt).out; continue; }
    steps.push({ id: m.id, tree: headTree(git, wt), schema: touchesSchema(changed), renames: om.renames, restored: ko.restored });
    prev = git(['rev-parse', 'HEAD'], wt).out;
  }
  if (steps.length < 2) return { ok: false, reason: 'fewer than two members are left', left };
  if (steps[0].id !== members[0].id) return { ok: false, reason: `${members[0].id} is not in its own group`, left };
  return { ok: true, steps, left, base };
}

// After the types were regenerated in wt (or not, when no member changed the schema): commits them and sets every
// member's tree from the last schema member onward to carry them, so the last tree is the checked tree. Synchronous.
export function settleTypes({ git, wt, steps, label }) {
  if (git(['status', '--porcelain', '--', TYPES_FILE], wt).out) {
    const cm = git(['commit', '-q', '-m', `chore(${label}): ${TYPES_FILE} regenerated once for the merge group`, '--', TYPES_FILE], wt);
    if (!cm.ok) return { ok: false, reason: `committing the regenerated types failed (${lines(cm.err || cm.out)[0] || ''})` };
  }
  const j = steps.map((st) => st.schema).lastIndexOf(true);
  if (j >= 0) {
    const ls = lines(git(['ls-tree', 'HEAD', '--', TYPES_FILE], wt).out)[0] || '';
    const [mode, , blob] = ls.split(/\s+/);
    for (let k = j; k < steps.length; k++) {
      const t = k === steps.length - 1 ? headTree(git, wt) : treeWith(git, wt, steps[k].tree, TYPES_FILE, blob || '', mode || '100644');
      if (!t) return { ok: false, reason: `could not set the regenerated types in ${steps[k].id}'s commit` };
      steps[k].tree = t;
    }
  }
  // The last member's commit is the checked tree, by construction; anything else is not landed.
  if (steps.at(-1).tree !== headTree(git, wt)) return { ok: false, reason: 'the last member commit would not equal the combined candidate' };
  return { ok: true };
}

// Lands the checked group on develop in the main checkout. Synchronous from the ancestor test to the fast-forward.
// ready() is the loop's pre-squash test (on develop, nothing staged): '' or the reason not to merge.
// messages: { [id]: commit message }. Returns { ok, commits: [{ id, sha }] } or { moved: true } or { ok: false, reason }.
export function landGroup({ git, wt, root, steps, messages, ready = () => '' }) {
  if (!git(['merge-base', '--is-ancestor', 'develop', 'HEAD'], wt).ok) return { ok: false, moved: true };
  const why = ready();
  if (why) return { ok: false, reason: why };
  let parent = git(['rev-parse', 'develop'], root).out;
  const made = [];
  for (const st of steps) {
    const c = git(['commit-tree', st.tree, '-p', parent, '-m', messages[st.id] || `feat(${st.id}): merged in a merge group`], root);
    if (!c.ok || !c.out) return { ok: false, reason: `commit for ${st.id} could not be made (${lines(c.err)[0] || ''})` };
    parent = c.out;
    made.push({ id: st.id, full: c.out });
  }
  const ff = git(['merge', '--ff-only', '-q', parent], root);
  if (!ff.ok) return { ok: false, reason: `develop could not take the group (${lines(ff.err || ff.out)[0] || 'git merge --ff-only failed'})` };
  return { ok: true, commits: made.map((m) => ({ id: m.id, sha: git(['rev-parse', '--short', m.full], root).out })) };
}

// Puts the holder's worktree back on its own branch after a group (whatever happened).
export function restore({ git, wt, branch }) {
  if (git(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], wt).ok) git(['merge', '--abort'], wt);
  const co = git(['checkout', '-q', branch], wt);
  if (!co.ok) git(['checkout', '-q', '-f', branch], wt);
  return git(['rev-parse', '--abbrev-ref', 'HEAD'], wt).out === branch;
}

// One group attempt by the holder. ids: formGroup's list; board entries carry each waiter's { branch, message }.
// regen(): async, regenerates the types in wt ({ ok, step, out }); check(): async, the full check in wt ({ pass,
// summary }); onLanded(commits, steps): synchronous, the loop's merge records, called right after the fast-forward.
// Returns { result: 'merged' | 'moved' | 'fallback', reason?, commits? }. Members not merged are released (busy off).
export async function runGroup({ git, wt, root, holder, ids, board, regen, check, ready, onLanded = () => {}, log = () => {}, now = Date.now }) {
  const label = `MERGE GROUP of ${holder.id}`;
  const entries = ids.slice(1).map((id) => board.get(id)).filter(Boolean);
  for (const e of entries) e.busy = true;
  const release = () => { for (const e of entries) if (!e.merged) e.busy = false; };
  const drop = (reason) => { for (const e of entries) if (!e.merged) e.solo ||= reason; log(`${label} dropped: ${reason}; the members merge one at a time, ${holder.id} first`); return { result: 'fallback', reason }; };
  log(`${label}: ${ids.join(', ')} (holder first, then in the order they began waiting)`);
  let restored = null;
  try {
    const members = [{ id: holder.id, branch: holder.branch }, ...entries.map((e) => ({ id: e.id, branch: e.branch }))];
    const b = buildCandidate({ git, wt, members });
    for (const l of b.left || []) { log(`${label}: ${l.id} leaves the group (${l.reason})`); const e = board.get(l.id); if (e) { e.busy = false; e.solo = l.reason; } }
    if (!b.ok) return drop(b.reason);
    for (const st of b.steps) if (st.renames.length) log(`${label}: ${st.id} migrations renamed to apply after the group's newest: ${st.renames.map((r) => `${path.basename(r.from)} -> ${path.basename(r.to)}`).join(', ')}`);
    if (b.steps.some((st) => st.schema)) {
      const rg = await regen();
      if (!rg.ok) return drop(`regenerating ${TYPES_FILE} for the combined tree failed (${rg.step})`);
    }
    const ty = settleTypes({ git, wt, steps: b.steps, label: holder.id });
    if (!ty.ok) return drop(ty.reason);
    const checked = headTree(git, wt);
    const t0 = now();
    const ck = await check();
    const secs = Math.round((now() - t0) / 1000);
    log(`${label}: combined check ${ck.pass ? 'pass' : 'red'} in ${secs}s (${b.steps.map((st) => st.id).join(', ')})${ck.pass ? '' : `\n  detail: ${ck.summary || ''}`}`);
    if (!ck.pass) return drop('the combined check was red (not counted as a failed try for anyone)');
    if (headTree(git, wt) !== checked) return drop('the combined candidate changed during its check');
    const messages = Object.fromEntries([[holder.id, holder.message], ...entries.map((e) => [e.id, e.message])]);
    // From the ancestor test to the last record: synchronous.
    const l = landGroup({ git, wt, root, steps: b.steps, messages, ready });
    if (l.moved) { log(`${label}: develop moved during the combined check; the group takes develop in again (one merge round for the group)`); return { result: 'moved' }; }
    if (!l.ok) return drop(l.reason);
    for (const c of l.commits) { const e = board.get(c.id); if (e) e.merged = { sha: c.sha }; }
    restored = restore({ git, wt, branch: holder.branch });
    onLanded(l.commits, b.steps);
    return { result: 'merged', commits: l.commits, checked };
  } finally {
    release();
    if (restored === null) restore({ git, wt, branch: holder.branch });
  }
}
