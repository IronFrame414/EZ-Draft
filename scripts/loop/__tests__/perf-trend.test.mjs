// EZD-1946 (audit 2026-11-23 B1, B2): the loop's daily perf trend on develop. Expected numbers come from the AC text:
// once a day (24 h), a warning above 95% of the 500,000-byte download.editor budget.
import test from 'node:test';
import assert from 'node:assert/strict';
import { appendFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BUDGETS } from '../../perf/budgets.mjs';
import { BUILD_HEAP_FLAG, BUILD_HEAP_MB, buildEnv, buildFailLine } from '../../lib/build-heap.mjs';
import { PERF_TREND_ID, editorSize, perfDue, runPerfTrend, trendLines, warnLine } from '../perf-trend.mjs';

const H = 3600000;
const tmp = () => mkdtempSync(path.join(os.tmpdir(), 'perf-trend-'));
const results = (value, extra = {}) => ({
  schema: 1, runAt: new Date().toISOString(), commit: 'abcdef1234567', pass: true,
  measurements: [
    { id: 'js-size:sign-in', budgetId: 'download.sign-in', status: 'pass', value: 90000 },
    { id: 'js-size:editor', budgetId: 'download.editor', status: value > 500000 ? 'fail' : 'pass', value },
  ],
  ...extra,
});

test('the trend is due once a day: never run, or 24 h since the last start', () => {
  const t0 = Date.parse('2026-11-24T06:00:00Z');
  assert.equal(perfDue(undefined, t0), true);
  assert.equal(perfDue('2026-11-12T20:19:00Z', t0), true);
  assert.equal(perfDue('2026-11-23T06:00:00Z', t0), true, 'exactly 24 h');
  assert.equal(perfDue('2026-11-23T06:01:00Z', t0), false, '23 h 59 min');
  assert.equal(perfDue(new Date(t0 - H).toISOString(), t0), false);
});

test('the editor budget the warning uses is 500,000 bytes', () => {
  assert.equal(BUDGETS['download.editor'].value, 500000);
});

test('download.editor is read from the results row; missing or errored is null', () => {
  assert.equal(editorSize(results(494473)), 494473);
  assert.equal(editorSize({ ...results(1), error: 'server_not_ready', measurements: [] }), null);
  assert.equal(editorSize({ measurements: [{ id: 'js-size:editor', budgetId: 'download.editor', status: 'error', value: null }] }), null);
  assert.equal(editorSize({ measurements: [] }), null);
  assert.equal(editorSize(null), null);
});

test('a warning with the size only above 95% of 500,000 bytes', () => {
  assert.equal(warnLine(475000), null, 'exactly 95% is not above');
  assert.equal(warnLine(400000), null);
  assert.equal(warnLine(null), null);
  const w = warnLine(475001);
  assert.match(w, /^PERF WARNING/);
  assert.match(w, /475,001 bytes/);
  assert.match(w, /500,000-byte budget/);
  assert.match(warnLine(494473), /494,473 bytes, 98\.9%/);
});

test('trend lines: the size always, the warning only when near the budget', () => {
  const near = trendLines(results(494473));
  assert.equal(near.length, 2);
  assert.match(near[0], /download\.editor 494,473 of 500,000 bytes/);
  assert.match(near[0], /develop abcdef12/);
  assert.match(near[1], /^PERF WARNING.*494,473/);
  const ok = trendLines(results(300000));
  assert.equal(ok.length, 1);
  assert.match(ok[0], /300,000 of 500,000/);
  assert.match(trendLines({ error: 'no_build', measurements: [] })[0], /not measured/);
});

