// The loop's gate run (EZD-1943, audit 2026-11-23 W6). The check timer ends a check that runs past its limit: SIGTERM,
// then SIGKILL 10 s later if it is still running, the same as the claude timer in scripts/loop.mjs. A killed check's
// children (an e2e server, vitest) can keep its output pipes open, so after a kill the run ends on the process exit
// instead of waiting for the pipes to close.
import { spawn } from 'node:child_process';
import { noteSignal } from './signal-log.mjs';

export const KILL_GRACE_MS = 10000;

// EZD-1988: each signal is recorded (scripts/loop/signal-log.mjs) before it is sent; an ended check is not signalled.
function send(p, signal) {
  if (p.exitCode !== null || p.signalCode !== null) return;
  noteSignal({ by: 'loop check timer (scripts/loop/check-run.mjs)', target: p.pid, signal });
  p.kill(signal);
}

// SIGTERM after ms, SIGKILL graceMs later if the child has not exited. Both timers stop when the child exits.
// EZD-2249: with isWaiting (called with the child), only time the child runs counts toward ms: every tickMs the time
// since the last tick goes to `waited` while isWaiting(p) is true, otherwise to `ran`. Without it, one plain timer as before.
export function killAfter(p, ms, graceMs = KILL_GRACE_MS, { isWaiting = null, tickMs = 1000 } = {}) {
  let kill = null;
  let fired = false;
  let ran = 0;
  let waited = 0;
  const fire = () => {
    fired = true;
    send(p, 'SIGTERM');
    kill = setTimeout(() => send(p, 'SIGKILL'), graceMs);
  };
  const started = Date.now();
  let term = null;
  let tick = null;
  if (!isWaiting) term = setTimeout(fire, ms);
  else {
    let last = started;
    tick = setInterval(() => {
      const now = Date.now();
      let w = false;
      try { w = Boolean(isWaiting(p)); } catch { /* an unreadable mark counts as running */ }
      if (w) waited += now - last; else ran += now - last;
      last = now;
      if (ran >= ms) { clearInterval(tick); fire(); }
    }, tickMs);
  }
  const stop = () => { clearTimeout(term); clearInterval(tick); clearTimeout(kill); };
  p.once('exit', stop);
  // ranMs and waitedMs; without isWaiting all the time so far counts as running.
  const times = () => (isWaiting ? { ranMs: ran, waitedMs: waited } : { ranMs: Date.now() - started, waitedMs: 0 });
  return { stop, fired: () => fired, times };
}

// Runs cmd and resolves { code, signal, out, timedOut, ranMs, waitedMs } once, with stdout and stderr joined.
// isWaiting(p), tickMs: EZD-2249, time while isWaiting is true does not count toward timeoutMs (killAfter).
// onSpawn(p): EZD-2058, the loop records the check so a loop-code restart can stop it (scripts/loop/recovery.mjs).
export function runCheck({ cmd, args, cwd, env, timeoutMs, graceMs = KILL_GRACE_MS, pipeWaitMs = 2000, onSpawn, isWaiting = null, tickMs = 1000 }) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { cwd, env, stdio: ['ignore', 'pipe', 'pipe'] });
    if (onSpawn) { try { onSpawn(p); } catch { /* recording must not stop the check */ } }
    let out = '';
    let settled = false;
    p.stdout.on('data', (d) => { out += d; });
    p.stderr.on('data', (d) => { out += d; });
    const timer = killAfter(p, timeoutMs, graceMs, { isWaiting, tickMs });
    const done = (code, signal) => {
      if (settled) return;
      settled = true;
      timer.stop();
      resolve({ code, signal, out, timedOut: timer.fired(), ...timer.times() });
    };
    p.on('close', done);
    p.on('exit', (code, signal) => {
      if (!timer.fired()) return;
      setTimeout(() => { p.stdout.destroy(); p.stderr.destroy(); done(code, signal); }, pipeWaitMs).unref();
    });
    p.on('error', (e) => { out += String(e); done(1, null); });
  });
}
