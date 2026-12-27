// EZD-2224: never-ending helper programs for tests (CPU-load hogs, lock holders, sleepers) that cannot outlive
// the test that started them. A test stops its helpers in its own finally block, which does not run when the test
// process is killed (time limit, SIGTERM, SIGKILL); these helpers then end by themselves:
// - parent watch (AC-EZD-2224-1): the helper remembers the pid that started it (process.ppid at start) and exits
//   once that pid is gone, checked every CHECK_MS, well inside the 10 s the ticket allows;
// - lifetime cap (AC-EZD-2224-2): the helper exits after capMs even while its parent lives (default 120 s).
// Plain JavaScript so the vitest files (allowJs) and the node --test files in scripts/ import the same module.
import { spawn } from 'node:child_process';

export const DEFAULT_CAP_MS = 120_000;
export const CHECK_MS = 100;

const cap = (capMs) => {
  const n = Math.floor(Number(capMs));
  if (!Number.isFinite(n) || n <= 0 || n > DEFAULT_CAP_MS) throw new Error(`capMs must be 1..${DEFAULT_CAP_MS}, got ${capMs}`);
  return n;
};

// The parent check, as code. kill(pid, 0) throws ESRCH once the pid is gone (EPERM means it lives under another
// user). A parent gone before the helper started leaves it with ppid 1, which counts as gone.
const GONE = "((p)=>{if(p<=1)return true;try{process.kill(p,0);return false}catch(e){return e.code==='ESRCH'}})";

/**
 * Code that keeps a process alive, idle, until its parent is gone or the cap passes. It stands in for the old
 * `setInterval(() => {}, 1000)`; code before it (a SIGTERM handler, a lock taken) keeps working as it did.
 * @param {number} [capMs]
 * @returns {string}
 */
export function idleGuard(capMs = DEFAULT_CAP_MS) {
  const ms = cap(capMs);
  return `;{const __P=process.ppid,__E=Date.now()+${ms},__g=${GONE};` +
    `setInterval(()=>{if(__g(__P)||Date.now()>=__E)process.exit(0)},${CHECK_MS})};`;
}

/**
 * A program that keeps one core busy (the old `for(;;){}`) and checks its parent and its cap every CHECK_MS of
 * busy time. Timers never run inside a busy loop, so the checks sit in the loop itself.
 * @param {number} [capMs]
 * @returns {string}
 */
export function busyProgram(capMs = DEFAULT_CAP_MS) {
  const ms = cap(capMs);
  return `const __P=process.ppid,__E=Date.now()+${ms},__g=${GONE};` +
    `for(;;){const t=Date.now()+${CHECK_MS};while(Date.now()<t){}if(__g(__P)||Date.now()>=__E)process.exit(0)}`;
}

/**
 * Starts `count` CPU-load helpers. The caller still stops them by pid (kill()) in its finally block.
 * @param {number} count
 * @param {{ capMs?: number }} [opts]
 * @returns {import('node:child_process').ChildProcess[]}
 */
export function startCpuHogs(count, { capMs = DEFAULT_CAP_MS } = {}) {
  const code = busyProgram(capMs);
  const hogs = [];
  for (let i = 0; i < count; i++) hogs.push(spawn(process.execPath, ['-e', code], { stdio: 'ignore' }));
  return hogs;
}

/**
 * Starts one idle helper (a live pid for lock-owner tests). The caller still stops it by pid.
 * @param {{ capMs?: number }} [opts]
 * @returns {import('node:child_process').ChildProcess}
 */
export function startSleeper({ capMs = DEFAULT_CAP_MS } = {}) {
  return spawn(process.execPath, ['-e', idleGuard(capMs)], { stdio: 'ignore' });
}