// A stub run: records each call and, for the perf step, appends a history line the way scripts/perf/check.mjs does.
function harness({ size = 494473, fail = {} } = {}) {
  const root = tmp();
  mkdirSync(path.join(root, 'vault/build'), { recursive: true });
  const calls = [];
  const logs = [];
  const lockBase = path.join(root, 'heavy.lock');
  const heldDuring = {};
  const git = (args, cwd) => { calls.push({ git: args, cwd }); if (args[0] === 'worktree') mkdirSync(args.at(-2), { recursive: true }); return { ok: true, out: '', err: '' }; };
  const run = async ({ cmd, args, cwd, env, timeoutMs }) => {
    const name = args.includes('install') ? 'install' : args.includes('build') ? 'build' : 'perf';
    calls.push({ name, cmd, args, cwd, env, timeoutMs });
    heldDuring[name] = existsSync(lockBase);
    if (fail[name]) return { code: fail[name], out: `${name} broke`, timedOut: false };
    if (name === 'perf') {
      const out = args[args.indexOf('--out') + 1];
      mkdirSync(out, { recursive: true });
      appendFileSync(path.join(out, 'history.jsonl'), JSON.stringify(results(size)) + '\n');
      return { code: size > 500000 ? 1 : 0, out: 'PERF PASS', timedOut: false };
    }
    return { code: 0, out: '', timedOut: false };
  };
  const opts = { root, env: { EZD_LANE: '2' }, git, run, log: (l) => logs.push(l), lockBase, sleep: async () => {} };
  return { root, calls, logs, lockBase, heldDuring, opts, done: () => rmSync(root, { recursive: true, force: true }) };
}

test('a run builds develop in its own worktree, then runs the perf check into the main checkout history', async () => {
  const h = harness();
  try {
    const r = await runPerfTrend(h.opts);
    assert.equal(r.ok, true);
    const wt = path.join(h.root, '.claude/worktrees', PERF_TREND_ID);
    assert.deepEqual(h.calls[0].git, ['worktree', 'add', '-q', '--detach', wt, 'develop']);
    const steps = h.calls.filter((c) => c.name);
    assert.deepEqual(steps.map((c) => c.name), ['install', 'build', 'perf']);
    assert.deepEqual(steps[0].args, ['install', '--frozen-lockfile']);
    assert.deepEqual(steps[1].args, ['run', 'build']);
    const perf = steps[2];
    assert.equal(perf.cmd, process.execPath);
    assert.equal(perf.args[0], path.join(wt, 'scripts/perf/run.mjs'), "the worktree's own perf CLI, so it measures develop's build");
    assert.equal(perf.args[perf.args.indexOf('--out') + 1], path.join(h.root, 'perf-results'));
    for (const s of steps) { assert.equal(s.cwd, wt); assert.equal(s.env.EZD_LANE, '2'); assert.ok(s.timeoutMs > 0); }
    const hist = readFileSync(path.join(h.root, 'perf-results/history.jsonl'), 'utf8').trim().split('\n');
    assert.equal(hist.length, 1);
    assert.equal(JSON.parse(hist[0]).measurements[1].value, 494473);
    assert.match(h.logs.join('\n'), /download\.editor 494,473 of 500,000 bytes/);
    assert.match(h.logs.join('\n'), /PERF WARNING: download\.editor is 494,473 bytes/);
    assert.deepEqual(h.heldDuring, { install: false, build: true, perf: true }, 'the heavy slot covers the build and the measurement');
    assert.equal(existsSync(h.lockBase), false, 'the heavy slot is released');
  } finally { h.done(); }
});

test('a size well inside the budget logs no warning; a failed perf row is still recorded', async () => {
  const h = harness({ size: 300000 });
  try {
    await runPerfTrend(h.opts);
    assert.equal(h.logs.some((l) => /PERF WARNING/.test(l)), false);
  } finally { h.done(); }
  const over = harness({ size: 510000 });
  try {
    const r = await runPerfTrend(over.opts);
    assert.equal(r.ok, true, 'perf exit 1 (a failed row) is trend, not an error');
    assert.match(over.logs.join('\n'), /PERF WARNING: download\.editor is 510,000 bytes/);
  } finally { over.done(); }
});

