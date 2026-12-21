// EZD-2210: a failed check prints its failing tests (or, with no test named, its first failure lines) to stdout,
// between the step's FAIL line and its CHECK FAIL line, from the same text it writes to check-failures.log, so a failed
// GitHub check can be read from its job log. The pure helpers are tested on fixture text; the check.mjs cases run the
// real scripts/check.mjs on a scratch folder with stub `pnpm`, `docker` and `lsof` commands (no database, no browser,
// no live service), as scripts/e2e/__tests__/lane-database.test.mjs does.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  BLOCK_END, BLOCK_LINES_HEAD, BLOCK_LINE_LEN, BLOCK_MAX_LINES, BLOCK_MAX_TESTS, BLOCK_TESTS_HEAD,
  databaseFailureText, failureBlock, failureSummary, withoutBlock,
} from '../failure-lines.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CHECK = path.join(ROOT, 'scripts/check.mjs');

// A check-failures.log as check.mjs writes it for a non-database step.
const stepText = (step, cmd, keyLines, tail = keyLines) =>
  `step: ${step}\ncommand: ${cmd}\nfull log: /w/check.log\n\n== failure lines ==\n${keyLines.join('\n')}\n\n== last lines ==\n${tail.join('\n')}\n`;

// Playwright's list reporter output for one failing test on the tablet device project.
const PW = [
  'Running 120 tests using 4 workers',
  '  ✘  12 [devices-tablet] › e2e/editor.spec.ts:44:3 › EZD-500 editor › draws a wall (30.1s)',
  '  1) [devices-tablet] › e2e/editor.spec.ts:44:3 › EZD-500 editor › draws a wall ──────────────',
  '',
  '    Error: expect(locator).toBeVisible() failed',
  '',
  "    Locator: getByRole('button', { name: 'Save' })",
  '    Expected: visible',
  '      42 |',
  "    > 44 |     await expect(page.getByRole('button', { name: 'Save' })).toBeVisible();",
  '        at /home/runner/work/EZ-Draft/EZ-Draft/app/e2e/editor.spec.ts:44:5',
  '',
  '  1 failed',
  '    [devices-tablet] › e2e/editor.spec.ts:44:3 › EZD-500 editor › draws a wall ─────────────',
  '  119 passed (14.0m)',
];
const PW_LINE = 'e2e/editor.spec.ts:44 draws a wall [devices-tablet] :: Error: expect(locator).toBeVisible() failed';

// Vitest output for one failing unit test.
const VT = [
  ' FAIL  src/editor/walls.test.ts > walls > joins two walls at a corner',
  'AssertionError: expected 3 to be 4 // Object.is equality',
  ' ❯ src/editor/walls.test.ts:12:17',
  ' Test Files  1 failed | 40 passed (41)',
];
const VT_LINE = 'src/editor/walls.test.ts:12 joins two walls at a corner :: AssertionError: expected 3 to be 4 // Object.is equality';

const RESET_FAILED = 'failed to reset the lane database: migration 20261201_rooms.sql failed';
const DB_ERR = 'ERROR: relation "public.rooms" does not exist (SQLSTATE 42P01)';

// ---------- AC-1: what the block holds ----------
test('AC-EZD-2210-1 an e2e failure: the block names the spec file:line, the title and the device project, with its first error line', () => {
  const b = failureBlock(stepText('e2e', 'pnpm run test:e2e', PW.filter((l) => /FAIL|Error|failed|Expected/.test(l)), PW));
  assert.deepEqual(b, [BLOCK_TESTS_HEAD, PW_LINE, BLOCK_END]);
});

test('AC-EZD-2210-1 a unit-test failure: the block names the test file and test name, with its first error line', () => {
  assert.deepEqual(failureBlock(stepText('test', 'pnpm run test', VT)), [BLOCK_TESTS_HEAD, VT_LINE, BLOCK_END]);
});

