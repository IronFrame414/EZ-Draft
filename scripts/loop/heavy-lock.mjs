// Heavy-check slots (2026-11-16; Josh 2026-11-20). The build, scripts tests and e2e stretch of scripts/check.mjs runs on
// at most `slots()` lanes at once. Slot 1 is <base>, slot n is <base>.n; each is a directory holding a `pid` file, and a
// slot whose process is gone is taken back. Node built-ins only.
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { pidAlive } from './pid.mjs';

export const slotPath = (base, i) => (i === 0 ? base : `${base}.${i + 1}`);

// Reads heavy_slots from a config file; anything missing or out of range is 1.
export function slotsFrom(configFile) {
  try {
    const n = Number(JSON.parse(readFileSync(configFile, 'utf8')).heavy_slots);
    return Number.isInteger(n) && n >= 1 && n <= 4 ? n : 1;
  } catch { return 1; }
}

// One attempt: the slot path taken, or null when every slot is held by a live process.
export function tryTake(base, slots, label, pid = process.pid) {
  for (let i = 0; i < slots; i++) {
    const lock = slotPath(base, i);
    for (let tries = 0; tries < 2; tries++) {
      try { mkdirSync(lock); writeFileSync(path.join(lock, 'pid'), `${pid} ${label}\n`); return lock; } catch (e) {
        if (e.code !== 'EEXIST') throw e;
        let holder = 0;
        try { holder = Number(readFileSync(path.join(lock, 'pid'), 'utf8').split(' ')[0]); } catch { /* being written */ }
        if (holder && !pidAlive(holder)) { rmSync(lock, { recursive: true, force: true }); continue; }
        break;
      }
    }
  }
  return null;
}

export function release(lock) { if (lock) rmSync(lock, { recursive: true, force: true }); }

// Holders now, for the heartbeat: one line per held slot.
export function holders(base, max = 4) {
  const out = [];
  for (let i = 0; i < max; i++) {
    const f = path.join(slotPath(base, i), 'pid');
    if (!existsSync(f)) continue;
    try { out.push(readFileSync(f, 'utf8').trim()); } catch { /* released between the check and the read */ }
  }
  return out;
}

// EZD-2204 (overwatch 2026-12-20): the ticket holding the merge turn (state.json `merge_turn`, EZD-2060) gets the next
// free slot ahead of other waiting lanes. Each waiting check leaves a marker <base>.waiting/<pid> holding its ticket;
// while the turn holder's marker is there (and its process lives), every other waiting lane leaves free slots alone.
// Only the order of waiting lanes changes: a held slot is never taken back from a live check, and the cap stays `slots`.
export const waitDir = (base) => `${base}.waiting`;

export function markWaiting(base, ticket, pid = process.pid) {
  mkdirSync(waitDir(base), { recursive: true });
  writeFileSync(path.join(waitDir(base), String(pid)), `${ticket || ''}\n`);
}

export function unmarkWaiting(base, pid = process.pid) { rmSync(path.join(waitDir(base), String(pid)), { force: true }); }

// The ticket holding the merge turn in a state.json, or '' when none (or the file cannot be read).
export function turnHolder(stateFile) {
  try { return String(JSON.parse(readFileSync(stateFile, 'utf8'))?.merge_turn?.ticket || ''); } catch { return ''; }
}

// True while a live process waits for a slot for ticket `holder`. Markers of ended processes are removed.
export function holderWaits(base, holder) {
  if (!holder) return false;
  let names = [];
  try { names = readdirSync(waitDir(base)); } catch { return false; }
  for (const n of names) {
    const pid = Number(n);
    const f = path.join(waitDir(base), n);
    if (!pid || !pidAlive(pid)) { rmSync(f, { force: true }); continue; }
    let t = '';
    try { t = readFileSync(f, 'utf8').trim(); } catch { continue; }
    if (t === holder) return true;
  }
  return false;
}

// One attempt for a waiting check of `ticket`: null while another ticket holds the merge turn and its check waits for
// a slot too (that check goes first); otherwise tryTake.
export function takeInTurn(base, slots, label, { ticket, holder, pid = process.pid } = {}) {
  if (holder && holder !== ticket && holderWaits(base, holder)) return null;
  return tryTake(base, slots, label, pid);
}

// The loop.log line for a check that waited for a slot.
export const waitLine = ({ ticket, held, secs }) =>
  `${ticket || 'unknown ticket'} waited ${secs}s for a heavy-check slot (${held ? 'held the merge turn' : 'did not hold the merge turn'})`;

// EZD-2249 (overwatch 2027-01-02): a check's 90 minute limit counts only the time it runs, not the time it waits here.
// The base path both scripts/check.mjs and the loop's check timer use (os.tmpdir() read at call time, so TMPDIR holds).
export const heavyLockBase = () => path.join(os.tmpdir(), 'ezdraft-check-heavy.lock');
// A waiting check rewrites its marker on every poll (5 s by default); a marker not rewritten for this long is left
// behind (the check hung or ended without removing it), and the check's clock runs again.
export const WAIT_STALE_MS = 60000;

// True while process `pid` waits for a slot: its marker is there, was rewritten within staleMs, and the process lives.
export function waitingNow(base, pid, { staleMs = WAIT_STALE_MS, now = Date.now() } = {}) {
  if (!pid) return false;
  try {
    if (now - statSync(path.join(waitDir(base), String(pid))).mtimeMs > staleMs) return false;
  } catch { return false; }
  return pidAlive(pid);
}