test('a failed build is logged, runs no perf check and releases the heavy slot', async () => {
  const h = harness({ fail: { build: 1 } });
  try {
    const r = await runPerfTrend(h.opts);
    assert.equal(r.ok, false);
    assert.equal(h.calls.some((c) => c.name === 'perf'), false);
    assert.match(h.logs[0], /^perf trend not recorded: build exited 1/);
    assert.equal(existsSync(h.lockBase), false);
  } finally { h.done(); }
});

test('a perf usage error (exit 2, nothing written) is reported as not recorded', async () => {
  const h = harness({ fail: { perf: 2 } });
  try {
    const r = await runPerfTrend(h.opts);
    assert.equal(r.ok, false);
    assert.match(h.logs[0], /perf check exited 2/);
    assert.equal(existsSync(h.lockBase), false);
  } finally { h.done(); }
});

test('an existing trend worktree is moved to develop instead of added again', async () => {
  const h = harness();
  try {
    mkdirSync(path.join(h.root, '.claude/worktrees', PERF_TREND_ID), { recursive: true });
    await runPerfTrend(h.opts);
    assert.deepEqual(h.calls[0].git, ['checkout', '-q', '--detach', '--force', 'develop']);
  } finally { h.done(); }
});

test('the loop starts the trend on a free lane once a day and keeps it out of the ticket bookkeeping', () => {
  const src = readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), '../../loop.mjs'), 'utf8');
  assert.match(src, /from '\.\/loop\/perf-trend\.mjs'/);
  assert.match(src, /perfDue\(s\.perf_trend_at/);
  assert.match(src, /runPerfTrend\(/);
  assert.match(src, /s\.running\[PERF_TREND_ID\]/);
});

// EZD-2218: since EZD-1701 (2026-12-08) the default perf config has `{benchmark}` editor rows. The trend passes no
// --benchmark-project, and the perf check threw a TypeError (fillUrl(null)) before it wrote its results; node exits 1
// on an uncaught error, the same code as a run with a failed row, so the trend logged only "wrote no history line".
// This test runs the repo's real perf CLI with its real default config, as the trend does, pointed at a closed port
// (--base-url) so no server or browser starts: the run must still write exactly one history line.
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

test('EZD-2218: the real perf check with the default config and no benchmark project writes one history line', { timeout: 120000 }, async () => {
  const h = harness();
  const { runCheck } = await import('../check-run.mjs');
  const real = async (o) => {
    if (!o.args.includes('--out')) return { code: 0, out: '', timedOut: false };
    // The trend's own CLI path, pointed at this checkout (the stub worktree has no files) and a closed port.
    const args = [path.join(REPO, 'scripts/perf/run.mjs'), ...o.args.slice(1), '--base-url', 'http://127.0.0.1:1'];
    return runCheck({ ...o, args, cwd: REPO, env: { ...process.env, ...o.env } });
  };
  try {
    const r = await runPerfTrend({ ...h.opts, run: real });
    assert.equal(r.ok, true, h.logs.join('\n'));
    const hist = readFileSync(path.join(h.root, 'perf-results/history.jsonl'), 'utf8').trim().split('\n');
    assert.equal(hist.length, 1, 'exactly one history line');
    const entry = JSON.parse(hist[0]);
    assert.equal(entry.error, 'base_url_unreachable', 'the run error is recorded as it happened, no values made up');
    assert.match(h.logs[0], /^perf trend recorded for develop /);
  } finally { h.done(); }
});

test('EZD-2218: a perf check that exits 1 without writing names the measuring step and quotes its error', async () => {
  const h = harness();
  const crash = async (o) => o.args.includes('--out')
    ? { code: 1, out: "file:///x/check.mjs:151\nTypeError: Cannot read properties of null (reading 'includes')\n    at fillUrl (file:///x/check.mjs:151:33)\n\nNode.js v22.23.3\n", timedOut: false }
    : { code: 0, out: '', timedOut: false };
  try {
    const r = await runPerfTrend({ ...h.opts, run: crash });
    assert.equal(r.ok, false);
    assert.match(h.logs[0], /^perf trend not recorded: the measuring step \(perf check, exit 1\) stopped before it wrote any results/);
    assert.match(h.logs[0], /TypeError: Cannot read properties of null \(reading 'includes'\)/);
  } finally { h.done(); }
});

