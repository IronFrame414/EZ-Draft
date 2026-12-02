// EZD-2056 (Josh 2026-12-01, overwatch rules 4 to 6): a failed try is assessed, gets a dated Attempt note in
// vault/plans/<T>.md, and the ticket is retried on retry_model (Fable) instead of being set aside after two tries.
// Every claude run here is a stub; the git repo is a temporary one.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_RETRY_MODEL, JOSH_MARK, MAX_TRIES, OVERWATCH_MARK, assessFailure, attemptSection, decide, fixRoundModel,
  hasAttempts, nextAttemptNumber, parseAssessment, retryPromptLine, testsElsewhere, tryLabel, tryModel, tryNumber,
} from '../attempts.mjs';
import { retryTicket, setAsideMarkdown } from '../retry.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, '../../..');
const LOOP = readFileSync(path.join(REPO, 'scripts/loop.mjs'), 'utf8');
const VITEST_FAILURES = readFileSync(path.join(HERE, 'fixtures/check-failures/unit-vitest.txt'), 'utf8');
const OPUS = 'claude-opus-5-5';
const FABLE = 'claude-fable-5-2';
const C = { builder_model: OPUS, fix_model: FABLE, retry_model: FABLE };
const T = { id: 'EZD-900', title: 'Sample ticket', acs: ['AC-EZD-900-1'] };

// A temporary repo whose checkout is on develop, with a loop.log and a ticket worktree folder holding check-failures.log.
function tempRepo(t) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'attempts-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (args) => { const r = spawnSync('git', args, { cwd: root, encoding: 'utf8' }); return { ok: r.status === 0, out: (r.stdout || '').trim(), err: r.stderr || '' }; };
  git(['init', '-q', '-b', 'develop']);
  git(['config', 'user.email', 'loop@example.invalid']);
  git(['config', 'user.name', 'loop test']);
  git(['config', 'commit.gpgsign', 'false']);
  mkdirSync(path.join(root, 'vault/build'), { recursive: true });
  writeFileSync(path.join(root, 'README.md'), 'x\n');
  git(['add', '-A']); git(['commit', '-q', '-m', 'init']);
  const wt = path.join(root, 'wt');
  mkdirSync(wt);
  writeFileSync(path.join(wt, 'check-failures.log'), VITEST_FAILURES);
  const logPath = path.join(root, 'vault/build/loop.log');
  writeFileSync(logPath, [
    '[2026-11-30T10:00:00Z] START EZD-801 · lane 1 · Other ticket',
    '[2026-11-30T10:40:00Z] EZD-801 check red (round 1); builder fixing',
    '  detail: stage unit and database tests; 1 failing test: src/server/db/permissions.test.ts:458 T11 every preset has a row for every key',
    '[2026-11-30T11:00:00Z] REQUEUED EZD-722 (try 1 of 3, claude-opus-5-5 failed: check red after merging newer develop)',
    '  detail: stage unit and database tests; 1 failing test: src/server/db/permissions.test.ts:458 T11 every preset has a row for every key',
    '[2026-12-01T09:00:00Z] START EZD-900 · lane 2 · Sample ticket · try 1 of 3, claude-opus-5-5',
    '[2026-12-01T09:50:00Z] EZD-900 check red (round 1); builder fixing',
    '  detail: stage unit and database tests; 2 failing tests: src/server/db/permissions.test.ts:458 T11 every preset has a row for every key; src/lib/review/sources.test.ts:31 lists field measure',
  ].join('\n') + '\n');
  return { root, git, wt, logPath };
}
const answer = (o) => ({ code: 0, res: { result: `I looked.\n${JSON.stringify(o)}`, session_id: 's1' }, text: '' });
const ASSESSED = { what_failed: 'unit tests: permissions.test.ts:458 and sources.test.ts:31', cause: 'unrelated or flaky test',
  cause_detail: 'permissions.test.ts:458 also failed on EZD-722 and EZD-801', next: 'keep the work; rerun; do not touch permissions', needs_josh: false, needs_josh_why: '' };

