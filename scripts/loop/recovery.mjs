// EZD-2058 (Josh 2026-12-02: "all lanes should be running at all times"). Before this ticket a loop-code merge
// (EZD-1967 self-restart) drained every lane, because a restart threw work away: recovery removed each interrupted
// ticket's worktree and deleted its branch t/<T>, so a Mac restart or a crash lost every running ticket's commits too.
// Now:
// - Recovery keeps an interrupted ticket's work. Uncommitted edits in its worktree become a WIP commit first (after an
//   unfinished merge or rebase is aborted, so no conflict markers are committed). A branch with commits beyond develop
//   is kept and the ticket resumes on it first, with a prompt naming those commits; the interruption is not a failed
//   try (state.json `retries` is not touched) and its claim is taken again from its footprint plus the files it held
//   or changed. A branch with no commits starts fresh, as before.
// - After a loop-code merge, once the dry run passes, the loop stops its running builders and checks at once
//   (stopGroups, synchronously, so no run's end handler can set the ticket aside or delete its branch), writes state
//   and exits 75; the restarted loop resumes them. The STOP file keeps its drain.
// - A footprint that could not be predicted is tried once more with a longer limit before the ticket builds alone,
//   and an alone ticket that keeps other lanes idle is logged once an hour.
// Claims, the drift wait and the recheck after taking in develop are unchanged (Josh 2026-11-17). Node built-ins only.
import { spawnSync } from 'node:child_process';
import { existsSync, realpathSync, renameSync, rmSync, statSync } from 'node:fs';
import path from 'node:path';
import { sendSignal } from './signal-log.mjs';

export const STOP_GRACE_MS = 10000;
export const ALONE_NOTE_MS = 60 * 60000;
// A lock file older than this, after the interrupted run's processes are stopped, is left by the dead run.
export const STALE_LOCK_MS = 30000;
export const wipMessage = (id) => `wip(${id}): uncommitted work kept after the build loop was interrupted`;
export const worktreeOf = (root, id) => path.join(root, '.claude/worktrees', id);
export const branchOf = (id) => `t/${id}`;
const lines = (text) => String(text || '').split('\n').map((l) => l.trim()).filter(Boolean);

// ---------- stopping processes ----------
// Live (non-zombie) processes: [{ pid, pgid, stat, command }]. While the loop stops its children synchronously it
// cannot reap them, so an ended child stays a zombie ("Z"); a zombie is not alive.
export function psList(spawn = spawnSync) {
  const r = spawn('ps', ['-A', '-o', 'pid=,pgid=,stat=,command='], { encoding: 'utf8', timeout: 5000 });
  const out = [];
  for (const l of String(r.stdout || '').split('\n')) {
    const m = /^\s*(\d+)\s+(\d+)\s+(\S+)\s*(.*)$/.exec(l);
    if (m && !m[3].startsWith('Z')) out.push({ pid: Number(m[1]), pgid: Number(m[2]), stat: m[3], command: m[4] });
  }
  return out;
}
// A target is a pid, or a process group as a negative number (the form process.kill and the signal record use).
export function liveTargets(targets, procs) {
  return targets.filter((t) => procs.some((p) => (t < 0 ? p.pgid === -t : p.pid === t)));
}
const sleepSync = (ms) => { spawnSync('sleep', [String(ms / 1000)]); };

// SIGTERM to every target, then SIGKILL to whatever still lives after graceMs. Synchronous on purpose (see the top).
// Every signal is written to the shared signal record first (EZD-1988). Returns { termed, killed }.
export function stopGroups(targets, { by, graceMs = STOP_GRACE_MS, pollMs = 200, list = psList, send = sendSignal, sleep = sleepSync } = {}) {
  const all = [...new Set((targets || []).filter((t) => Number.isInteger(t) && t !== 0))];
  const termed = liveTargets(all, list());
  for (const t of termed) send(t, 'SIGTERM', by);
  let live = termed;
  for (const until = Date.now() + graceMs; live.length && Date.now() < until;) {
    sleep(pollMs);
    live = liveTargets(live, list());
  }
  for (const t of live) send(t, 'SIGKILL', by);
  return { termed, killed: live };
}

