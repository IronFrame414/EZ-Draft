// EZD-2047: a lane database that stops answering during e2e is reported and retried, not blamed on the ticket.
// The config error (AC-1) is tested on the pure helper; the retry (AC-2, AC-3) runs the real scripts/check.mjs
// --part=e2e on a scratch folder with stub `pnpm`, `docker` and `lsof` commands. Nothing here starts or stops the real
// database, Docker or launchd service (AC-EZD-2047-4: stubs only; timing limits unchanged).
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { laneDatabaseCause, stackReadError } from '../lane-database.mjs';
import { failureSummary } from '../../loop/failure-lines.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const CHECK = path.join(ROOT, 'scripts/check.mjs');
const RETRY = 'LANE DATABASE: e2e lost the lane database; ran db:up and reran e2e';

// ---------- AC-EZD-2047-1: the config error ----------
test('a failed read names the command, its exit code and the first stderr lines, on one line', () => {
  const m = stackReadError('supabase status -o json', { status: 1, signal: null, stderr: 'failed to inspect container health\nError: No such container: supabase_db_ezdraft_lane2\n' });
  assert.equal(m, 'Local Supabase is not running: run pnpm db:up (supabase status -o json exited 1; stderr: failed to inspect container health | Error: No such container: supabase_db_ezdraft_lane2)');
  assert.ok(!m.includes('\n'));
});

test('local.mjs past its own time limit reads as "timed out"', () => {
  const m = stackReadError('scripts/db/local.mjs env', { status: 1, signal: null, stderr: 'supabase status -o json did not finish within 2 min: killed it (SIGKILL)\n' });
  assert.equal(m, 'Local Supabase is not running: run pnpm db:up (scripts/db/local.mjs env timed out; stderr: supabase status -o json did not finish within 2 min: killed it (SIGKILL))');
  assert.match(stackReadError('scripts/db/local.mjs env', { status: null, signal: 'SIGKILL', stderr: '' }), /scripts\/db\/local\.mjs env timed out; no stderr\)$/);
  assert.match(stackReadError('x', { status: null, error: { code: 'ETIMEDOUT' }, stderr: '' }), /\(x timed out; no stderr\)$/);
});

test('only the first 3 stderr lines are kept; colour codes and blank lines are dropped', () => {
  const m = stackReadError('scripts/db/local.mjs env', { status: 1, stderr: '\x1b[31ma\x1b[0m\n\nb\nc\nd\n' });
  assert.equal(m, 'Local Supabase is not running: run pnpm db:up (scripts/db/local.mjs env exited 1; stderr: a | b | c | …)');
});

test('the cause is lifted from Playwright output without its indent, colour or "Error: "', () => {
  assert.equal(laneDatabaseCause('ok\n    \x1b[31mError: Local Supabase is not running: run pnpm db:up (x exited 1; no stderr)\x1b[0m\n'),
    'Local Supabase is not running: run pnpm db:up (x exited 1; no stderr)');
  assert.equal(laneDatabaseCause('  1 failed\n  [desktop] › e2e/a.spec.ts:3:5 › a › b\n'), null);
});

// ---------- AC-EZD-2047-2, AC-EZD-2047-3, AC-EZD-2047-4: the retry in check.mjs ----------
const LOST = 'Error: Local Supabase is not running: run pnpm db:up (scripts/db/local.mjs env exited 1; stderr: supabase status failed (exit 1))';
const PW_FAIL = (title) => [
  `  1) [desktop] › e2e/projects.spec.ts:12:5 › EZD-100 projects › ${title} ─────`,
  '  1 failed',
  `    [desktop] › e2e/projects.spec.ts:12:5 › EZD-100 projects › ${title} ─────`,
];
const BODIES = {
  pass: ['  1 passed'],
  lost: [`    ${LOST}`, ...PW_FAIL('the list shows')],
  other: ['    Error: expect(received).toBe(expected)', ...PW_FAIL('the list shows')],
};

const freeTcpPort = () => new Promise((resolve, reject) => {
  const s = net.createServer();
  s.on('error', reject);
  s.listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => resolve(port)); });
});