test('AC-EZD-2210-1 a node:test failure: the block names the file:line and title, with the error from its YAML', () => {
  const tap = [
    'not ok 3 - the loop reads the summary',
    '  ---',
    "  location: '/w/scripts/loop/__tests__/x.test.mjs:20:1'",
    "  failureType: 'testCodeFailure'",
    "  error: 'Expected values to be strictly equal:'",
    '  ...',
  ];
  assert.deepEqual(failureBlock(stepText('scripts tests', 'node --test', tap), '/w'),
    [BLOCK_TESTS_HEAD, 'scripts/loop/__tests__/x.test.mjs:20 the loop reads the summary :: Expected values to be strictly equal:', BLOCK_END]);
});

test('AC-EZD-2210-1 a database step failure: the block holds the first error line, then the failure lines', () => {
  const t = databaseFailureText({ step: 'database', command: 'pnpm run db:up', logPath: '/w/check.log',
    keyLines: [RESET_FAILED, DB_ERR, ' ELIFECYCLE  Command failed with exit code 1.'], tail: ['Applying migration 1', RESET_FAILED, DB_ERR] });
  assert.deepEqual(failureBlock(t), [BLOCK_LINES_HEAD, RESET_FAILED, DB_ERR, BLOCK_END]);
});

test('AC-EZD-2210-1 a build error, a busy port and a lane database that stayed down print their first failure lines', () => {
  const build = stepText('build', 'pnpm run build', ['Type error: Property \'x\' does not exist on type \'Wall\'.', 'Failed to compile.']);
  assert.deepEqual(failureBlock(build), [BLOCK_LINES_HEAD, "Type error: Property 'x' does not exist on type 'Wall'.", 'Failed to compile.', BLOCK_END]);
  const busy = 'PORT BUSY: port 3001 is held by pid 4242 (node); not freed';
  assert.deepEqual(failureBlock(`step: e2e\ncommand: free port 3001 before e2e\nfull log: /w/check.log\n\n== failure lines ==\n${busy}\n`),
    [BLOCK_LINES_HEAD, busy, BLOCK_END]);
  const down = 'LANE DATABASE DOWN: Local Supabase is not running: run pnpm db:up';
  assert.deepEqual(failureBlock(`${down}\nstep: e2e\nfull log: /w/check.log\n\n== failure lines ==\n${down}\n\n== last lines ==\nx\n`),
    [BLOCK_LINES_HEAD, down, BLOCK_END]);
});

// ---------- AC-2: the cap ----------
test('AC-EZD-2210-2 more than 20 failing tests: the first 20 are printed, one line says how many were left out, 40 lines at most', () => {
  const lines = [];
  for (let i = 1; i <= 25; i++) lines.push(` FAIL  src/a${i}.test.ts > t${i}`, `AssertionError: ${'word '.repeat(100)}`);
  const b = failureBlock(stepText('test', 'pnpm run test', lines));
  assert.equal(BLOCK_MAX_TESTS, 20);
  assert.equal(BLOCK_MAX_LINES, 40);
  assert.equal(b.length, 20 + 3);
  assert.equal(b[0], BLOCK_TESTS_HEAD);
  assert.match(b[1], /^src\/a1\.test\.ts t1 :: AssertionError: (word )+…$/);
  assert.match(b[20], /^src\/a20\.test\.ts t20 /);
  assert.equal(b[21], '+5 more failing tests left out');
  assert.equal(b.at(-1), BLOCK_END);
  assert.ok(b.length <= BLOCK_MAX_LINES);
  for (const l of b) assert.ok(l.length <= BLOCK_LINE_LEN, l);
});

test('AC-EZD-2210-2 more than 40 failure lines with no test named: 40 lines in all, the last says how many were left out', () => {
  const b = failureBlock(stepText('build', 'pnpm run build', Array.from({ length: 60 }, (_, i) => `error: bad thing ${i + 1}`)));
  assert.equal(b.length, BLOCK_MAX_LINES);
  assert.equal(b[1], 'error: bad thing 1');
  assert.equal(b.at(-2), '+23 more failure lines left out');
  assert.equal(b.at(-1), BLOCK_END);
});