// The groups an interrupted run left behind (a detached claude outlives a loop crash): only on the same boot, and only
// a group whose leader is still a claude process, so a pid reused by something else is never signalled.
export function leftoverGroups(run, boot, procs) {
  if (!run || !boot) return [];
  return (run.groups || []).filter((g) => g && g.boot === boot && Number.isInteger(g.pgid) && g.pgid > 1)
    .filter((g) => procs.some((p) => p.pid === g.pgid && p.pgid === g.pgid && /claude/.test(p.command)))
    .map((g) => -g.pgid);
}

// ---------- keeping the work ----------
// EZD-2197: before t/<T> with commits beyond develop is deleted or reset for a new try, its tip is kept under
// refs/kept/<T>/<stamp> and the ref is logged; a merged ticket's kept refs are deleted (its work is on develop).
export const keptPrefix = (id) => `refs/kept/${id}/`;
const stamp = (now) => new Date(now).toISOString().replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
export function keptRefs(git, id) {
  return lines(git(['for-each-ref', '--format=%(refname)', keptPrefix(id)]).out);
}
// Returns the ref written, or null when the branch is gone or has nothing beyond develop.
export function keepTip({ id, git, log = () => {}, now = Date.now(), why = 'before its branch is reset' }) {
  const br = branchOf(id);
  const tip = git(['rev-parse', '-q', '--verify', `refs/heads/${br}^{commit}`]);
  if (!tip.ok || !tip.out) return null;
  const n = lines(git(['rev-list', `develop..${br}`]).out).length;
  if (!n) return null;
  let ref = `${keptPrefix(id)}${stamp(now)}`;
  for (let i = 2; git(['rev-parse', '-q', '--verify', ref]).ok; i++) ref = `${keptPrefix(id)}${stamp(now)}-${i}`;
  if (!git(['update-ref', ref, tip.out]).ok) { log(`KEPT ${id}: could not keep ${br} tip ${tip.out.slice(0, 9)} (${n} commit(s) beyond develop) ${why}`); return null; }
  log(`KEPT ${id}: ${br} tip ${tip.out.slice(0, 9)} (${n} commit(s) beyond develop) kept as ${ref} ${why}`);
  return ref;
}
export function dropKept({ id, git }) {
  const refs = keptRefs(git, id);
  for (const r of refs) git(['update-ref', '-d', r]);
  return refs;
}

// True when git lists wt as one of its worktrees (paths compared after realpath: macOS tmp is /var -> /private/var).
export function isListedWorktree(wt, git) {
  let real;
  try { real = realpathSync(wt); } catch { return false; }
  for (const l of String(git(['worktree', 'list', '--porcelain']).out || '').split('\n')) {
    if (!l.startsWith('worktree ')) continue;
    try { if (realpathSync(l.slice(9).trim()) === real) return true; } catch {}
  }
  return false;
}
// EZD-2197: a folder at .claude/worktrees/<T> that git does not list as a worktree (a stopped container's bind mount
// recreates one after a Mac restart; `git worktree remove --force` leaves it) is moved aside, never deleted, empty or
// not. Returns the new path, null when there was nothing to move, or false when the move failed.
export function clearLeftover({ root, id, git, log = () => {}, now = Date.now() }) {
  const wt = worktreeOf(root, id);
  if (!existsSync(wt)) return null;
  git(['worktree', 'prune']);
  if (isListedWorktree(wt, git) && isOwnWorktree(wt, git)) return null;
  const to = moveAside(wt, now);
  if (to) log(`${id}: ${path.relative(root, wt)} was not a git worktree; moved aside to ${path.relative(root, to)}`);
  else log(`${id}: ${path.relative(root, wt)} is not a git worktree and could not be moved aside`);
  return to || false;
}

// Removes a ticket's worktree and branch (a fresh start), as the loop always has. EZD-2197: a leftover folder is
// moved aside; the branch tip is kept under refs/kept/<T>/ first (keepBranch: the branch itself stays; merged: the
// ticket's kept refs are deleted instead).
export function removeWorktree({ root, id, git, log = () => {}, keepBranch = false, merged = false, now = Date.now() }) {
  const wt = worktreeOf(root, id);
  clearLeftover({ root, id, git, log, now });
  if (existsSync(wt)) git(['worktree', 'remove', '--force', wt]);
  git(['worktree', 'prune']);
  if (existsSync(wt)) clearLeftover({ root, id, git, log, now });
  if (keepBranch) return;
  if (merged) dropKept({ id, git });
  else keepTip({ id, git, log, now, why: 'before its branch is deleted' });
  git(['branch', '-D', branchOf(id)]);
}