// e2e: one of BODIES per e2e call, in order. dbUpFailsOn: the db:up call (1-based) that fails, 0 = none.
function scratch(e2e, { dbUpFailsOn = 0 } = {}) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ezd-2047-'));
  const bin = path.join(dir, 'bin');
  mkdirSync(bin);
  writeFileSync(path.join(dir, 'package.json'), '{"name":"scratch","private":true}\n');
  const sh = (name, body) => { const f = path.join(dir, name); writeFileSync(f, `#!/bin/sh\n${body}\n`); chmodSync(f, 0o755); return f; };
  e2e.forEach((kind, i) => {
    writeFileSync(path.join(dir, `e2e-${i + 1}.out`), `${BODIES[kind].join('\n')}\n`);
    writeFileSync(path.join(dir, `e2e-${i + 1}.code`), kind === 'pass' ? '0' : '1');
  });
  sh('bin/pnpm', [
    `echo "$@" >> "${dir}/pnpm-calls"`,
    'case "$*" in',
    `  *test:e2e*) echo x >> "${dir}/e2e-calls"; n=$(wc -l < "${dir}/e2e-calls" | tr -d ' '); cat "${dir}/e2e-$n.out"; exit $(cat "${dir}/e2e-$n.code");;`,
    `  *db:up*) echo x >> "${dir}/dbup-calls"; n=$(wc -l < "${dir}/dbup-calls" | tr -d ' '); if [ "$n" -eq ${dbUpFailsOn} ]; then echo "supabase start failed (exit 1)" >&2; exit 1; fi;;`,
    'esac',
    'exit 0',
  ].join('\n'));
  return { dir, bin, docker: sh('docker-stub', 'exit 0'), lsof: sh('lsof-stub', 'exit 1') };
}