// ---------- AC-5: no secrets ----------
test('AC-EZD-2210-5 a failure line with a secret-looking value is not printed with the value', () => {
  const jwt = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJyb2xlIjoic2VydmljZV9yb2xlIn0.c2lnbmF0dXJlMTIz';
  const lines = [
    ' FAIL  src/server/db.test.ts > db > connects',
    'Error: connect ECONNREFUSED postgresql://postgres:hunter2secret@127.0.0.1:54322/postgres',
    ` FAIL  src/server/env.test.ts > env > reads the key`,
    `AssertionError: expected SUPABASE_SERVICE_ROLE_KEY=${jwt} to be empty`,
    ' FAIL  src/server/ai.test.ts > ai > calls the stub',
    'Error: request failed with Authorization: Bearer sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123',
    ' FAIL  src/server/pw.test.ts > pw > logs in',
    "Error: login failed for password='Tr0ub4dor&3' on user josh",
  ];
  const out = failureBlock(stepText('test', 'pnpm run test', lines)).join('\n');
  for (const secret of ['hunter2secret', jwt, 'eyJhbGci', 'sk-ant-api03-abcdefghijklmnopqrstuvwxyz0123', 'Tr0ub4dor']) {
    assert.ok(!out.includes(secret), `${secret} printed:\n${out}`);
  }
  assert.match(out, /src\/server\/db\.test\.ts connects :: Error: connect ECONNREFUSED postgresql:\/\/\[masked\]@127\.0\.0\.1:54322\/postgres/);
  assert.match(out, /src\/server\/pw\.test\.ts logs in/);
});

test('AC-EZD-2210-5 a printed line never reads as the check result line', () => {
  const b = failureBlock(stepText('scripts tests', 'node --test', ['error: CHECK FAIL at e2e after 3s; details: x']));
  assert.ok(!b.some((l) => /CHECK FAIL at/.test(l)), b.join('\n'));
});

// ---------- AC-4: the build loop reads the same result ----------
// scripts/loop.mjs checkOnce reads pass (/CHECK PASS/ and exit 0), detail (stdout, then check-failures.log) and summary
// (failureSummary) from the check's stdout after withoutBlock; this mirrors it.
function loopRead({ code, out, failures = '', root = '' }) {
  const o = withoutBlock(out);
  const pass = code === 0 && /CHECK PASS/.test(o);
  return { pass, detail: pass ? o.trim() : `${o.trim()}${failures ? `\n${failures.slice(0, 9000)}` : ''}`, summary: pass ? '' : failureSummary({ failures, out: o, root }) };
}
const OLD_OUT = ['ok   install (3s)', 'ok   database (20s)', 'ok   build (200s)', 'ok   database again (15s)', 'FAIL e2e (846s)',
  'CHECK FAIL at e2e after 1165s; details: /w/check-failures.log'].join('\n') + '\n';
const withBlock = (block) => { const ls = OLD_OUT.trimEnd().split('\n'); return [...ls.slice(0, -1), ...block, ls.at(-1)].join('\n') + '\n'; };

test('AC-EZD-2210-4 scripts/loop.mjs takes the block out of the check output before it reads pass, detail and summary', () => {
  const loop = readFileSync(path.join(ROOT, 'scripts/loop.mjs'), 'utf8');
  const body = loop.slice(loop.indexOf('function checkOnce('));
  const strip = body.indexOf('out = withoutBlock(out);');
  assert.ok(strip > 0, 'checkOnce calls withoutBlock');
  assert.ok(strip < body.indexOf('const pass = code === 0 && /CHECK PASS/.test(out);'));
  assert.ok(strip < body.indexOf('let detail = out.trim();'));
  assert.ok(strip < body.indexOf('summary = failureSummary({ failures, out, timedOut, root: cwd })'));
});