test('EZD-2218: an older history line left last is not taken for this run; the line says when that one is from', async () => {
  const h = harness();
  const old = { ...results(400000), runAt: '2026-12-08T13:11:23.465Z' };
  mkdirSync(path.join(h.root, 'perf-results'), { recursive: true });
  appendFileSync(path.join(h.root, 'perf-results/history.jsonl'), JSON.stringify(old) + '\n');
  const quiet = async (o) => ({ code: o.args.includes('--out') ? 1 : 0, out: 'PERF FAIL', timedOut: false });
  try {
    const r = await runPerfTrend({ ...h.opts, run: quiet });
    assert.equal(r.ok, false);
    assert.match(h.logs[0], /measuring step \(perf check, exit 1\) stopped before it wrote this run's history line \(the last one is from 2026-12-08T13:11:23\.465Z\)/);
  } finally { h.done(); }
});

test('EZD-2218: an unreadable last history line names the write step', async () => {
  const h = harness();
  const bad = async (o) => {
    if (!o.args.includes('--out')) return { code: 0, out: '', timedOut: false };
    mkdirSync(path.join(h.root, 'perf-results'), { recursive: true });
    appendFileSync(path.join(h.root, 'perf-results/history.jsonl'), '{"schema":1,"runAt":\n');
    return { code: 0, out: 'PERF PASS', timedOut: false };
  };
  try {
    const r = await runPerfTrend({ ...h.opts, run: bad });
    assert.equal(r.ok, false);
    assert.match(h.logs[0], /^perf trend not recorded: the write step left a last history line that is not readable/);
  } finally { h.done(); }
});

// EZD-2223: the trend build gets the gate's build heap (8192 MB, scripts/check.mjs's build step, AC-EZD-2223-1), read
// from one shared place; no other step gets it (AC-3); a failed build's log line names the cause (AC-4).

const HEAP = '--max-old-space-size=8192';
const SCRIPTS = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..');

test('EZD-2223: the shared build heap is 8192 MB and is added after any NODE_OPTIONS already set', () => {
  assert.equal(BUILD_HEAP_MB, 8192);
  assert.equal(BUILD_HEAP_FLAG, HEAP);
  assert.deepEqual(buildEnv({ A: '1' }), { A: '1', NODE_OPTIONS: HEAP });
  assert.equal(buildEnv({ NODE_OPTIONS: '--import x' }).NODE_OPTIONS, `--import x ${HEAP}`);
  const env = { NODE_OPTIONS: '--import x' };
  buildEnv(env);
  assert.equal(env.NODE_OPTIONS, '--import x', 'the lane env is not changed');
});

test('AC-EZD-2223-3: the trend run passes the heap limit to its build step and to no other step (stub runner)', async () => {
  const h = harness();
  h.opts.env = { EZD_LANE: '2', NODE_OPTIONS: '--import lane' };
  try {
    const r = await runPerfTrend(h.opts);
    assert.equal(r.ok, true);
    const by = Object.fromEntries(h.calls.filter((c) => c.name).map((c) => [c.name, c.env]));
    assert.equal(by.build.NODE_OPTIONS, `--import lane ${HEAP}`);
    assert.equal(by.build.EZD_LANE, '2');
    assert.equal(by.install.NODE_OPTIONS, '--import lane');
    assert.equal(by.perf.NODE_OPTIONS, '--import lane');
  } finally { h.done(); }
});

test('EZD-2223: the gate and the trend read the heap from scripts/lib/build-heap.mjs; no copy of the number', () => {
  const check = readFileSync(path.join(SCRIPTS, 'check.mjs'), 'utf8');
  const trend = readFileSync(path.join(SCRIPTS, 'loop/perf-trend.mjs'), 'utf8');
  assert.match(check, /from '\.\/lib\/build-heap\.mjs'/);
  assert.match(check, /name === 'build' \? buildEnv\(env\) : env/);
  assert.match(trend, /from '\.\.\/lib\/build-heap\.mjs'/);
  for (const src of [check, trend]) assert.doesNotMatch(src, /max-old-space-size/);
});

const OOM = [
  'app build$ next build',
  'app build:    Creating an optimized production build ...',
  'app build: <--- Last few GCs --->',
  'app build: FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory',
  'app build: ----- Native stack trace -----',
  'app build: Failed',
  '/Users/x/app:',
  ' ERR_PNPM_RECURSIVE_RUN_FIRST_FAIL  app@0.1.0 build: `next build`',
  'Exit status 134',
  ' ELIFECYCLE  Command failed with exit code 134.',
].join('\n');

test('AC-EZD-2223-4: the first failure line of a build is the out-of-memory line, not pnpm\'s exit line', () => {
  assert.equal(buildFailLine(OOM), 'app build: FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory');
  assert.equal(buildFailLine('app build: Failed to compile.\n\x1b[31mType error: x\x1b[39m\n ELIFECYCLE  Command failed with exit code 1.'), 'app build: Failed to compile.');
  assert.equal(buildFailLine(' ELIFECYCLE  Command failed with exit code 1.'), '');
  assert.equal(buildFailLine(''), '');
});

test('AC-EZD-2223-4: a failed trend build logs its first failure line, then the tail', async () => {
  const h = harness();
  const oom = async (o) => (o.args.includes('build') ? { code: 1, out: OOM, timedOut: false } : { code: 0, out: '', timedOut: false });
  try {
    const r = await runPerfTrend({ ...h.opts, run: oom });
    assert.equal(r.ok, false);
    assert.match(h.logs[0], /^perf trend not recorded: build exited 1: app build: FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory \| /);
    assert.match(h.logs[0], /Command failed with exit code 134/);
  } finally { h.done(); }
});

// AC-EZD-2223-2: no script under scripts/ other than check.mjs and loop/perf-trend.mjs runs the app build (pnpm run
// build or next build), and both of those give it the shared heap. Comments and prompt text do not count as a run.
test('AC-EZD-2223-2: only the gate and the trend run the app build under scripts/, and both give it the heap', () => {
  const runners = [];
  const walk = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== '__tests__') walk(p); continue; }
      if (!/\.(mjs|cjs|js|ts|sh)$/.test(e.name) || /\.test\./.test(e.name)) continue;
      const code = readFileSync(p, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*|#)/.test(l)).join('\n');
      if (/\[\s*'run',\s*'build'\s*\]|['"`](?:pnpm (?:run )?build|next build)\b/.test(code)) runners.push(path.relative(SCRIPTS, p));
    }
  };
  walk(SCRIPTS);
  assert.deepEqual(runners.sort(), ['check.mjs', path.join('loop', 'perf-trend.mjs')]);
});

// AC-EZD-2223-5: the fix is the heap only: the app build script stays `next build` (scripts/tooling pins it), the
// type check inside the build stays on, and the heap env adds nothing but the heap flag.
test('AC-EZD-2223-5: the app build script and its type check are unchanged; the env adds only the heap flag', () => {
  const app = JSON.parse(readFileSync(path.join(SCRIPTS, '../app/package.json'), 'utf8'));
  assert.equal(app.scripts.build, 'next build');
  const cfg = readFileSync(path.join(SCRIPTS, '../app/next.config.ts'), 'utf8');
  assert.doesNotMatch(cfg, /ignoreBuildErrors/);
  assert.deepEqual(buildEnv({}), { NODE_OPTIONS: '--max-old-space-size=8192' });
});
