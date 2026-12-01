// EZD-2052: the shared React commit count for the "no React commit" browser tests (selection.spec.ts B5, B9;
// status-bar.spec.ts EZD-219 B4; drawing-tools.spec.ts EZD-210b B9 and the EZD-1976 tests).
//
// The stray commit those tests caught under load (EZD-2052 AC-1): a download the page started before the measured
// window and that answered inside it. Traced in EZD-208b B9 with chunk and API answers slowed 0.4 to 2 s: the one
// commit after the old settle read was the editor's lazy inspector part (shared/lazy-part.tsx `useLazy` setting its
// module, editor-lazy-parts.tsx LazyInspectorPanel), whose chunk the click on the door asked for. The old settle (two
// equal commit counts 100 ms apart) passes while that download is still on the wire, so a busy machine moves its
// answer, and its commit, among the counted moves.
//
// The settle here is the old one plus one condition: no request the page started is still in flight, at both reads
// and between them (none started). A late load then commits before the count is taken, never inside the window.
// Same interval (100 ms) and the same limit (5000 ms); the count must still equal before exactly.
import path from 'node:path';
import { existsSync } from 'node:fs';
import type { Page, Request } from '@playwright/test';

type Perf = {
  commits: number;
  traceCommits: boolean;
  commitLog: { n: number; t: number; first?: unknown[]; error?: string }[];
};
type W = { __EZD_PERF__: Perf };

type Requests = { pending: Set<Request>; started: Request[] };
const requestsOf = new WeakMap<Page, Requests>();

// Repo root: the nearest folder upward from the working directory holding pnpm-workspace.yaml.
function repoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) throw new Error('no pnpm-workspace.yaml above ' + process.cwd());
    dir = up;
  }
}

/**
 * Installs the commit count hook of scripts/perf/page-hooks.browser.js with its commit trace on, and starts
 * following the page's requests. Call before the page loads.
 */
export async function traceCommits(page: Page): Promise<void> {
  if (!requestsOf.has(page)) {
    const r: Requests = { pending: new Set(), started: [] };
    requestsOf.set(page, r);
    page.on('request', (q) => {
      r.pending.add(q);
      r.started.push(q);
    });
    page.on('requestfinished', (q) => r.pending.delete(q));
    page.on('requestfailed', (q) => r.pending.delete(q));
    // A request the page left behind by moving to a new document (the Projects page's reads when the editor opens)
    // never reports an end; it can no longer answer into this page, so it is not waited for.
    page.on('framenavigated', (f) => {
      if (f === page.mainFrame()) r.pending.clear();
    });
  }
  await page.addInitScript({
    path: path.join(repoRoot(), 'scripts', 'perf', 'page-hooks.browser.js'),
  });
  await page.addInitScript(() => {
    (window as unknown as W).__EZD_PERF__.traceCommits = true;
  });
}

/** The React commit count now. */
export const commitCount = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as W).__EZD_PERF__.commits);

/** Who committed after commit number n: one line per commit, naming the components that rendered first. */
export const commitsAfter = (page: Page, n: number): Promise<string[]> =>
  page.evaluate(
    (from) =>
      (window as unknown as W).__EZD_PERF__.commitLog
        .filter((c) => c.n > from)
        .map((c) => JSON.stringify(c)),
    n,
  );

export type SettleOptions = {
  /** A request the test holds on purpose through the settle (EZD-1976's held lock read); it is not waited for. */
  except?: (request: Request) => boolean;
};

const INTERVAL_MS = 100;
const LIMIT_MS = 5000;

/**
 * The settled commit count: two reads 100 ms apart with the same count, no request in flight at either read and
 * none started between them; polled every 100 ms for up to 5000 ms. On the limit it throws naming what was in flight.
 */
export async function stableCommits(page: Page, options: SettleOptions = {}): Promise<number> {
  const r = requestsOf.get(page);
  if (!r) throw new Error('stableCommits: call traceCommits(page) before the page loads');
  const counted = (q: Request) => !(options.except?.(q) ?? false);
  const deadline = Date.now() + LIMIT_MS;
  let last: { commits: number; started: number } | null = null;
  for (;;) {
    const commits = await commitCount(page);
    const inFlight = [...r.pending].filter(counted);
    const read = { commits, started: r.started.filter(counted).length };
    if (
      inFlight.length === 0 &&
      last !== null &&
      last.commits === read.commits &&
      last.started === read.started
    ) {
      return commits;
    }
    last = inFlight.length === 0 ? read : null;
    if (Date.now() >= deadline) {
      const names = inFlight.map((q) => `${q.method()} ${q.url()}`);
      throw new Error(
        `React commit count not settled in ${LIMIT_MS} ms (count ${commits}); in flight: ${names.join(', ') || 'none'}`,
      );
    }
    await new Promise((done) => setTimeout(done, INTERVAL_MS));
  }
}