// ---------- AC-1: try models ----------
test('AC-EZD-2056-1: try 1 builds with builder_model (fix tickets keep fix_model); tries 2 and 3 with retry_model', () => {
  assert.equal(MAX_TRIES, 3);
  assert.equal(tryModel(1, C, false), OPUS);
  assert.equal(tryModel(1, C, true), FABLE);
  assert.equal(tryModel(1, { builder_model: OPUS }, true), OPUS);
  assert.equal(tryModel(2, C, false), FABLE);
  assert.equal(tryModel(3, C, false), FABLE);
  assert.equal(tryModel(2, { builder_model: OPUS, retry_model: 'claude-x' }, false), 'claude-x');
  // retry_model defaults to claude-fable-5-2 when config.json does not set it.
  assert.equal(DEFAULT_RETRY_MODEL, FABLE);
  assert.equal(tryModel(2, { builder_model: OPUS }, false), FABLE);
  // Fix rounds: fix_model on try 1, retry_model after.
  assert.equal(fixRoundModel(1, C), FABLE);
  assert.equal(fixRoundModel(2, { builder_model: OPUS, fix_model: OPUS, retry_model: FABLE }), FABLE);
});

test('AC-EZD-2056-1: the try number counts failed tries in state.json retries; the label names the try and the model', () => {
  assert.equal(tryNumber({}, 'EZD-900'), 1);
  assert.equal(tryNumber(undefined, 'EZD-900'), 1);
  assert.equal(tryNumber({ 'EZD-900': 1 }, 'EZD-900'), 2);
  assert.equal(tryNumber({ 'EZD-900': 2 }, 'EZD-900'), 3);
  assert.equal(tryLabel(1, OPUS), 'try 1 of 3, claude-opus-5-5');
  assert.equal(tryLabel(2, FABLE), 'try 2 of 3, claude-fable-5-2');
  assert.equal(tryLabel(3, FABLE), 'try 3 of 3, claude-fable-5-2');
});

