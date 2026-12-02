// Failed tries (EZD-2056, Josh 2026-12-01, overwatch rules 4 to 6). A ticket that does not finish is assessed each time
// it fails: one read-only claude run (retry_model) reads the try's check-failures.log, the loop.log lines and the
// reason and detail (the review findings for a review failure), and a dated "## Attempt N (<date>, <model>)" section is
// appended to vault/plans/<T>.md and committed on develop (that file only). Tries 2 and 3 build with retry_model
// (Fable) and their builder is pointed at the Attempt sections. A ticket is set aside only when the assessment says it
// needs a fact nobody in the repo can supply or a design decision only Josh can make, or after its third failed try
// (then for overwatch, not Josh). A failure that names another ticket as needed first requeues and waits for it.
// scripts/loop.mjs does the claude run and the logging through the functions passed in. Node built-ins only.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { failingTests, oneLine } from './failure-lines.mjs';

export const MAX_TRIES = 3;
export const DEFAULT_RETRY_MODEL = 'claude-fable-5-2';
export const OVERWATCH_MARK = 'for overwatch: fix the blocker and retry';
export const JOSH_MARK = 'needs Josh';

// The number of this try: failed tries so far (state.json `retries`) plus one.
export const tryNumber = (retries, id) => (Number(retries?.[id]) || 0) + 1;

// Try 1: builder_model (a fix ticket keeps fix_model). Try 2 and every later try (a --retry after a set-aside starts
// try 4): retry_model, for the builder run and its fix rounds.
export function tryModel(tryN, c = {}, isFix = false) {
  if (tryN >= 2) return c.retry_model || DEFAULT_RETRY_MODEL;
  return isFix ? (c.fix_model || c.builder_model) : c.builder_model;
}
// The model of a fix round: fix_model on try 1 (Josh 2026-11-20), retry_model on later tries.
export function fixRoundModel(tryN, c = {}) {
  return tryN >= 2 ? (c.retry_model || DEFAULT_RETRY_MODEL) : (c.fix_model || c.builder_model);
}
// "try 2 of 3, claude-fable-5-2"; past the third try (a --retry of a set-aside ticket): "try 4 (retried), <model>".
export function tryLabel(tryN, model) {
  return tryN <= MAX_TRIES ? `try ${tryN} of ${MAX_TRIES}, ${model}` : `try ${tryN} (retried), ${model}`;
}

// What happens after a failed try. needsJosh: the assessment's answer. depsAdded: ticket ids just added to depends_on.
//   aside-josh: the ticket needs a fact or a design decision only Josh has (at any try);
//   requeue: it names another ticket as needed first (it waits for it, as before), or it has tries left;
//   aside-overwatch: its third (or later) try failed with no such need.
export function decide({ tryN, needsJosh = false, depsAdded = 0 }) {
  if (needsJosh) return 'aside-josh';
  if (depsAdded > 0) return 'requeue';
  return tryN >= MAX_TRIES ? 'aside-overwatch' : 'requeue';
}

