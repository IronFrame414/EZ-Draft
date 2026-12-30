#!/usr/bin/env node
// Tickets finished per day with one, two or more tickets running at once (Josh 2026-12-30: compare 1 lane with 2,
// finish in about 3 days). Read-only: reads vault/build/loop.log and state.json.
//   node vault/tools/lane-pace.mjs [--since <ISO>] [--until <ISO>]
// Each merged ticket is one unit of work, spread evenly from its last START to its MERGED line, so a ticket that ran
// partly beside another counts partly for each. Time when a ticket that has not merged yet was running is left out.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export function pace(log, since, until) {
  const last = {}; const runs = []; let merged = 0;
  for (const l of log.split('\n')) {
    const m = l.match(/^\[([^\]]+)\] (START|MERGED) (EZD-\w+)/);
    if (!m) continue;
    const t = Date.parse(m[1]);
    if (t > until) break;
    if (m[2] === 'START') last[m[3]] = t;
    else { if (t >= since) merged++; if (last[m[3]] !== undefined) { runs.push({ a: last[m[3]], b: t }); delete last[m[3]]; } }
  }
  const open = Object.values(last).map((a) => ({ a, b: until, open: true }));
  const all = [...runs, ...open].filter((r) => r.b > since);
  const cuts = [...new Set([since, until, ...all.flatMap((r) => [r.a, r.b])])].filter((t) => t >= since && t <= until).sort((x, y) => x - y);
  const by = {};
  for (let i = 0; i + 1 < cuts.length; i++) {
    const [a, b] = [cuts[i], cuts[i + 1]];
    const on = all.filter((r) => r.a <= a && r.b >= b);
    if (!on.length || on.some((r) => r.open)) continue;
    const x = (by[on.length] ??= { hours: 0, tickets: 0 });
    x.hours += (b - a) / 36e5;
    for (const r of on) x.tickets += (b - a) / (r.b - r.a);
  }
  return { merged, hours: (until - since) / 36e5, by };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (n) => { const i = process.argv.indexOf(n); return i > 0 ? Date.parse(process.argv[i + 1]) : NaN; };
  const until = arg('--until') || Date.now();
  const since = arg('--since') || until - 24 * 36e5;
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const p = pace(readFileSync(path.join(root, 'vault/build/loop.log'), 'utf8'), since, until);
  console.log(`merged ${p.merged} in ${p.hours.toFixed(1)} h = ${(p.merged / p.hours * 24).toFixed(1)} a day`);
  for (const [n, x] of Object.entries(p.by)) console.log(`${n} running: ${x.tickets.toFixed(1)} tickets in ${x.hours.toFixed(1)} h = ${(x.tickets / x.hours * 24).toFixed(1)} a day`);
}