test('AC-EZD-2210-4 a red check: the output without the block is the output before EZD-2210, so summary and detail are unchanged', () => {
  const failures = stepText('e2e', 'pnpm run test:e2e', PW);
  const block = failureBlock(failures);
  assert.ok(block.length > 2);
  const out = withBlock(block);
  assert.notEqual(out, OLD_OUT);
  assert.equal(withoutBlock(out), OLD_OUT);
  const now = loopRead({ code: 1, out, failures, root: '/w' });
  assert.deepEqual(now, loopRead({ code: 1, out: OLD_OUT, failures, root: '/w' }));
  assert.equal(now.pass, false);
  assert.equal(now.summary, 'stage e2e; 1 failing test: e2e/editor.spec.ts:44 draws a wall [devices-tablet]');
  assert.equal(now.detail, `${OLD_OUT.trim()}\n${failures}`);
});

test('AC-EZD-2210-4 a lane database that stayed down is still the first failure line and names the summary', () => {
  const down = 'LANE DATABASE DOWN: Local Supabase is not running: run pnpm db:up';
  const failures = `${down}\nstep: e2e\nfull log: /w/check.log\n\n== failure lines ==\n${down}\n\n== last lines ==\nx\n`;
  const out = ['ok   database again (15s)', down, ...failureBlock(failures), 'CHECK FAIL at e2e after 900s; details: /w/check-failures.log'].join('\n');
  assert.equal(out.split('\n').find((l) => /FAIL|DOWN/.test(l)), down);
  const r = loopRead({ code: 1, out, failures });
  assert.equal(r.summary, `stage e2e; ${down}`);
  assert.equal(r.detail.split('\n')[1], down);
  assert.equal(withoutBlock(out), ['ok   database again (15s)', down, 'CHECK FAIL at e2e after 900s; details: /w/check-failures.log'].join('\n'));
});

test('AC-EZD-2210-4 a red check with no check-failures.log: the summary falls back to stdout as before', () => {
  const out = withBlock([BLOCK_LINES_HEAD, 'error: something', BLOCK_END]);
  assert.deepEqual(loopRead({ code: 1, out }), loopRead({ code: 1, out: OLD_OUT }));
  assert.equal(loopRead({ code: 1, out }).summary, 'stage e2e; no failing test named; last line: CHECK FAIL at e2e after 1165s; details: /w/check-failures.log');
});

test('AC-EZD-2210-3 a passing check: no block, and the loop reads pass', () => {
  assert.deepEqual(failureBlock(''), []);
  const out = 'ok   install (3s)\nCHECK PASS in 3s\n';
  assert.equal(withoutBlock(out), out);
  assert.deepEqual(loopRead({ code: 0, out }), { pass: true, detail: out.trim(), summary: '' });
});

// ---------- AC-1, AC-3, AC-6: through check.mjs ----------
const freeTcpPort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.on('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

// fail: 'e2e' | 'test' | 'database' | '' (every step passes).
function scratch(fail) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ezd-2210-'));
  const bin = path.join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(path.join(dir, 'package.json'), '{"name":"scratch","private":true}\n');
  writeFileSync(path.join(dir, 'e2e.out'), `${PW.join('\n')}\n`);
  writeFileSync(path.join(dir, 'test.out'), `${VT.join('\n')}\n`);
  writeFileSync(path.join(dir, 'db.out'), `Applying migration 1\n${RESET_FAILED}\n${DB_ERR}\n`);
  const sh = (name, body) => { const f = path.join(dir, name); writeFileSync(f, `#!/bin/sh\n${body}\n`); chmodSync(f, 0o755); return f; };
  sh('bin/pnpm', [
    'case "$*" in',
    `  *test:e2e) ${fail === 'e2e' ? `cat "${dir}/e2e.out"; exit 1` : 'exit 0'};;`,
    `  *"run test") ${fail === 'test' ? `cat "${dir}/test.out"; exit 1` : 'exit 0'};;`,
    `  *db:up*) ${fail === 'database' ? `cat "${dir}/db.out"; exit 1` : 'exit 0'};;`,
    'esac',
    'exit 0',
  ].join('\n'));
  return { dir, bin, docker: sh('docker-stub', 'exit 0'), lsof: sh('lsof-stub', 'exit 1') };
}

