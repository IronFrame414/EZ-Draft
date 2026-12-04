// EZD-2069: a red database stage says why. check-failures.log names the failing command, its first error line and its
// last 40 lines of output (AC-1); the loop.log detail: line names the command and that error line (AC-2). The check.mjs
// cases (AC-3) run the real scripts/check.mjs on a scratch folder with stub `pnpm` and `docker` commands: no database,
// no Docker and no install is started.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DB_TAIL_LINES, databaseFailureText, failureSummary, firstErrorLine, isDatabaseStage } from '../failure-lines.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CHECK = path.join(ROOT, 'scripts/check.mjs');
const ELIFECYCLE = ' ELIFECYCLE  Command failed with exit code 1.';
const RESET_FAILED = 'supabase db reset --local failed (exit 1)';

// ---------- pure helpers ----------
test('the last lines kept for a database stage are 40; database, database again and the Docker check are database stages', () => {
  assert.equal(DB_TAIL_LINES, 40);
  assert.equal(isDatabaseStage('database'), true);
  assert.equal(isDatabaseStage('database again'), true);
  assert.equal(isDatabaseStage('database (Docker check before it)'), true);
  assert.equal(isDatabaseStage('e2e'), false);
  assert.equal(isDatabaseStage('test'), false);
});

test('the first error line is the first error the command printed, never pnpm\'s ELIFECYCLE line or its script echo', () => {
  assert.equal(firstErrorLine([RESET_FAILED, 'ERROR: relation "x" does not exist', ELIFECYCLE]), RESET_FAILED);
  assert.equal(firstErrorLine([ELIFECYCLE, '> ezdraft@ db:up /r', RESET_FAILED]), RESET_FAILED);
  assert.equal(firstErrorLine(['\x1b[31mfailed to inspect container health\x1b[0m']), 'failed to inspect container health');
});

test('a command that printed no error line: its last line that says something; nothing at all: blank', () => {
  assert.equal(firstErrorLine([], ['> ezdraft@ db:up /r', 'Stopping containers...', 'Killed', ELIFECYCLE]), 'Killed');
  assert.equal(firstErrorLine([ELIFECYCLE], [ELIFECYCLE]), '');
});

test('AC-EZD-2069-1 the text names step, command and first error and holds the last 40 lines, not more', () => {
  const tail = Array.from({ length: 55 }, (_, i) => `out ${i + 1}`);
  const text = databaseFailureText({ step: 'database', command: 'pnpm run db:up', logPath: '/w/check.log', keyLines: [RESET_FAILED, ELIFECYCLE], tail });
  const lines = text.split('\n');
  assert.deepEqual(lines.slice(0, 4), ['step: database', 'command: pnpm run db:up', `first error: ${RESET_FAILED}`, 'full log: /w/check.log']);
  const at = lines.indexOf('== last 40 lines of output ==');
  assert.ok(at > 0);
  assert.deepEqual(lines.slice(at + 1).filter(Boolean), tail.slice(15));
});

test('AC-EZD-2069-2 the detail line names the command and its first error line', () => {
  const f = databaseFailureText({ step: 'database again', command: 'pnpm run db:up', logPath: '/w/check.log', keyLines: [RESET_FAILED, ELIFECYCLE], tail: [RESET_FAILED, ELIFECYCLE] });
  assert.equal(failureSummary({ failures: f, out: 'CHECK FAIL at database again after 61s; details: x' }),
    `stage database again; command pnpm run db:up; first error: ${RESET_FAILED}`);
  assert.equal(failureSummary({ failures: f, timedOut: true }),
    `check stopped at its time limit (stage database again); command pnpm run db:up; first error: ${RESET_FAILED}`);
});