// The number of the next Attempt section: past the highest "## Attempt N" heading already in the plan (overwatch
// wrote some by hand) and never below the try number.
export function nextAttemptNumber(planText, tryN = 1) {
  let max = 0;
  for (const m of String(planText || '').matchAll(/^## Attempt (\d+)\b/gm)) max = Math.max(max, Number(m[1]));
  return Math.max(max + 1, tryN);
}
export const hasAttempts = (planText) => /^## Attempt \d+\b/m.test(String(planText || ''));

// Other tickets a test also failed on, from loop.log. A `  detail:` line belongs to the ticket named on the line before
// it, so each line is credited to the last ticket id seen on a timestamped line.
export function testsElsewhere(logText, tests, selfId) {
  const files = [...new Set((tests || []).map((x) => String(x).split(/[\s:]/)[0]).filter(Boolean))];
  const out = {};
  if (!files.length) return out;
  let current = null;
  for (const line of String(logText || '').split('\n')) {
    if (/^\[/.test(line)) current = (line.match(/EZD-[0-9]+[a-z]?(?![0-9A-Za-z])/) || [])[0] || null;
    if (!current || current === selfId) continue;
    for (const f of files) if (line.includes(f)) (out[f] ||= new Set()).add(current);
  }
  return Object.fromEntries(Object.entries(out).map(([f, s]) => [f, [...s].sort()]));
}

// The loop.log lines about one ticket (its own lines and the detail lines under them), last `max` lines.
export function ticketLogLines(logText, id, max = 40) {
  const keep = [];
  let mine = false;
  for (const line of String(logText || '').split('\n')) {
    if (/^\[/.test(line)) mine = new RegExp(`${id}(?![0-9A-Za-z])`).test(line);
    if (mine && line.trim()) keep.push(line);
  }
  return keep.slice(-max);
}

export function assessmentPrompt({ t, tryN, model, reason, line = '', detail, failures, logLines, elsewhere, nextModel }) {
  const other = Object.entries(elsewhere || {}).map(([f, ids]) => `${f}: also failed on ${ids.join(', ')}`);
  return [
    `Ticket ${t.id} (${t.title}) failed its build try ${tryN} (${model}) in the build loop. Assess why, for the next builder. You are read-only: read the code and files you need, do not edit anything.`,
    `The next try builds with ${nextModel} and reads your notes first. Josh's rule: a ticket is set aside only for a fact nobody in the repo can supply or a design decision only Josh can make; a failure in the ticket's own code, an unrelated or flaky test, machine load or anything an agent can fix or work around is retried.`,
    '', `Reason: ${reason}`,
    line ? `loop.log detail of this failure: ${line}` : '',
    detail ? `Detail (the check output, or the review findings):\n${String(detail).slice(-4000)}` : '',
    failures ? `check-failures.log of this try:\n${String(failures).slice(-5000)}` : 'No check-failures.log from this try.',
    logLines?.length ? `loop.log lines for ${t.id}:\n${logLines.join('\n')}` : '',
    other.length ? `The same failing tests on other tickets (loop.log):\n${other.join('\n')}` : 'No other ticket failed on the same tests in loop.log.',
    '', 'Ticket record:', JSON.stringify(t, null, 1),
    '', 'Answer: what failed; whether the cause was this ticket\'s own code, or an unrelated or flaky test (name the test and the other tickets it failed on); what the next builder should do differently. Also answer: does the ticket need a fact nobody in the repo can supply, or a design decision only Josh can make? Answer yes only then.',
    'Your last line must be exactly one JSON object and nothing after it:',
    '{"what_failed":"one or two lines","cause":"own code" or "unrelated or flaky test" or "machine load" or "other","cause_detail":"one or two lines, naming the test and other tickets when unrelated","next":"what the next builder should do differently","needs_josh":false,"needs_josh_why":""}',
  ].filter(Boolean).join('\n');
}

export function parseAssessment(text) {
  const s = String(text || '');
  const idx = s.lastIndexOf('{"what_failed"');
  const cands = [];
  if (idx >= 0) cands.push(s.slice(idx));
  const m = [...s.matchAll(/\{[^{}]*"what_failed"[\s\S]*\}\s*$/gm)].pop();
  if (m) cands.push(m[0]);
  for (const c of cands) {
    try {
      const v = JSON.parse(c.trim());
      if (v && typeof v.what_failed === 'string') return { what_failed: v.what_failed, cause: String(v.cause || ''), cause_detail: String(v.cause_detail || ''), next: String(v.next || ''), needs_josh: v.needs_josh === true, needs_josh_why: String(v.needs_josh_why || '') };
    } catch {}
  }
  return null;
}

const flat = (x) => oneLine(x, 600);
// The Attempt section. a: a parsed assessment, or null for the fallback (then `why` says why it was not assessed).
export function attemptSection({ n, date, model, tryN, reason, detail, a, why, elsewhere, nextModel }) {
  const other = Object.entries(elsewhere || {}).map(([f, ids]) => `${f} also failed on ${ids.join(', ')}`);
  const head = `## Attempt ${n} (${date}, ${model})`;
  const lines = [head, `- Try: ${tryLabel(tryN, model)}. Written by the build loop.`];
  if (a) {
    lines.push(`- What failed: ${flat(a.what_failed || reason)}`);
    lines.push(`- Cause: ${flat([a.cause, a.cause_detail].filter(Boolean).join(': ') || 'not stated')}${other.length ? ` (loop.log: ${other.join('; ')})` : ''}`);
    lines.push(`- Next try: ${flat(a.next || 'not stated')}`);
    lines.push(`- Needs Josh: ${a.needs_josh ? `yes: ${flat(a.needs_josh_why || 'not stated')}` : 'no'}`);
  } else {
    lines.push(`- What failed: ${flat(reason)}${detail ? `: ${flat(detail)}` : ''}`);
    lines.push(`- Cause: not assessed (${flat(why || 'assessment failed')}).${other.length ? ` The same test failed on other tickets, so it may be unrelated or flaky: ${other.join('; ')}.` : ''}`);
    lines.push(`- Next try: read the reason and detail above, find the cause first, and fix it in the ticket's code${other.length ? ' (or work around the flaky test without weakening it)' : ''}.`);
    lines.push('- Needs Josh: not assessed');
  }
  if (nextModel) lines.push(`- Model for the next try: ${nextModel}.`);
  return lines.join('\n') + '\n';
}

// Appends the section to vault/plans/<id>.md (created with a title line if missing) and commits that file only, on
// the main checkout's develop. git(args) runs git in root and returns { ok, out, err }. Synchronous from the write to
// the commit, so no other lane's merge sees the file staged. Returns { file, committed, error }.
export function recordAttempt({ root, t, section, git }) {
  const rel = `vault/plans/${t.id}.md`;
  const f = path.join(root, rel);
  if (existsSync(f)) {
    const cur = readFileSync(f, 'utf8');
    appendFileSync(f, `${cur.endsWith('\n') ? '' : '\n'}\n${section}`);
  } else {
    mkdirSync(path.dirname(f), { recursive: true });
    writeFileSync(f, `# ${t.id} · ${t.title}\n\n${section}`);
  }
  const head = git(['rev-parse', '--abbrev-ref', 'HEAD']);
  if (!head.ok || head.out.trim() !== 'develop') return { file: rel, committed: false, error: `main checkout is on ${head.out.trim() || 'unknown'}, not develop` };
  git(['add', '--', rel]);
  const n = (section.match(/^## Attempt (\d+)/) || [])[1] || '?';
  const cm = git(['commit', '-q', '-m', `docs(plans): ${t.id} attempt ${n} note (build loop assessment)`, '--', rel]);
  if (!cm.ok) { git(['reset', '-q', '--', rel]); return { file: rel, committed: false, error: (cm.err || cm.out || '').slice(0, 200) }; }
  return { file: rel, committed: true };
}

const readSafe = (f) => { try { return readFileSync(f, 'utf8'); } catch { return ''; } };

// The whole assessment of one failed try. runClaude({ cwd, prompt, model, timeoutMin }) resolves to the loop's run
// result ({ res, limited, timedOut, code }). A run that fails, times out or gives no parseable answer falls back to a
// note built from the reason and detail, and a line is logged; it never throws.
// Returns { n, a, needsJosh, why, committed, file, error, fallback }.
// line: the red check's one-line summary when this try ended on a red check, else ''. check-failures.log is read only
// then: after a later green check it is an older run's file, not this try's failure.
export async function assessFailure({ root, t, wt, tryN, model, nextModel, reason, detail, line = '', runClaude, git, log = () => {}, date, timeoutMin = 15, logPath }) {
  const failures = wt && line ? readSafe(path.join(wt, 'check-failures.log')) : '';
  const logText = readSafe(logPath || path.join(root, 'vault/build/loop.log'));
  const tests = failingTests(`${failures}\n${detail || ''}`, wt || '');
  const elsewhere = testsElsewhere(logText, tests, t.id);
  let a = null; let why = '';
  try {
    const r = await runClaude({ cwd: wt && existsSync(wt) ? wt : root, prompt: assessmentPrompt({ t, tryN, model, reason, line, detail, failures, logLines: ticketLogLines(logText, t.id), elsewhere, nextModel }), model: nextModel, timeoutMin });
    a = r?.res && !r.res.is_error ? parseAssessment(r.res.result) : null;
    if (!a) why = r?.limited ? 'usage limit' : r?.timedOut ? `timed out after ${timeoutMin} min` : !r?.res ? 'no result' : r.res.is_error ? 'run error' : 'no answer in the expected form';
  } catch (e) { why = `error: ${String(e?.message || e).slice(0, 160)}`; }
  if (!a) log(`${t.id} assessment failed (${why}); writing the Attempt note from the reason and detail`);
  const planText = readSafe(path.join(root, 'vault/plans', `${t.id}.md`));
  const n = nextAttemptNumber(planText, tryN);
  const section = attemptSection({ n, date, model, tryN, reason, detail: line || detail, a, why, elsewhere, nextModel });
  let rec;
  try { rec = recordAttempt({ root, t, section, git }); } catch (e) { rec = { file: `vault/plans/${t.id}.md`, committed: false, error: String(e?.message || e).slice(0, 200) }; }
  return { n, a, needsJosh: !!a?.needs_josh, why: a?.needs_josh ? a.needs_josh_why : '', fallback: !a, ...rec };
}

// The builder prompt line of a retried try: points the builder at the Attempt notes.
export function retryPromptLine(id, tryN, model) {
  if (tryN < 2) return '';
  return `This is ${tryLabel(tryN, model)}: earlier tries of this ticket failed. Before you plan, read every "## Attempt" section of vault/plans/${id}.md (what failed, the cause, what to do differently) and act on them; do not repeat what failed.`;
}