test('AC-EZD-2056-1: loop.mjs sets retry_model, counts each failed try, names the try on START and the builder usage row', () => {
  assert.match(LOOP, /retry_model: 'claude-fable-5-2',/);
  assert.match(LOOP, /const tryN = tryNumber\(s\.retries, t\.id\);\n\s+const buildModel = tryModel\(tryN, c, isFixTicket\(t\)\);\n\s+const label = tryLabel\(tryN, buildModel\);/);
  assert.match(LOOP, /log\(`START \$\{t\.id\} · lane \$\{lane\} · \$\{t\.title\} · \$\{label\}`\);/);
  assert.match(LOOP, /recordUsage\(t\.id, 'builder', buildModel, r, \{ try: tryN, try_label: label \}\);/);
  assert.match(LOOP, /const fixModel = fixRoundModel\(tryN, c\);/);
  // Each failure adds one to retries; the old "first failure only" branch is gone.
  assert.match(LOOP, /s\.retries = \{ \.\.\.\(s\.retries \|\| \{\}\), \[t\.id\]: tryN \};/);
  assert.doesNotMatch(LOOP, /\[t\.id\]: 1 \}/);
  assert.match(LOOP, /log\(`REQUEUED \$\{t\.id\} \(\$\{tryLabel\(tryN, model\)\} failed: \$\{reason\}; next: \$\{tryLabel\(tryN \+ 1, nextModel\)\}\)/);
});

// ---------- AC-2: the Attempt note ----------
test('AC-EZD-2056-2: the assessment reads check-failures.log, loop.log and the reason; its answer becomes a dated Attempt section committed alone on develop', async (t) => {
  const { root, git, wt, logPath } = tempRepo(t);
  // Something else dirty and staged in the main checkout must not be taken into the note's commit.
  writeFileSync(path.join(root, 'README.md'), 'changed\n');
  writeFileSync(path.join(root, 'other.txt'), 'staged\n');
  git(['add', 'other.txt']);
  const calls = [];
  const runClaude = async (o) => { calls.push(o); return answer(ASSESSED); };
  const r = await assessFailure({ root, t: T, wt, tryN: 1, model: OPUS, nextModel: FABLE, reason: 'check still red after 2 fix rounds',
    detail: 'stage unit and database tests', line: 'stage unit and database tests; 2 failing tests', runClaude, git, date: '2026-12-01', timeoutMin: 15, logPath });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].model, FABLE);
  assert.equal(calls[0].timeoutMin, 15);
  assert.equal(calls[0].cwd, wt);
  assert.match(calls[0].prompt, /Reason: check still red after 2 fix rounds/);
  assert.match(calls[0].prompt, /loop\.log detail of this failure: stage unit and database tests; 2 failing tests/);
  assert.match(calls[0].prompt, /check-failures\.log of this try:\n[\s\S]*permissions\.test\.ts/);
  assert.match(calls[0].prompt, /loop\.log lines for EZD-900:\n\[2026-12-01T09:00:00Z\] START EZD-900/);
  assert.doesNotMatch(calls[0].prompt, /loop\.log lines for EZD-900:[\s\S]*START EZD-801/);
  assert.match(calls[0].prompt, /src\/server\/db\/permissions\.test\.ts: also failed on EZD-722, EZD-801/);
  assert.match(calls[0].prompt, /design decision only Josh can make/);

  assert.equal(r.n, 1);
  assert.equal(r.committed, true);
  assert.equal(r.fallback, false);
  assert.equal(r.needsJosh, false);
  const note = readFileSync(path.join(root, 'vault/plans/EZD-900.md'), 'utf8');
  assert.match(note, /^# EZD-900 · Sample ticket\n\n## Attempt 1 \(2026-12-01, claude-opus-5-5\)\n/);
  assert.match(note, /- What failed: unit tests: permissions\.test\.ts:458 and sources\.test\.ts:31\n/);
  assert.match(note, /- Cause: unrelated or flaky test: permissions\.test\.ts:458 also failed on EZD-722 and EZD-801 \(loop\.log: src\/server\/db\/permissions\.test\.ts also failed on EZD-722, EZD-801\)\n/);
  assert.match(note, /- Next try: keep the work; rerun; do not touch permissions\n/);
  assert.match(note, /- Model for the next try: claude-fable-5-2\./);
  // Committed on develop, that file only.
  assert.equal(git(['rev-parse', '--abbrev-ref', 'HEAD']).out, 'develop');
  assert.deepEqual(git(['show', '--name-only', '--format=', 'HEAD']).out.split('\n'), ['vault/plans/EZD-900.md']);
  assert.match(git(['log', '-1', '--format=%s']).out, /^docs\(plans\): EZD-900 attempt 1 note/);
  assert.equal(git(['diff', '--cached', '--name-only']).out, 'other.txt');
  assert.match(git(["status", "--porcelain"]).out, /^ ?M README\.md$/m);
});

test('AC-EZD-2056-2: a second failure appends Attempt 2 under the first; hand-written notes are counted, never repeated', async (t) => {
  const { root, git, wt, logPath } = tempRepo(t);
  mkdirSync(path.join(root, 'vault/plans'), { recursive: true });
  writeFileSync(path.join(root, 'vault/plans/EZD-900.md'), '# EZD-900 · Sample ticket\n\nPlan text mentions `## Attempt 9` inline.\n\n## Attempt 1 (2026-11-30, claude-opus-5-5)\n- What failed: by hand\n');
  git(['add', '-A']); git(['commit', '-q', '-m', 'plan']);
  const r = await assessFailure({ root, t: T, wt, tryN: 1, model: OPUS, nextModel: FABLE, reason: 'reviewer error', detail: '',
    runClaude: async () => answer(ASSESSED), git, date: '2026-12-01', logPath });
  assert.equal(r.n, 2);
  const note = readFileSync(path.join(root, 'vault/plans/EZD-900.md'), 'utf8');
  assert.match(note, /- What failed: by hand\n\n## Attempt 2 \(2026-12-01, claude-opus-5-5\)\n/);
  assert.equal(nextAttemptNumber(note, 1), 3);
  assert.equal(nextAttemptNumber('', 3), 3);
  assert.equal(nextAttemptNumber('## Attempt 1 (x)\n## Attempt 3 (y)\n', 2), 4);
  assert.equal(hasAttempts(note), true);
  assert.equal(hasAttempts('Plan mentions `## Attempt 9` inline.'), false);
});

for (const [name, stub, why] of [
  ['throws', async () => { throw new Error('spawn failed'); }, /error: spawn failed/],
  ['times out', async () => ({ code: null, res: null, timedOut: true, text: '' }), /timed out after 15 min/],
  ['gives no answer in the expected form', async () => ({ code: 0, res: { result: 'no json here' }, text: '' }), /no answer in the expected form/],
  ['hits the usage limit', async () => ({ code: 1, res: null, limited: true, text: 'usage limit' }), /usage limit/],
]) {
  test(`AC-EZD-2056-2: when the assessment ${name}, the note is written from the reason and detail, a line is logged, and it is still committed`, async (t) => {
    const { root, git, wt, logPath } = tempRepo(t);
    const logged = [];
    const r = await assessFailure({ root, t: T, wt, tryN: 2, model: FABLE, nextModel: FABLE, reason: 'check still red after 2 fix rounds',
      detail: 'stage unit and database tests; 2 failing tests', line: 'stage unit and database tests; 2 failing tests', runClaude: stub, git, log: (m) => logged.push(m), date: '2026-12-01', timeoutMin: 15, logPath });
    assert.equal(r.fallback, true);
    assert.equal(r.needsJosh, false);
    assert.equal(r.committed, true);
    assert.equal(r.n, 2);
    assert.equal(logged.length, 1);
    assert.match(logged[0], /^EZD-900 assessment failed \(/);
    assert.match(logged[0], why);
    const note = readFileSync(path.join(root, 'vault/plans/EZD-900.md'), 'utf8');
    assert.match(note, /## Attempt 2 \(2026-12-01, claude-fable-5-2\)\n- Try: try 2 of 3, claude-fable-5-2\./);
    assert.match(note, /- What failed: check still red after 2 fix rounds: stage unit and database tests; 2 failing tests\n/);
    assert.match(note, /- Cause: not assessed \([^)]+\)\. The same test failed on other tickets, so it may be unrelated or flaky: src\/server\/db\/permissions\.test\.ts also failed on EZD-722, EZD-801\./);
    assert.match(note, /- Next try: /);
    assert.deepEqual(git(['show', '--name-only', '--format=', 'HEAD']).out.split('\n'), ['vault/plans/EZD-900.md']);
  });
}

test('AC-EZD-2056-2: a try that failed review after a green check is not given the older red check-failures.log', async (t) => {
  const { root, git, wt, logPath } = tempRepo(t);
  const calls = [];
  const findings = JSON.stringify([{ file: 'app/src/x.ts', line: 3, problem: 'AC-EZD-900-1 not met', fix: 'add the field' }]);
  const r = await assessFailure({ root, t: T, wt, tryN: 1, model: OPUS, nextModel: FABLE, reason: 'review still failing after 2 fix rounds', detail: findings,
    runClaude: async (o) => { calls.push(o); return { code: 0, res: null, text: '' }; }, git, date: '2026-12-01', logPath });
  assert.match(calls[0].prompt, /No check-failures\.log from this try\./);
  assert.match(calls[0].prompt, /AC-EZD-900-1 not met/);
  assert.match(calls[0].prompt, /No other ticket failed on the same tests in loop\.log\./);
  assert.equal(r.fallback, true);
  const note = readFileSync(path.join(root, 'vault/plans/EZD-900.md'), 'utf8');
  assert.match(note, /- What failed: review still failing after 2 fix rounds: \[/);
  assert.doesNotMatch(note, /may be unrelated or flaky/);
});

test('AC-EZD-2056-3: a stubbed assessment that says the ticket needs Josh sets it aside for Josh at its first try', async (t) => {
  const { root, git, wt, logPath } = tempRepo(t);
  const r = await assessFailure({ root, t: T, wt, tryN: 1, model: OPUS, nextModel: FABLE, reason: 'builder made no commits', detail: 'BLOCKED: the spec and mockup disagree',
    runClaude: async () => answer({ ...ASSESSED, needs_josh: true, needs_josh_why: 'the spec and the mockup give two labels for the button' }), git, date: '2026-12-01', logPath });
  assert.equal(r.needsJosh, true);
  assert.equal(r.why, 'the spec and the mockup give two labels for the button');
  assert.match(readFileSync(path.join(root, 'vault/plans/EZD-900.md'), 'utf8'), /- Needs Josh: yes: the spec and the mockup give two labels for the button\n/);
  assert.equal(decide({ tryN: 1, needsJosh: r.needsJosh }), 'aside-josh');
  // The same run without that need is requeued.
  const r2 = await assessFailure({ root, t: T, wt, tryN: 1, model: OPUS, nextModel: FABLE, reason: 'x', detail: '', runClaude: async () => answer(ASSESSED), git, date: '2026-12-01', logPath });
  assert.equal(decide({ tryN: 1, needsJosh: r2.needsJosh }), 'requeue');
});

test('AC-EZD-2056-2: the note is written but not committed when the main checkout is not on develop', async (t) => {
  const { root, git, wt, logPath } = tempRepo(t);
  git(['checkout', '-q', '-b', 'other']);
  const r = await assessFailure({ root, t: T, wt, tryN: 1, model: OPUS, nextModel: FABLE, reason: 'x', detail: '', runClaude: async () => answer(ASSESSED), git, date: '2026-12-01', logPath });
  assert.equal(r.committed, false);
  assert.match(r.error, /not develop/);
  assert.equal(git(['log', '-1', '--format=%s']).out, 'init');
});

test('AC-EZD-2056-2: testsElsewhere credits each detail line to the ticket on the line above and leaves the ticket itself out', () => {
  const log = [
    '[t] EZD-801 check red (round 1); builder fixing', '  detail: stage e2e; 1 failing test: e2e/a.spec.ts:10 x [chromium]',
    '[t] SET ASIDE EZD-611b: check red', '  detail: stage e2e; 1 failing test: e2e/a.spec.ts:12 y [chromium]',
    '[t] EZD-900 check red (round 1); builder fixing', '  detail: stage e2e; 1 failing test: e2e/a.spec.ts:10 x [chromium]',
    '[t] pushed develop', '  e2e/a.spec.ts mentioned with no ticket',
  ].join('\n');
  assert.deepEqual(testsElsewhere(log, ['e2e/a.spec.ts:10 x [chromium]'], 'EZD-900'), { 'e2e/a.spec.ts': ['EZD-611b', 'EZD-801'] });
  assert.deepEqual(testsElsewhere(log, [], 'EZD-900'), {});
});

test('AC-EZD-2056-2: parseAssessment reads the last JSON line; anything else is no answer', () => {
  const a = parseAssessment(`text\n${JSON.stringify({ ...ASSESSED, needs_josh: true, needs_josh_why: 'which tile brand' })}`);
  assert.equal(a.needs_josh, true);
  assert.equal(a.needs_josh_why, 'which tile brand');
  assert.equal(parseAssessment('{"verdict":"pass"}'), null);
  assert.equal(parseAssessment(''), null);
  assert.equal(parseAssessment('{"what_failed": "x", "needs_josh": "yes"}').needs_josh, false);
});

test('AC-EZD-2056-2: loop.mjs assesses before the worktree is removed, on retry_model with a time limit, and requeues whatever the assessment did', () => {
  const body = LOOP.slice(LOOP.indexOf('async function setAside('), LOOP.indexOf('function asideNow('));
  assert.ok(body.indexOf('await assessFailure(') > 0);
  assert.ok(body.indexOf('await assessFailure(') < body.indexOf('cleanupWorktree(t.id)'));
  assert.match(body, /timeoutMin: c\.assess_timeout_min/);
  assert.match(body, /reason, detail, line, git, log,/);
  assert.match(body, /readOnly: true/);
  assert.match(body, /catch \(e\) \{ a = \{ n: null, needsJosh: false, fallback: true/);
  assert.match(LOOP, /assess_timeout_min: 15,/);
  // Every failure path waits for the assessment: no setAside call is left un-awaited.
  assert.doesNotMatch(LOOP.replace(/async function setAside\(/, ''), /(?<!await |return )setAside\(s, t,/);
  // Between the merge rounds and the squash (no await allowed there, EZD-1941) a failure returns the set-aside's promise.
  assert.equal((LOOP.match(/return setAside\(s, t, [^\n]*\)\.then\(\(\) => 'aside'\); \}/g) || []).length, 3);
  assert.match(LOOP, /\.catch\(async \(e\) => \{ log\(`\$\{t\.id\} crashed: \$\{e\?\.stack \|\| e\}`\); try \{ await setAside\(/);
});

// ---------- AC-3: the retried prompt and the set-aside rule ----------
test('AC-EZD-2056-3: the builder prompt of a retried try points at the Attempt sections and says to act on them', () => {
  assert.equal(retryPromptLine('EZD-900', 1, OPUS), '');
  const line = retryPromptLine('EZD-900', 2, FABLE);
  assert.match(line, /try 2 of 3, claude-fable-5-2/);
  assert.match(line, /read every "## Attempt" section of vault\/plans\/EZD-900\.md/);
  assert.match(line, /act on them/);
  assert.match(LOOP, /function builderPrompt\(t, plan, reads, tryN = 1, model = ''\)/);
  assert.match(LOOP, /\.\.\.\(tryN > 1 \? \[retryPromptLine\(t\.id, tryN, model\)\] : \[\]\),/);
  assert.match(LOOP, /builderPrompt\(t, plan, readingList\(t\.id\), tryN, buildModel\)/);
});

test('AC-EZD-2056-3: set aside only for a needs-Josh answer (any try) or after the third failed try; a named dependency still waits', () => {
  assert.equal(decide({ tryN: 1 }), 'requeue');
  assert.equal(decide({ tryN: 2 }), 'requeue');
  assert.equal(decide({ tryN: 3 }), 'aside-overwatch');
  assert.equal(decide({ tryN: 4 }), 'aside-overwatch');
  assert.equal(decide({ tryN: 1, needsJosh: true }), 'aside-josh');
  assert.equal(decide({ tryN: 3, needsJosh: true }), 'aside-josh');
  assert.equal(decide({ tryN: 1, depsAdded: 1 }), 'requeue');
  assert.equal(decide({ tryN: 3, depsAdded: 2 }), 'requeue');
  assert.match(LOOP, /const d = decide\(\{ tryN, needsJosh: a\.needsJosh, depsAdded: added\.length \}\);/);
});

test('AC-EZD-2056-3: set-aside.md shows the assessment answer and who acts: needs Josh, or for overwatch', () => {
  assert.equal(OVERWATCH_MARK, 'for overwatch: fix the blocker and retry');
  assert.equal(JOSH_MARK, 'needs Josh');
  const base = { ts: '2026-12-01T10:00:00Z', detail: '', branch: 't/x', worktree: '.claude/worktrees/x' };
  const md = setAsideMarkdown({ set_aside: {
    'EZD-901': { ...base, title: 'A', reason: 'check still red', for: 'overwatch', assessment: '', assessed: true, attempt: 3, tries: 3 },
    'EZD-902': { ...base, title: 'B', reason: 'builder made no commits', for: 'josh', assessment: 'which shower valve maker the spec means', assessed: true, attempt: 1, tries: 1 },
  } });
  assert.match(md, /## EZD-901 · A\n- When: [^\n]+\n- Reason: check still red\n- For: for overwatch: fix the blocker and retry\n- Assessment \(needs a fact or a design decision only Josh has\?\): no · vault\/plans\/EZD-901\.md, Attempt 3\n/);
  assert.match(md, /## EZD-902 · B\n[\s\S]*- For: needs Josh: which shower valve maker the spec means\n- Assessment \(needs a fact or a design decision only Josh has\?\): yes: which shower valve maker the spec means/);
  assert.doesNotMatch(md, /failed twice/);
  assert.doesNotMatch(md, /EZD-901[^#]*For: needs Josh/);
});

test('AC-EZD-2056-3: an Attempt section from an assessment that says the ticket needs Josh says so', () => {
  const s = attemptSection({ n: 1, date: '2026-12-01', model: OPUS, tryN: 1, reason: 'r', detail: '', a: { ...ASSESSED, needs_josh: true, needs_josh_why: 'the mockup and spec disagree on the label' }, nextModel: FABLE });
  assert.match(s, /^## Attempt 1 \(2026-12-01, claude-opus-5-5\)\n/);
  assert.match(s, /- Needs Josh: yes: the mockup and spec disagree on the label\n/);
});

// ---------- AC-4: --retry starts a further Fable try ----------
test('AC-EZD-2056-4: a --retry of a ticket set aside after three tries starts a fourth try on retry_model', () => {
  const state = { done: [], running: {}, retries: { 'EZD-900': 3 },
    set_aside: { 'EZD-900': { title: 'Sample ticket', ts: '2026-12-01T10:00:00Z', reason: `check still red (try 3 of 3, claude-fable-5-2; ${OVERWATCH_MARK})`, for: 'overwatch' } } };
  const r = retryTicket(state, 'EZD-900', { by: 'overwatch', ts: '2026-12-01T11:00:00Z' });
  assert.equal(r.ok, true);
  assert.deepEqual(r.state.set_aside, {});
  assert.deepEqual(r.state.retries, { 'EZD-900': 3 });
  const n = tryNumber(r.state.retries, 'EZD-900');
  assert.equal(n, 4);
  assert.equal(tryModel(n, C, false), FABLE);
  assert.equal(tryLabel(n, FABLE), 'try 4 (retried), claude-fable-5-2');
  assert.match(retryPromptLine('EZD-900', n, FABLE), /^This is try 4 \(retried\), claude-fable-5-2: earlier tries/);
  // If it fails again with no need for Josh, it goes back to overwatch, not to Josh.
  assert.equal(decide({ tryN: n }), 'aside-overwatch');
});

// ---------- AC-4 and AC-5: what stays as it was ----------
test('AC-EZD-2056-4: claims, the drift wait, the recheck after taking in develop, and review and fix rounds are unchanged', () => {
  assert.match(LOOP, /let d = drift\(changed, readClaims\(ROOT\), t\.id, sharedSet\(ROOT\), added\);/);
  assert.match(LOOP, /while \(d\.clashes\.length\) \{/);
  assert.match(LOOP, /ck = await check\(wt, lane\);\n\s+if \(!ck\.pass\) \{ await setAside\(s, t, 'check red after merging newer develop'/);
  assert.match(LOOP, /for \(let i = 0; !ck\.pass && i < c\.fix_rounds; i\+\+\) \{/);
  assert.match(LOOP, /for \(let i = 0; i < c\.review_rounds && \(rv\.verdict === 'fail'\); i\+\+\) \{/);
  assert.match(LOOP, /if \(String\(t\.id\)\.startsWith\('EZD-REPAIR'\)\) return asideNow\(/);
});

test('AC-EZD-2056-5: the loop module loads (syntax) so the gate can run it', () => {
  const r = spawnSync(process.execPath, ['--check', path.join(REPO, 'scripts/loop.mjs')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
});
