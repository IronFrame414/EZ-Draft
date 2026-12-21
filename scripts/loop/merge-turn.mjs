// Merge turn (EZD-2060, overwatch 2026-12-02). With four lanes merging, a ticket whose full re-check takes longer than
// the gap between other merges lost every merge round ('develop kept moving') and a whole try with it. A ticket that
// has lost one merge round (develop moved during its re-check) takes the merge turn (EZD-2209: and so does the first
// ticket to take in develop while no ticket holds it, takeFirstTurn): one ticket at a time, kept in
// state.json as `merge_turn`. While it holds the turn, every other ticket that reaches the merge step waits before
// taking in develop (logged once, "<T> waits for <H>'s merge turn"); the wait is not a merge round and not a failure.
// The loop's own vault commits on develop (Attempt notes, aside and merged records, the assumptions index, tickets.json
// edits) made for another ticket during the turn are held back, unstaged, and committed when the turn ends, so they
// never cost the holder a round. The turn ends when the holder merges, is requeued or set aside (it leaves `running`),
// or after merge_turn_max_min minutes. The holder still takes in develop and re-runs the full check every round; claims,
// the drift wait, merge_rounds and the STOP drain are unchanged. Node built-ins only; scripts/loop.mjs passes in git,
// sleep, the clock and the log.
import { existsSync } from 'node:fs';
import path from 'node:path';

export const DEFAULT_TURN_MAX_MIN = 60;
const POLL_MS = 60000;

const nowMs = (now) => (typeof now === 'function' ? now() : now ?? Date.now());
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');
const maxOf = (maxMin) => (Number(maxMin) > 0 ? Number(maxMin) : DEFAULT_TURN_MAX_MIN);

// The turn record, or null when no ticket holds it. Does not end anything.
export const turnOf = (s) => (s?.merge_turn?.ticket ? s.merge_turn : null);

// Why the current turn should end now, or '' while it stands: the holder left `running` (merged, requeued, set aside,
// stopped for a restart) or it has held the turn for maxMin minutes.
export function turnEnd(s, { now, maxMin } = {}) {
  const t = turnOf(s);
  if (!t) return '';
  if (!s.running?.[t.ticket]) return 'no longer running';
  if (nowMs(now) - Date.parse(t.since) >= maxOf(maxMin) * 60000) return `timed out after ${maxOf(maxMin)} min`;
  return '';
}

// The ticket a lost round makes take the turn. round: the merge round about to take in develop (0 is the first take-in,
// not a lost round). A ticket takes the turn once per try (running[id].merge_turn_taken), and only while it is free.
// Returns true when id took it now.
export function takeTurn(s, id, round, { now } = {}) {
  if (round < 1) return false;
  return take(s, id, round, nowMs(now));
}

// EZD-2209: the ticket about to take in develop for the first time (round 0) takes the turn when no ticket holds it,
// so at most one merge re-check runs at a time and tickets reaching the merge step meanwhile wait for it (and join
// its merge group). Before, only a lost round took the turn, and two tickets reviewed close together each ran a full
// re-check side by side. Once per try, as takeTurn. Returns true when id took it now.
export function takeFirstTurn(s, id, { now } = {}) {
  return take(s, id, 0, nowMs(now), { first: true });
}

function take(s, id, round, ms, extra = {}) {
  if (turnOf(s)) return false;
  const run = s.running?.[id];
  if (!run || run.merge_turn_taken) return false;
  run.merge_turn_taken = true;
  s.merge_turn = { ticket: id, since: iso(ms), round, held: [], ...extra };
  return true;
}

// Ends the turn (whoever holds it) and returns { ticket, held } for the caller to flush, or null when none was held.
export function endTurn(s) {
  const t = turnOf(s);
  if (!t) return null;
  delete s.merge_turn;
  return { ticket: t.ticket, held: t.held || [] };
}

// The holder another ticket must wait for, or null. A turn that should end is not waited on.
export function waitsFor(s, id, opts = {}) {
  const t = turnOf(s);
  if (!t || t.ticket === id || turnEnd(s, opts)) return null;
  return t.ticket;
}