async function runCheck(s) {
  const port = await freeTcpPort();
  return new Promise((resolve) => {
    const env = { ...process.env, PATH: `${s.bin}:${process.env.PATH}`, EZD_LANE: '0', EZD_HEAVY_LOCK: '0',
      EZD_DOCKER_CMD: s.docker, EZD_CHECK_WEB_PORT: String(port), EZD_PORT_LSOF_CMD: s.lsof };
    delete env.NODE_TEST_CONTEXT;
    const p = spawn(process.execPath, [CHECK, s.dir, '--part=e2e'], { cwd: s.dir, env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    p.on('close', (code) => resolve({ code, out, lines: out.split('\n').filter(Boolean) }));
  });
}
const count = (s, f) => (existsSync(path.join(s.dir, f)) ? readFileSync(path.join(s.dir, f), 'utf8').trim().split('\n').filter(Boolean).length : 0);
const failures = (s) => readFileSync(path.join(s.dir, 'check-failures.log'), 'utf8');
const firstFailure = (r) => r.lines.find((l) => /FAIL|DOWN/.test(l));

test('AC-EZD-2047-4 e2e passes at once: no db:up retry, no rerun, no LANE DATABASE line', async () => {
  const s = scratch(['pass']);
  try {
    const r = await runCheck(s);
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /CHECK PASS \(part e2e\)/);
    assert.equal(count(s, 'e2e-calls'), 1);
    assert.equal(count(s, 'dbup-calls'), 2, 'database and database again only');
    assert.doesNotMatch(r.out, /LANE DATABASE/);
  } finally { rmSync(s.dir, { recursive: true, force: true }); }
});

test('AC-EZD-2047-2 AC-EZD-2047-4 e2e loses the database once: db:up runs once more, e2e reruns once and passes, the line is printed once', async () => {
  const s = scratch(['lost', 'pass']);
  try {
    const r = await runCheck(s);
    assert.equal(r.code, 0, r.out);
    assert.equal(count(s, 'e2e-calls'), 2);
    assert.equal(count(s, 'dbup-calls'), 3);
    assert.equal(r.lines.filter((l) => l === RETRY).length, 1, r.out);
    assert.equal(r.lines.filter((l) => /LANE DATABASE/.test(l)).length, 1, r.out);
    assert.match(r.out, /CHECK PASS/);
    assert.equal(firstFailure(r), undefined, 'no FAIL line on a check that passed');
  } finally { rmSync(s.dir, { recursive: true, force: true }); }
});

test('AC-EZD-2047-3 AC-EZD-2047-4 e2e loses the database twice: LANE DATABASE DOWN with the cause is the first failure line and in check-failures.log', async () => {
  const s = scratch(['lost', 'lost']);
  try {
    const r = await runCheck(s);
    assert.equal(r.code, 1, r.out);
    assert.equal(count(s, 'e2e-calls'), 2, 'one rerun only');
    assert.equal(count(s, 'dbup-calls'), 3);
    const cause = LOST.replace(/^Error: /, '');
    assert.equal(firstFailure(r), `LANE DATABASE DOWN: ${cause}`);
    assert.match(r.lines.at(-1), /^CHECK FAIL at e2e /);
    const f = failures(s);
    assert.equal(f.split('\n')[0], `LANE DATABASE DOWN: ${cause}`);
    assert.match(f, /^step: e2e$/m);
    assert.equal(failureSummary({ failures: f, out: r.out }), `stage e2e; LANE DATABASE DOWN: ${cause}`);
  } finally { rmSync(s.dir, { recursive: true, force: true }); }
});

test('AC-EZD-2047-3 the retry db:up fails: no rerun, LANE DATABASE DOWN names the db:up failure and the cause', async () => {
  const s = scratch(['lost', 'pass'], { dbUpFailsOn: 3 });
  try {
    const r = await runCheck(s);
    assert.equal(r.code, 1, r.out);
    assert.equal(count(s, 'e2e-calls'), 1, 'no rerun');
    assert.doesNotMatch(r.out, /LANE DATABASE: /);
    const first = firstFailure(r);
    const cause = LOST.replace(/^Error: /, '');
    assert.equal(first, `LANE DATABASE DOWN: ${cause}; db:up failed again (exit 1: supabase start failed (exit 1))`);
    assert.equal(failures(s).split('\n')[0], first);
    assert.equal(failureSummary({ failures: failures(s), out: r.out }), `stage e2e; ${first}`);
  } finally { rmSync(s.dir, { recursive: true, force: true }); }
});

test('AC-EZD-2047-2 AC-EZD-2047-4 e2e fails for another reason: no rerun, the failing test is reported as before', async () => {
  const s = scratch(['other', 'pass']);
  try {
    const r = await runCheck(s);
    assert.equal(r.code, 1, r.out);
    assert.equal(count(s, 'e2e-calls'), 1, 'no rerun');
    assert.equal(count(s, 'dbup-calls'), 2, 'no db:up retry');
    assert.doesNotMatch(r.out, /LANE DATABASE/);
    assert.match(firstFailure(r), /^FAIL e2e \(\d+s\)$/);
    assert.equal(failureSummary({ failures: failures(s), out: r.out }),
      'stage e2e; 1 failing test: e2e/projects.spec.ts:12 the list shows [desktop]');
  } finally { rmSync(s.dir, { recursive: true, force: true }); }
});

test('AC-EZD-2047-3 the database is lost once, then the rerun fails a test: that test is reported, not LANE DATABASE DOWN', async () => {
  const s = scratch(['lost', 'other']);
  try {
    const r = await runCheck(s);
    assert.equal(r.code, 1, r.out);
    assert.equal(count(s, 'e2e-calls'), 2);
    assert.equal(r.lines.filter((l) => l === RETRY).length, 1, r.out);
    assert.doesNotMatch(r.out, /LANE DATABASE DOWN/);
    assert.match(firstFailure(r), /^FAIL e2e \(\d+s\)$/);
    const f = failures(s);
    assert.doesNotMatch(f, /Local Supabase is not running/, 'the failure lines are the rerun\'s');
    assert.equal(failureSummary({ failures: f, out: r.out }), 'stage e2e; 1 failing test: e2e/projects.spec.ts:12 the list shows [desktop]');
  } finally { rmSync(s.dir, { recursive: true, force: true }); }
});