async function runCheck(s, flag) {
  const port = await freeTcpPort();
  return new Promise((resolve) => {
    const env = { ...process.env, PATH: `${s.bin}:${process.env.PATH}`, EZD_LANE: '0', EZD_HEAVY_LOCK: '0',
      EZD_DOCKER_CMD: s.docker, EZD_CHECK_WEB_PORT: String(port), EZD_PORT_LSOF_CMD: s.lsof };
    delete env.NODE_TEST_CONTEXT;
    const p = spawn(process.execPath, [CHECK, s.dir, flag], { cwd: s.dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => resolve({ code, out, lines: out.split('\n').filter(Boolean) }));
  });
}
const read = (s, f) => (existsSync(path.join(s.dir, f)) ? readFileSync(path.join(s.dir, f), 'utf8') : '');
// The lines between the step's FAIL line and the CHECK FAIL line, which must be the last line.
function between(r, step) {
  const at = r.lines.findIndex((l) => new RegExp(`^FAIL ${step} \\(\\d+s\\)$`).test(l));
  assert.ok(at >= 0, r.out);
  assert.match(r.lines.at(-1), new RegExp(`^CHECK FAIL at ${step} after \\d+s; details: `));
  return r.lines.slice(at + 1, -1);
}

test('AC-EZD-2210-1 AC-EZD-2210-6 check.mjs: a failed e2e step prints the failing test before CHECK FAIL, from check-failures.log', async () => {
  const s = scratch('e2e');
  try {
    const r = await runCheck(s, '--part=e2e');
    assert.equal(r.code, 1, r.out);
    const f = read(s, 'check-failures.log');
    assert.match(f, /^step: e2e\ncommand: pnpm -r --if-present --filter !\.\/spikes\/\*\* run test:e2e\nfull log: /);
    assert.deepEqual(between(r, 'e2e'), [BLOCK_TESTS_HEAD, PW_LINE, BLOCK_END]);
    assert.deepEqual(between(r, 'e2e'), failureBlock(f, s.dir));
    assert.equal(loopRead({ code: r.code, out: r.out, failures: f, root: s.dir }).summary,
      'stage e2e; 1 failing test: e2e/editor.spec.ts:44 draws a wall [devices-tablet]');
  } finally { rmSync(s.dir, { recursive: true, force: true }); }
});

test('AC-EZD-2210-1 AC-EZD-2210-6 check.mjs: a failed unit-test step prints the test file and name', async () => {
  const s = scratch('test');
  try {
    const r = await runCheck(s, '--fast');
    assert.equal(r.code, 1, r.out);
    assert.deepEqual(between(r, 'test'), [BLOCK_TESTS_HEAD, VT_LINE, BLOCK_END]);
  } finally { rmSync(s.dir, { recursive: true, force: true }); }
});

test('AC-EZD-2210-1 AC-EZD-2210-6 check.mjs: a failed database step prints its first failure lines; the file is as before', async () => {
  const s = scratch('database');
  try {
    const r = await runCheck(s, '--fast');
    assert.equal(r.code, 1, r.out);
    // The failure lines are the step's key lines: the reset line ("failed"); the SQL line has no key word.
    assert.deepEqual(between(r, 'database'), [BLOCK_LINES_HEAD, RESET_FAILED, BLOCK_END]);
    const f = read(s, 'check-failures.log');
    assert.deepEqual(f.split('\n').slice(0, 3), ['step: database', 'command: pnpm run db:up', `first error: ${RESET_FAILED}`]);
  } finally { rmSync(s.dir, { recursive: true, force: true }); }
});

test('AC-EZD-2210-3 AC-EZD-2210-6 check.mjs: a passing check prints only its ok lines and CHECK PASS', async () => {
  const s = scratch('');
  try {
    const r = await runCheck(s, '--fast');
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(r.lines.map((l) => l.replace(/\(\d+s\)$/, '(Ns)').replace(/in \d+s$/, 'in Ns')),
      ['ok   install (Ns)', 'ok   database (Ns)', 'ok   typecheck (Ns)', 'ok   lint (Ns)', 'ok   test (Ns)', 'CHECK PASS (fast) in Ns']);
    assert.equal(read(s, 'check-failures.log'), '');
  } finally { rmSync(s.dir, { recursive: true, force: true }); }
});
