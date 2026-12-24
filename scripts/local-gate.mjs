#!/usr/bin/env node
// Local gate (Josh 2026-12-24): every check GitHub Actions ran for a release (workflow CI: lint, types, unit, database
// and scripts tests, build, browser tests) runs on this Mac instead, as ONE command, with the same tests and the same
// pass rules. It is the full `node scripts/check.mjs` (no --part, no --fast: the union of the parts CI ran in parallel
// jobs, scripts/loop/check-steps.mjs) on a clean checkout of one commit, and it writes a record of the run.
//
//   node scripts/local-gate.mjs [commit]        run the full check on the commit (default: develop) and record it
//   node scripts/local-gate.mjs --verify <sha>  exit 0 only when a recorded run of exactly that commit passed
//   node scripts/local-gate.mjs --last          print the newest record
//   node scripts/local-gate.mjs --counts <log>  print the test counts of one check.log (the manual CI workflow prints
//                                               them in its job log with this, so a run there can be compared)
//
// Rules:
//   - One run at a time: a second start exits 3 while another local gate is alive (lock in the temp folder).
//   - It runs in its own worktree (.claude/worktrees/LOCAL-GATE), never in the main checkout or a ticket's worktree.
//   - Lane: EZD_LOCAL_GATE_LANE, else the highest lane of vault/build/config.json `lanes` that no running ticket holds
//     (vault/build/state.json). Never lane 0: its web port is 3000, which another app on this Mac uses, and the check
//     stops whatever listens on its lane's web port before the browser tests. No free lane: exit 3.
//   - The build and browser tests take the same heavy slot as the build loop's checks, so they never run beside
//     another lane's build or browser tests beyond `heavy_slots`.
//   - Record: one JSON line per run in vault/build/local-gate.jsonl (commit, start, seconds, lane, the check's exit
//     code, each step with its result and seconds, test counts per step and in total). The run's full log is kept
//     beside it as vault/build/local-gate-logs/<sha>.log. Exit code: the check's own (0 = CHECK PASS).
// Node built-ins only.
import { spawn, spawnSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { countLines, countsByStep, totals } from './local-gate/counts.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const B = path.join(ROOT, 'vault/build');
const RECORD = path.join(B, 'local-gate.jsonl');
const LOGS = path.join(B, 'local-gate-logs');
const WT = path.join(ROOT, '.claude/worktrees/LOCAL-GATE');
const LOCK = path.join(os.tmpdir(), 'ezdraft-local-gate.lock');
const EXIT_BUSY = 3;

const git = (args, cwd = ROOT) => {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8' });
  return { ok: r.status === 0, out: (r.stdout || '').trim(), err: (r.stderr || '').trim() };
};
const readJson = (p, d) => { try { return JSON.parse(readFileSync(p, 'utf8')); } catch { return d; } };
const records = () => (existsSync(RECORD) ? readFileSync(RECORD, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean) : []);
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };

export function pickLane({ env = process.env, config = {}, state = {} } = {}) {
  const own = env.EZD_LOCAL_GATE_LANE;
  if (own !== undefined && own !== '') {
    const n = Number(own);
    if (!Number.isInteger(n) || n < 1) return { error: `EZD_LOCAL_GATE_LANE must be a lane from 1 up (lane 0 uses port 3000), got ${JSON.stringify(own)}` };
    return { lane: n };
  }
  const lanes = (Array.isArray(config.lanes) ? config.lanes : []).map(Number).filter((n) => Number.isInteger(n) && n >= 1);
  const busy = new Set(Object.values(state.running || {}).map((r) => Number(r.lane)));
  const free = lanes.filter((n) => !busy.has(n)).sort((a, b) => b - a);
  if (!free.length) return { error: `no free lane: lanes ${lanes.join(', ') || '(none)'} are all held by running tickets (lane 0 is never used)` };
  return { lane: free[0] };
}

/** `ok   <step> (12s)` and `FAIL <step> (12s)` lines of scripts/check.mjs, in order. */
export function stepResults(stdout) {
  const out = [];
  for (const line of String(stdout ?? '').split('\n')) {
    const m = line.match(/^(ok {2}|FAIL) (.+) \((\d+)s\)$/);
    if (m) out.push({ step: m[2], ok: m[1] !== 'FAIL', secs: Number(m[3]) });
  }
  return out;
}