// EZD-2197: only a try that lost its merge rounds to a moving develop carries its commits into the next try.
export const carriesCommits = (reason) => /^develop kept moving/.test(String(reason || ''));
// On a requeue: true (and s.carried[id] marked) when this try's commits go to the next try.
export function markCarry(s, id, reason, git, now = Date.now()) {
  if (!carriesCommits(reason) || !git(['log', '--oneline', `develop..${branchOf(id)}`]).out) return false;
  s.carried = { ...(s.carried || {}), [id]: { ts: new Date(now).toISOString(), reason } };
  return true;
}
// On the next start: whether it carries; the mark is used once.
export function takeCarry(s, id) {
  const carry = !!s.carried?.[id];
  if (s.carried) delete s.carried[id];
  return carry;
}

// The worktree a try builds in. carry: t/<T> is kept from the last try, so the try starts from its commits with the
// latest develop merged in (a conflict aborts that merge; the merge rounds take develop in later). Otherwise a fresh
// branch from develop (`-B`, after the old tip is kept). A failed `worktree add` clears the folder and is tried once
// more. Returns { ok, mode: 'carried' | 'fresh', commits, conflict } or { ok: false, error }.
export function startWorktree({ root, id, git, log = () => {}, carry = false, now = Date.now() }) {
  const wt = worktreeOf(root, id);
  const br = branchOf(id);
  if (carry) {
    const rw = resumeWorktree({ root, id, git, log, now });
    if (rw.ok) {
      const m = git(['merge', '-q', '--no-edit', 'develop'], wt);
      let conflict = false;
      if (!m.ok) { git(['merge', '--abort'], wt); conflict = true; }
      const commits = lines(git(['log', '--format=%h %s', 'develop..HEAD'], wt).out);
      return { ok: true, mode: 'carried', commits, conflict };
    }
    log(`${id} could not carry its kept commits (${rw.error}); starting it fresh`);
  }
  removeWorktree({ root, id, git, log, now });
  let add;
  for (let i = 0; i < 2; i++) {
    clearLeftover({ root, id, git, log, now: now + i });
    git(['worktree', 'prune']);
    add = git(['worktree', 'add', '-B', br, wt, 'develop']);
    if (add.ok) return { ok: true, mode: 'fresh', commits: [], conflict: false };
  }
  return { ok: false, error: add.err || add.out || 'git worktree add failed' };
}

// EZD-2197: a failed `worktree add` is not one of the ticket's tries. It goes back in line; after this many in a row
// it is set aside for overwatch (still not a counted try).
export const WORKTREE_FAIL_CAP = 3;
export function worktreeFailed(s, id) {
  s.worktree_fails = { ...(s.worktree_fails || {}), [id]: (s.worktree_fails?.[id] || 0) + 1 };
  return s.worktree_fails[id] >= WORKTREE_FAIL_CAP ? 'aside' : 'requeue';
}
export function worktreeMade(s, id) { if (s.worktree_fails) delete s.worktree_fails[id]; }

// The builder's line for a try that carries the last try's commits.
export function carriedPrompt(id, commits, conflict = false) {
  const shown = commits.slice(0, 20);
  return [
    `The last try of this ticket lost its merge rounds because develop kept moving; its work was not wrong. Its commits are kept on this branch ${branchOf(id)}: ${commits.length} commit(s) beyond develop: ${shown.join('; ')}${commits.length > shown.length ? `; and ${commits.length - shown.length} more` : ''}.`,
    conflict
      ? 'Merging the latest develop into it conflicted, so that merge was not made: run git merge develop, resolve the conflicts and commit first.'
      : 'The latest develop is already merged in.',
    'Continue from there and do not start over: read git log develop..HEAD and the changed files, check the acceptance criteria still hold against the newer develop, commit any fix, and run the check as in step 3.',
  ].join(' ');
}