test('the five red checks of 2026-11-27 to 11-30 (only the ELIFECYCLE line): the command is named and the line says no error was printed', () => {
  const f = databaseFailureText({ step: 'database', command: 'pnpm run db:up', logPath: '/w/check.log', keyLines: [ELIFECYCLE], tail: [ELIFECYCLE] });
  assert.equal(failureSummary({ failures: f }), 'stage database; command pnpm run db:up; no error line in its output; see check.log');
});

test('a database stage without check-failures.log, and other stages, read as before', () => {
  assert.equal(failureSummary({ failures: '', out: 'CHECK FAIL at database after 3s; details: x' }),
    'stage database; no failing test named; last line: CHECK FAIL at database after 3s; details: x');
  const f = 'step: lint\ncommand: pnpm run lint\nfull log: x\n\n== failure lines ==\nerror: no-unused-vars\n\n== last lines ==\nerror: no-unused-vars\n';
  assert.equal(failureSummary({ failures: f }), 'stage lint; no failing test named; last line: error: no-unused-vars');
});

test('Docker down before the database step: the DOCKER DOWN line stays first and is the first error of `docker info`', () => {
  const down = 'DOCKER DOWN: Docker did not answer `docker info` after starting Docker Desktop and waiting 900 s';
  const f = databaseFailureText({ step: 'database (Docker check before it)', command: 'docker info', logPath: '/w/check.log', first: down });
  assert.equal(f.split('\n')[0], down);
  assert.equal(failureSummary({ failures: f }), `stage database (Docker check before it); command docker info; first error: ${down}`);
});

// ---------- AC-EZD-2069-3: through check.mjs, with a stubbed db:up ----------
// db:up call number `failsOn` prints 50 progress lines, the error, its reason and pnpm's lifecycle line, and exits 1.
function scratch(failsOn) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ezd-2069-'));
  const bin = path.join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(path.join(dir, 'package.json'), '{"name":"scratch","private":true}\n');
  const sh = (name, body) => { const f = path.join(dir, name); writeFileSync(f, `#!/bin/sh\n${body}\n`); chmodSync(f, 0o755); return f; };
  sh('bin/pnpm', [
    `echo "$@" >> "${dir}/pnpm-calls"`,
    'case "$*" in',
    `  *db:up*) echo x >> "${dir}/dbup-calls"; n=$(wc -l < "${dir}/dbup-calls" | tr -d ' ')`,
    `    if [ "$n" -eq ${failsOn} ]; then`,
    '      i=1; while [ $i -le 50 ]; do echo "Applying migration $i"; i=$((i+1)); done',
    `      echo "${RESET_FAILED}"`,
    '      echo "ERROR: relation \\"public.rooms\\" does not exist (SQLSTATE 42P01)"',
    `      echo "${ELIFECYCLE}"`,
    '      exit 1',
    '    fi;;',
    'esac',
    'exit 0',
  ].join('\n'));
  return { dir, bin, docker: sh('docker-stub', `echo "$@" >> "${dir}/docker-calls"; exit 0`) };
}

