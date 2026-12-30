// 2026-12-29: typecheck, lint and the app build each need gigabytes; run together across lanes they left the Mac without
// free memory and it panicked. scripts/check.mjs runs one of them at a time on this Mac, whatever heavy_slots says.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { release, tryTake } from '../heavy-lock.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');

function fixture() {
  const d = mkdtempSync(path.join(os.tmpdir(), 'ezd-memory-lock-'));
  const work = path.join(d, 'work');
  const bin = path.join(d, 'bin');
  const tmpdir = path.join(d, 'tmp');
  for (const p of [bin, tmpdir, path.join(work, 'app/test-harness/net-guard'), path.join(work, 'scripts/loop/__tests__')]) mkdirSync(p, { recursive: true });
  writeFileSync(path.join(work, 'app/test-harness/net-guard/preload.mjs'), '');
  writeFileSync(path.join(work, 'scripts/loop/__tests__/empty.test.mjs'), '');
  writeFileSync(path.join(work, 'package.json'), '{}\n');
  const record = path.join(d, 'record.txt');
  writeFileSync(record, '');
  const lock = path.join(tmpdir, 'ezdraft-check-memory.lock');
  // pnpm stub: writes the step and the process holding the memory lock while the step runs.
  writeFileSync(path.join(bin, 'pnpm'), `#!${process.execPath}
const { appendFileSync, readFileSync } = require('node:fs');
let pid = 'none';
try { pid = readFileSync(process.env.PROBE_LOCK + '/pid', 'utf8').split(' ')[0]; } catch {}
const step = process.argv.slice(2).filter((a) => !a.startsWith('-') && !a.includes('/') && a !== 'run').join(' ');
appendFileSync(process.env.PROBE_RECORD, step + ' ' + pid + '\\n');
if (step === process.env.PROBE_FAIL) process.exit(1);
`);
  writeFileSync(path.join(bin, 'docker'), '#!/bin/sh\nexit 0\n');
  writeFileSync(path.join(bin, 'lsof-none'), '#!/bin/sh\nexit 1\n');
  for (const f of ['pnpm', 'docker', 'lsof-none']) chmodSync(path.join(bin, f), 0o755);
  const env = { ...process.env, PATH: `${bin}:${process.env.PATH}`, TMPDIR: tmpdir, EZD_BUILD_ROOT: work, EZD_LANE: '0',
    EZD_DOCKER_CMD: path.join(bin, 'docker'), EZD_PORT_LSOF_CMD: path.join(bin, 'lsof-none'), EZD_CHECK_WEB_PORT: '59971',
    EZD_HEAVY_POLL_MS: '100', PROBE_RECORD: record, PROBE_LOCK: lock };
  delete env.EZD_HEAVY_LOCK;
  delete env.NODE_TEST_CONTEXT;
  const run = (args = [], extra = {}) => {
    const p = spawn(process.execPath, [path.join(ROOT, 'scripts/check.mjs'), work, ...args], { cwd: work, env: { ...env, ...extra }, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    p.stdout.on('data', (b) => { out += b; });
    p.stderr.on('data', (b) => { out += b; });
    return { pid: String(p.pid), out: () => out, done: new Promise((resolve) => p.on('close', (code) => resolve({ code, out }))) };
  };
  return { d, lock, run, steps: () => readFileSync(record, 'utf8').trim().split('\n').filter(Boolean) };
}

test('typecheck, lint and build hold the memory lock; the other steps do not', async () => {
  const f = fixture();
  try {
    const c = f.run();
    const r = await c.done;
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(f.steps().map((s) => s.replace(` ${c.pid}`, ' check')), [
      'install none', 'db:up none', 'typecheck check', 'lint check', 'test none', 'build check', 'db:up none', 'test:e2e none',
    ]);
    assert.equal(existsSync(f.lock), false, 'the lock is free after the check');
  } finally { rmSync(f.d, { recursive: true, force: true }); }
});

test('while another lane runs a memory-heavy step, typecheck waits for it', async () => {
  const f = fixture();
  const other = tryTake(f.lock, 1, 'other lane', process.pid);
  try {
    const c = f.run(['--fast']);
    const until = Date.now() + 60000;
    while (!/typecheck waits for it/.test(c.out()) && Date.now() < until) await new Promise((r) => setTimeout(r, 50));
    assert.match(c.out(), /typecheck waits for it/);
    assert.ok(!f.steps().some((s) => s.startsWith('typecheck')), 'typecheck has not started');
    release(other);
    const r = await c.done;
    assert.equal(r.code, 0, r.out);
    assert.ok(f.steps().includes(`typecheck ${c.pid}`));
  } finally { release(other); rmSync(f.d, { recursive: true, force: true }); }
});

test('a failed memory-heavy step gives the lock back', async () => {
  const f = fixture();
  try {
    const r = await f.run(['--fast'], { PROBE_FAIL: 'typecheck' }).done;
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /CHECK FAIL at typecheck/);
    assert.equal(existsSync(f.lock), false);
  } finally { rmSync(f.d, { recursive: true, force: true }); }
});