// True only when wt is itself a git worktree. A folder without its .git link (a cut-short `worktree add`) is not: git
// run in it walks up to the main checkout, where a WIP commit would land on develop.
export function isOwnWorktree(wt, git) {
  if (!existsSync(wt)) return false;
  const r = git(['rev-parse', '--show-toplevel'], wt);
  if (!r.ok || !r.out) return false;
  try { return realpathSync(r.out) === realpathSync(wt); } catch { return false; }
}
// Moves a folder that is not a worktree out of the way, keeping its contents.
export function moveAside(wt, now = Date.now()) {
  const to = `${wt}.orphan-${now}`;
  try { renameSync(wt, to); return to; } catch { return null; }
}

function clearStaleLock(wt, git, now) {
  const r = git(['rev-parse', '--git-path', 'index.lock'], wt);
  if (!r.ok || !r.out) return false;
  const lock = path.isAbsolute(r.out) ? r.out : path.join(wt, r.out);
  try { if (now - statSync(lock).mtimeMs >= STALE_LOCK_MS) { rmSync(lock, { force: true }); return true; } } catch {}
  return false;
}

// Keeps what an interrupted run left in its worktree. Returns { mode: 'resume' | 'fresh', commits, files, wip, aborted }.
// commits: `<short sha> <subject>` lines on t/<T> beyond develop, newest first.
export function recoverOne({ root, id, git, now = Date.now() }) {
  const wt = worktreeOf(root, id);
  const br = branchOf(id);
  let wip = false;
  const aborted = [];
  if (isOwnWorktree(wt, git)) {
    clearStaleLock(wt, git, now);
    if (git(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], wt).ok) { git(['merge', '--abort'], wt); aborted.push('merge'); }
    for (const dir of ['rebase-merge', 'rebase-apply']) {
      const p = git(['rev-parse', '--git-path', dir], wt).out;
      if (p && existsSync(path.isAbsolute(p) ? p : path.join(wt, p))) { git(['rebase', '--abort'], wt); aborted.push('rebase'); break; }
    }
    if (git(['status', '--porcelain'], wt).out) {
      git(['add', '-A'], wt);
      wip = git(['commit', '-q', '--no-verify', '-m', wipMessage(id)], wt).ok;
    }
  }
  const hasBranch = git(['rev-parse', '-q', '--verify', `refs/heads/${br}`]).ok;
  const commits = hasBranch ? lines(git(['log', '--format=%h %s', `develop..${br}`]).out) : [];
  if (!commits.length) { removeWorktree({ root, id, git }); return { mode: 'fresh', commits: [], files: [], wip: false, aborted }; }
  const files = lines(git(['diff', '--name-only', `develop...${br}`]).out);
  return { mode: 'resume', commits, files, wip, aborted };
}

// Recovery at loop start. Every ticket in s.running was interrupted. A known ticket with commits is marked in
// s.interrupted (it resumes first); anything else starts fresh. `claims`: claims.json as it was before the loop clears
// it, so the files a ticket claimed while it built are taken again. A ticket whose failed try was already counted
// (setAside marks `counted` before its assessment) is requeued fresh, as that try's failure decided. s.retries is never
// touched here: an interruption is not a failed try.
export function recoverAll({ s, root, git, log, known, claims = {}, stopLeftovers = () => {}, now = Date.now() }) {
  s.interrupted ||= {};
  for (const [id, run] of Object.entries(s.running || {})) {
    if (!known(id)) { log(`recovering: ${id} was interrupted; it is not a ticket, so it starts fresh`); removeWorktree({ root, id, git, log, now }); continue; }
    try { stopLeftovers(id, run); } catch (e) { log(`recovering: could not stop what ${id} left running: ${e?.message || e}`); }
    // EZD-2197: a try that lost its merge rounds keeps its branch even when a restart cut its assessment short.
    if (run?.counted && run.carry && markCarry(s, id, 'develop kept moving', git, now)) {
      log(`recovering: ${id} was interrupted after its try lost its merge rounds and was counted; its commits are kept for the next try`);
      removeWorktree({ root, id, git, log, now, keepBranch: true });
      delete s.interrupted[id];
      continue;
    }
    if (run?.counted) {
      log(`recovering: ${id} was interrupted after its try had failed and was counted; starting it fresh`);
      removeWorktree({ root, id, git, log, now });
      delete s.interrupted[id];
      continue;
    }
    const r = recoverOne({ root, id, git, now });
    if (r.mode === 'fresh') { log(`recovering: ${id} was interrupted before it made a commit; starting it fresh`); delete s.interrupted[id]; continue; }
    const held = claims[id]?.files || [];
    s.interrupted[id] = { commits: r.commits, files: [...new Set([...held, ...r.files])], wip: r.wip, lane: run?.lane, ts: new Date(now).toISOString() };
    log(`recovering: ${id} was interrupted; its work is kept (${r.commits.length} commit(s) on ${branchOf(id)}${r.wip ? ', uncommitted edits saved as a WIP commit' : ''}${r.aborted.length ? `, unfinished ${r.aborted.join(' and ')} aborted` : ''}); it resumes first`);
  }
  s.running = {};
  return s.interrupted;
}