function runCheck(s, flag) {
  return new Promise((resolve) => {
    const env = { ...process.env, PATH: `${s.bin}:${process.env.PATH}`, EZD_LANE: '0', EZD_HEAVY_LOCK: '0', EZD_DOCKER_CMD: s.docker };
    delete env.NODE_TEST_CONTEXT;
    const p = spawn(process.execPath, [CHECK, s.dir, flag], { cwd: s.dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => resolve({ code, out }));
  });
}
const read = (s, f) => (existsSync(path.join(s.dir, f)) ? readFileSync(path.join(s.dir, f), 'utf8') : '');
const EXPECTED_TAIL = [
  ...Array.from({ length: 37 }, (_, i) => `Applying migration ${i + 14}`),
  RESET_FAILED,
  'ERROR: relation "public.rooms" does not exist (SQLSTATE 42P01)',
  ELIFECYCLE,
];

test('AC-EZD-2069-3 the database stage fails: check-failures.log and the detail line name the command and the error line', async () => {
  const s = scratch(1);
  try {
    const r = await runCheck(s, '--fast');
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /CHECK FAIL at database after \d+s/);
    const f = read(s, 'check-failures.log');
    const lines = f.split('\n');
    assert.deepEqual(lines.slice(0, 3), ['step: database', 'command: pnpm run db:up', `first error: ${RESET_FAILED}`]);
    const at = lines.indexOf('== last 40 lines of output ==');
    assert.ok(at > 0, f);
    assert.deepEqual(lines.slice(at + 1).filter(Boolean), EXPECTED_TAIL);
    assert.equal(EXPECTED_TAIL.length, 40);
    assert.equal(failureSummary({ failures: f, out: r.out, root: s.dir }), `stage database; command pnpm run db:up; first error: ${RESET_FAILED}`);
    // Only the stubs ran: install and db:up through the stub pnpm, `docker info` through the stub docker.
    assert.deepEqual(read(s, 'pnpm-calls').trim().split('\n'), ['install --frozen-lockfile', 'run db:up']);
    assert.deepEqual(read(s, 'docker-calls').trim().split('\n'), ['info']);
  } finally { rmSync(s.dir, { recursive: true, force: true }); }
});

test('AC-EZD-2069-3 the database again stage fails the same way, under its own name', async () => {
  const s = scratch(2);
  try {
    const r = await runCheck(s, '--part=e2e');
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /CHECK FAIL at database again after \d+s/);
    const f = read(s, 'check-failures.log');
    const lines = f.split('\n');
    assert.deepEqual(lines.slice(0, 3), ['step: database again', 'command: pnpm run db:up', `first error: ${RESET_FAILED}`]);
    assert.deepEqual(lines.slice(lines.indexOf('== last 40 lines of output ==') + 1).filter(Boolean), EXPECTED_TAIL);
    assert.equal(failureSummary({ failures: f, out: r.out, root: s.dir }), `stage database again; command pnpm run db:up; first error: ${RESET_FAILED}`);
    assert.doesNotMatch(read(s, 'pnpm-calls'), /test:e2e/);
  } finally { rmSync(s.dir, { recursive: true, force: true }); }
});

test('a step that is not a database step keeps its failure file as before', async () => {
  const s = scratch(0);
  try {
    writeFileSync(path.join(s.bin, 'pnpm'), '#!/bin/sh\ncase "$*" in *typecheck*) echo "error TS2322: bad type"; exit 1;; esac\nexit 0\n');
    const r = await runCheck(s, '--fast');
    assert.equal(r.code, 1, r.out);
    const f = read(s, 'check-failures.log');
    assert.match(f, /^step: typecheck\ncommand: pnpm run typecheck\nfull log: /);
    assert.match(f, /== last lines ==/);
    assert.doesNotMatch(f, /first error:/);
  } finally { rmSync(s.dir, { recursive: true, force: true }); }
});

// AC-EZD-2069-4 (the gate passes): the gate is scripts/check.mjs, which this ticket changed. With every step passing
// (the database step too) it still ends CHECK PASS with exit 0 and leaves no failure text; the gate's scripts tests
// stage runs this file, so a change here that broke the passing path would turn the gate red.
test('AC-EZD-2069-4 with the database step and every other step passing, check.mjs ends CHECK PASS and writes no failure text', async () => {
  const s = scratch(0);
  try {
    const r = await runCheck(s, '--fast');
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /^ok {3}database \(\d+s\)$/m);
    assert.match(r.out, /^CHECK PASS \(fast\) in \d+s$/m);
    assert.doesNotMatch(r.out, /FAIL/);
    assert.equal(read(s, 'check-failures.log'), '');
    assert.deepEqual(read(s, 'pnpm-calls').trim().split('\n'),
      ['install --frozen-lockfile', 'run db:up', 'run typecheck', 'run lint', '-r --if-present --filter !./spikes/** run test']);
  } finally { rmSync(s.dir, { recursive: true, force: true }); }
});
