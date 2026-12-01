// EZD-2049 (overwatch 2026-11-30): before the first check the loop asks the builder, once, to name each acceptance
// criterion the AC trace misses. Stubs only: no claude, database, docker or launchd. Fixture AC ids are assembled at run
// time so this file names none of them itself.
import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { traceBeforeCheck, tracePromptBody, traceRoundLine, traceTicket } from '../ac-review.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const ac = (t, n) => ['AC', 'EZD', t, n].join('-');
const roots = [];
after(() => { for (const d of roots) rmSync(d, { recursive: true, force: true }); });

// The loop's order around the first check: the trace round, then check(). traces: what each trace() call returns.
async function run({ traces, alreadyDone = false, fixResult = { res: { session_id: 's2' } } }) {
  const calls = [];
  let n = 0;
  const lines = [];
  const sent = {};
  const pre = await traceBeforeCheck({
    id: 'EZD-9301', alreadyDone,
    trace: () => { calls.push('trace'); return traces[Math.min(n++, traces.length - 1)]; },
    fix: async (kind, detail, label) => { calls.push(`fix:${kind}:${label}`); sent.detail = detail; return fixResult; },
    commit: () => calls.push('commit'),
    log: (l) => { calls.push('log'); lines.push(l); },
  });
  if (!pre.limited) calls.push('check');
  return { calls, lines, pre, sent };
}

test('AC-EZD-2049-1, AC-EZD-2049-3: a missing criterion gets one builder call, committed and logged, before the first check', async () => {
  const miss = [ac('9301', 2), ac('9301', 3)];
  const { calls, lines, pre, sent } = await run({ traces: [{ missing: miss, error: '' }] });
  assert.deepEqual(calls, ['trace', 'fix:trace:fix trace', 'commit', 'log', 'check']);
  assert.deepEqual(lines, [`EZD-9301 AC trace before check: builder asked to name ${miss.join(', ')}`]);
  assert.deepEqual(pre.asked, miss);
  // The builder is told which ids, and to name each in the test that proves it or add a test.
  assert.match(sent.detail, new RegExp(`not named in any test: ${miss.join(', ')}\\.`));
  assert.match(sent.detail, /Name each id in the title or a comment of the test that proves it, or add a test where none does/);
  assert.equal(traceRoundLine('EZD-9301', miss), lines[0]);
});

test('AC-EZD-2049-1, AC-EZD-2049-3: nothing missing means no extra builder call', async () => {
  const { calls, lines } = await run({ traces: [{ missing: [], error: '' }] });
  assert.deepEqual(calls, ['trace', 'check']);
  assert.deepEqual(lines, []);
  // A ticket already done (merged before) gets no round, and a trace that could not run gets none either.
  assert.deepEqual((await run({ traces: [{ missing: [ac('9301', 1)], error: '' }], alreadyDone: true })).calls, ['check']);
  assert.deepEqual((await run({ traces: [{ missing: [], error: 'bad json' }] })).calls, ['trace', 'check']);
});

test('AC-EZD-2049-2, AC-EZD-2049-3: criteria still missing after the call go straight on to the check with no second call', async () => {
  const still = { missing: [ac('9301', 2)], error: '' };
  const { calls } = await run({ traces: [still, still, still] });
  assert.equal(calls.filter((c) => c.startsWith('fix:')).length, 1);
  assert.deepEqual(calls, ['trace', 'fix:trace:fix trace', 'commit', 'log', 'check']);
  // A builder call that timed out still commits and goes on to the check.
  assert.deepEqual((await run({ traces: [still], fixResult: { timedOut: true } })).calls, ['trace', 'fix:trace:fix trace', 'commit', 'log', 'check']);
});

test('AC-EZD-2049-2: a usage limit during the call stops like the other fix calls, with no commit and no check', async () => {
  const lim = { limited: true, text: 'limit' };
  const { calls, pre } = await run({ traces: [{ missing: [ac('9301', 1)], error: '' }], fixResult: lim });
  assert.deepEqual(calls, ['trace', 'fix:trace:fix trace']);
  assert.equal(pre.limited, true);
  assert.equal(pre.f, lim);
});

test('AC-EZD-2049-1: the round uses the same traceTicket as the review, on the worktree', async () => {
  const wt = mkdtempSync(path.join(os.tmpdir(), 'ac-trace-pre-'));
  roots.push(wt);
  mkdirSync(path.join(wt, 'vault/tickets'), { recursive: true });
  mkdirSync(path.join(wt, 'vault/spec'), { recursive: true });
  mkdirSync(path.join(wt, 'scripts/x/__tests__'), { recursive: true });
  writeFileSync(path.join(wt, 'vault/tickets/tickets.json'), JSON.stringify({ tickets: [{ id: 'EZD-9302', acs: [ac('9302', 1), ac('9302', 2)] }] }));
  writeFileSync(path.join(wt, 'vault/spec/acceptance-criteria.md'), `| ${ac('9302', 1)} | EZD-9302 x | One. |\n| ${ac('9302', 2)} | EZD-9302 x | Two. |\n`);
  writeFileSync(path.join(wt, 'scripts/x/__tests__/a.test.mjs'), `// ${ac('9302', 1)}\n`);
  let fixes = 0;
  const pre = await traceBeforeCheck({ id: 'EZD-9302', trace: () => traceTicket(wt, 'EZD-9302'), fix: async () => { fixes++; return {}; }, commit() {}, log() {} });
  assert.deepEqual(pre.asked, [ac('9302', 2)]);
  assert.equal(fixes, 1);
});

test('AC-EZD-2049-1, AC-EZD-2049-2: scripts/loop.mjs runs the round after the no-commits check and before the first check, as fix kind trace', () => {
  const src = readFileSync(path.join(REPO, 'scripts/loop.mjs'), 'utf8');
  const noCommits = src.indexOf("'builder made no commits'");
  const round = src.indexOf('await traceBeforeCheck({');
  const firstCheck = src.indexOf('let ck = await check(wt, lane);');
  assert.ok(noCommits > 0 && round > noCommits && firstCheck > round, 'order: no-commits check, trace round, first check');
  const call = src.slice(round, firstCheck);
  assert.match(call, /alreadyDone: \(s\.done \|\| \[\]\)\.includes\(t\.id\)/);
  assert.match(call, /trace: \(\) => traceTicket\(wt, t\.id\)/);
  assert.match(call, /fix, commit: commitAll, log/);
  assert.match(call, /if \(pre\.limited\) return stopForLimit\(pre\.f\);/);
  // Usage is recorded through fix(), as builder-fix-<kind>, so this round is builder-fix-trace.
  assert.match(src, /recordUsage\(t\.id, `builder-fix-\$\{kindOf\}`/);
  // The trace kind's prompt is the round's own text, not the reviewer-fix text.
  assert.match(src, /if \(kind === 'trace'\) return detail;/);
  // The reviewer still gets the trace (rules unchanged).
  assert.match(src, /\.\.\.acReviewLines\(t, trace\.missing, trace\)/);
  assert.match(tracePromptBody('EZD-9303', [ac('9303', 1)]), /While you fix, run typecheck, lint/);
});

// AC-EZD-2049-4: the gate (node scripts/check.mjs) passes with these tests and the loop change; it runs this file with
// the other scripts/ tests.