function show(r) {
  console.log(`local gate ${r.exit === 0 ? 'PASS' : 'FAIL'}: commit ${r.commit} · started ${r.started} · ${r.secs}s · lane ${r.lane} · exit code ${r.exit}`);
  for (const s of r.steps) console.log(`  ${s.ok ? 'ok  ' : 'FAIL'} ${s.step} (${s.secs}s)`);
  for (const l of countLines(r.counts || {})) console.log(`  ${l}`);
}

async function main(argv) {
  if (argv[0] === '--last') {
    const r = records().pop();
    if (!r) { console.log('no local gate run recorded'); return 1; }
    show(r); return 0;
  }
  if (argv[0] === '--counts') {
    if (!argv[1] || !existsSync(argv[1])) { console.log(`local gate: no log at ${JSON.stringify(argv[1] || '')}`); return 2; }
    for (const l of countLines(countsByStep(readFileSync(argv[1], 'utf8')))) console.log(l);
    return 0;
  }
  if (argv[0] === '--verify') {
    const want = git(['rev-parse', '--verify', `${argv[1] || ''}^{commit}`]);
    if (!want.ok) { console.log(`local gate: unknown commit ${JSON.stringify(argv[1] || '')}`); return 2; }
    const r = records().filter((x) => x.commit === want.out).pop();
    if (!r) { console.log(`local gate: no recorded run of ${want.out}`); return 1; }
    show(r);
    return r.exit === 0 ? 0 : 1;
  }
  if (argv[0]?.startsWith('--')) { console.log(`local gate: unknown option ${argv[0]}`); return 2; }

  const sha = git(['rev-parse', '--verify', `${argv[0] || 'develop'}^{commit}`]);
  if (!sha.ok) { console.log(`local gate: unknown commit ${JSON.stringify(argv[0])}`); return 2; }

  // One run at a time.
  const held = readJson(LOCK, null);
  if (held && alive(held.pid)) { console.log(`local gate: another run is going (pid ${held.pid}, commit ${held.commit}, since ${held.started}); one full run at a time`); return EXIT_BUSY; }
  const picked = pickLane({ config: readJson(path.join(B, 'config.json'), {}), state: readJson(path.join(B, 'state.json'), {}) });
  if (picked.error) { console.log(`local gate: ${picked.error}`); return EXIT_BUSY; }
  const started = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  writeFileSync(LOCK, JSON.stringify({ pid: process.pid, commit: sha.out, started }));
  const unlock = () => { try { if (readJson(LOCK, {}).pid === process.pid) rmSync(LOCK); } catch { /* gone */ } };
  process.on('exit', unlock);

  // A clean checkout of exactly that commit.
  const g = existsSync(WT) ? git(['checkout', '-q', '--detach', '--force', sha.out], WT) : git(['worktree', 'add', '-q', '--detach', WT, sha.out]);
  if (!g.ok) { console.log(`local gate: worktree of ${sha.out} failed: ${g.err.slice(0, 300)}`); return 2; }

  console.log(`local gate: full check of ${sha.out} on lane ${picked.lane} in ${WT}`);
  const env = { ...process.env, EZD_LANE: String(picked.lane), EZD_BUILD_ROOT: ROOT, EZD_TICKET: 'LOCAL-GATE' };
  delete env.EZD_E2E_PART;
  const t0 = Date.now();
  let stdout = '';
  const child = spawn(process.execPath, [path.join(WT, 'scripts/check.mjs'), WT], { cwd: WT, env, stdio: ['ignore', 'pipe', 'inherit'] });
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { try { child.kill('SIGTERM'); } catch { /* ended */ } });
  child.stdout.on('data', (d) => { stdout += d; process.stdout.write(d); });
  const exit = await new Promise((resolve) => { child.on('close', (code, signal) => resolve(code ?? (signal ? 1 : 1))); child.on('error', () => resolve(1)); });

  const logText = existsSync(path.join(WT, 'check.log')) ? readFileSync(path.join(WT, 'check.log'), 'utf8') : '';
  const counts = countsByStep(logText);
  const record = { commit: sha.out, started, secs: Math.round((Date.now() - t0) / 1000), lane: picked.lane, exit, steps: stepResults(stdout), counts, total: totals(counts) };
  mkdirSync(LOGS, { recursive: true });
  try { copyFileSync(path.join(WT, 'check.log'), path.join(LOGS, `${sha.out}.log`)); } catch { /* no log written */ }
  appendFileSync(RECORD, `${JSON.stringify(record)}\n`);
  show(record);
  return exit;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.exit(await main(process.argv.slice(2)));
}