// The worktree a resumed ticket builds in: its own, when it is still on t/<T>, else a new one on that branch (never
// `-B`, which would reset the branch to develop). Returns { ok, commits } or { ok: false, error }.
export function resumeWorktree({ root, id, git, log = () => {}, now = Date.now() }) {
  const wt = worktreeOf(root, id);
  const br = branchOf(id);
  if (!git(['rev-parse', '-q', '--verify', `refs/heads/${br}`]).ok) return { ok: false, error: `branch ${br} is gone` };
  clearLeftover({ root, id, git, log, now });
  if (existsSync(wt) && git(['rev-parse', '--abbrev-ref', 'HEAD'], wt).out !== br) git(['worktree', 'remove', '--force', wt]);
  if (!existsSync(wt)) {
    git(['worktree', 'prune']);
    const add = git(['worktree', 'add', wt, br]);
    if (!add.ok) return { ok: false, error: add.err || add.out || 'git worktree add failed' };
  }
  const commits = lines(git(['log', '--format=%h %s', 'develop..HEAD'], wt).out);
  if (!commits.length) return { ok: false, error: `${br} has no commits beyond develop` };
  return { ok: true, commits };
}

// The builder's line for a resumed try.
export function interruptedPrompt(id, commits, wip = false) {
  const shown = commits.slice(0, 20);
  return [
    `This ticket was already being built when the build loop was interrupted (a loop restart or a Mac restart). That interruption was not a failed try. The earlier work is kept on this branch ${branchOf(id)}: ${commits.length} commit(s) beyond develop: ${shown.join('; ')}${commits.length > shown.length ? `; and ${commits.length - shown.length} more` : ''}.`,
    wip ? `The newest commit "${wipMessage(id)}" holds edits that were not yet committed when the run stopped; they may be half done.` : '',
    'Continue from there and do not start over: read git log develop..HEAD and the changed files, finish what the acceptance criteria still need, commit, and run the check as in step 3.',
  ].filter(Boolean).join(' ');
}

// Interrupted tickets go to the front of the line, in the order they came.
export function interruptedFirst(list, interrupted = {}) {
  const ids = new Set(Object.keys(interrupted || {}));
  return [...list.filter((t) => ids.has(t.id)), ...list.filter((t) => !ids.has(t.id))];
}
// The files a resumed ticket claims again: its footprint plus what it held or changed before the interruption.
export function resumeFiles(footprintFiles, mark) {
  return [...new Set([...(footprintFiles || []), ...(mark?.files || [])])];
}

// ---------- footprint retry and the alone note ----------
// predict(t, timeoutMin) is the loop's footprint call: { fp } | { limited } | { error }. An error is tried once more
// with retryMin (default twice the first limit); only a second error makes the ticket build alone ({ alone, error }).
export async function predictWithRetry(t, predict, { timeoutMin, retryMin, log = () => {} }) {
  const first = await predict(t, timeoutMin);
  if (!first.error) return first;
  const longer = retryMin || timeoutMin * 2;
  log(`FOOTPRINT ${t.id} failed (${String(first.error).slice(0, 160)}); trying once more with ${longer} min`);
  const second = await predict(t, longer);
  if (!second.error) return second;
  return { alone: true, error: second.error };
}

// One line an hour while a ticket that builds alone keeps lanes idle (the first at once).
export function createAloneNote({ log, everyMs = ALONE_NOTE_MS }) {
  let last = null;
  return (ids, idle, at = Date.now()) => {
    if (!ids.length || idle <= 0) { last = null; return false; }
    if (last != null && at - last < everyMs) return false;
    last = at;
    log(`ALONE ${ids.join(', ')}: its footprint could not be predicted, so it builds alone; ${idle} lane(s) idle until it ends`);
    return true;
  };
}