// A ticket at the merge step: waits while another ticket holds the turn. Logs once per wait. Ends an expired or
// abandoned turn itself (through finish, which flushes the held commits). Returns the holder it waited for, or null.
// Never touches the caller's round count.
// EZD-2207 (scripts/loop/merge-group.mjs): onWait(holder) is called each time the ticket starts waiting for a holder;
// while hold() is true (the holder has taken it into a merge group) it keeps waiting even after the turn ends; once
// done() is true (the group merged it) it returns at once. Without them it behaves as before.
export async function awaitTurn(s, id, { now, maxMin, sleep, log = () => {}, finish = () => {}, pollMs = POLL_MS, onWait = () => {}, hold = () => false, done = () => false } = {}) {
  let waited = null;
  for (;;) {
    if (done()) return waited;
    const why = turnEnd(s, { now, maxMin });
    if (why) finish(why);
    const h = waitsFor(s, id, { now, maxMin });
    if (!h && !hold()) return waited;
    if (h && h !== waited) { log(`${id} waits for ${h}'s merge turn`); waited = h; onWait(h); }
    await sleep(pollMs);
  }
}

// The message (-m) and the paths after `--` of a git commit's args.
export function commitParts(args) {
  const m = args.indexOf('-m');
  const dd = args.indexOf('--');
  return { msg: m >= 0 ? args[m + 1] : '', files: dd >= 0 ? args.slice(dd + 1) : [] };
}

// A git(args, cwd) for one of the loop's own vault commits on develop, made on behalf of `owner`. While another ticket
// holds the turn, `add` is a no-op (nothing is left staged for the holder's squash) and `commit` is recorded in the
// turn's held list instead of run; onHold(item) is called for each. Otherwise it is git itself. The holder's own
// commits (and every commit when no turn is held) run at once.
export function vaultGit(s, git, owner, { onHold = () => {} } = {}) {
  return (args, cwd) => {
    if (!holding(s, owner) || !['add', 'commit'].includes(args[0])) return git(args, cwd);
    if (args[0] === 'add') return { ok: true, out: '', err: '' };
    const { msg, files } = commitParts(args);
    holdCommit(s, owner, msg, files, onHold);
    return { ok: true, out: '', err: '', held: true };
  };
}
// True while a ticket other than owner holds the turn: owner's vault commits wait.
export const holding = (s, owner) => { const t = turnOf(s); return !!t && t.ticket !== owner; };
// Records one held commit in the turn (call only while holding). onHold(item, holder) is told about it.
export function holdCommit(s, owner, msg, files, onHold = () => {}) {
  const t = turnOf(s);
  const item = { msg, files: [...files], owner: owner || '', ts: iso(Date.now()) };
  t.held = [...(t.held || []), item];
  onHold(item, t.ticket);
  return item;
}

// Commits the held items in order on the main checkout's develop, each by pathspec with its own message. An item whose
// files no longer differ (state.json repeats) is skipped. Returns { committed, skipped, failed: [{ msg, err }] }.
export function flushHeld(held, { git, root }) {
  const r = { committed: 0, skipped: 0, failed: [] };
  for (const h of held || []) {
    const files = (h.files || []).filter((f) => existsSync(path.join(root, f)) || git(['ls-files', '--error-unmatch', '--', f], root).ok);
    if (!files.length) { r.skipped++; continue; }
    git(['add', '--', ...files], root);
    if (git(['diff', '--cached', '--quiet', '--', ...files], root).ok) { r.skipped++; continue; }
    const cm = git(['commit', '-q', '-m', h.msg || 'docs(build): held loop commit', '--', ...files], root);
    if (cm.ok) r.committed++;
    else { git(['reset', '-q', '--', ...files], root); r.failed.push({ msg: h.msg, err: String(cm.err || cm.out || '').slice(0, 200) }); }
  }
  return r;
}

// True while a held commit carries the ticket's plan (its Attempt note): the note is only in the main checkout, not on
// develop, so a retry cut from develop would not see it. The loop starts that ticket only after the turn ends.
export const planHeldFor = (s, id) => (turnOf(s)?.held || []).some((h) => (h.files || []).includes(`vault/plans/${id}.md`));

// True while a ticket holds the turn: the loop's advisory check waits. A fix ticket it queued would be committed only
// at the end of the turn but would start at once, cut from a develop without its ticket record and AC rows.
export const advisoryWaits = (s) => !!turnOf(s);
