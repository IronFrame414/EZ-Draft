// EZD-1608 (S09 Controls "Refresh prices", "Price snapshot indicator"; States "Price refresh results pending review";
// 11 rule 11 "Push, not poll"; vault/build/assumptions/EZD-1608.md Settled rows): the browser side of project price
// snapshots and price checks. GET /api/projects/[id]/price-snapshots reads the snapshots and the pending checks; Refresh
// prices (POST /api/catalog/[id]/refresh) and Refresh all (POST /api/projects/[id]/price-snapshots/refresh) start
// catalog.check_price jobs, followed on the project channel like the Add product read (job.progress, then the job is
// fetched; once when the channel is ready and after each resync; no interval); Accept and Reject PATCH one check. No zod:
// the answers are checked by hand.
// EZD-2201 (AC-EZD-2201-2): the open jobs are also read after a quiet stretch on the bounded schedule of
// lib/jobs/quiet-reads.ts, so a missed job.progress message cannot leave a check running on screen.
import type { PriceSnapshot, PriceSnapshots } from '../../lib/catalog/price-check';
import { JOB_QUIET_READ_MS, quietReads } from '../../lib/jobs/quiet-reads';
import type { Channel } from './add-product-client';

type Failed = { failed: string };

async function call(url: string, init: RequestInit, fetchFn: typeof fetch): Promise<Response | Failed> {
  try {
    return await fetchFn(url, { credentials: 'same-origin', cache: 'no-store', ...init });
  } catch {
    return { failed: 'network' };
  }
}

async function codeOf(res: Response): Promise<string> {
  const body = (await res.json().catch(() => null)) as { error?: { code?: unknown } } | null;
  return typeof body?.error?.code === 'string' ? body.error.code : 'failed';
}

const base = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/price-snapshots`;

export async function fetchPriceSnapshots(projectId: string, fetchFn: typeof fetch = fetch): Promise<PriceSnapshots | null> {
  const res = await call(base(projectId), { method: 'GET' }, fetchFn);
  if ('failed' in res || !res.ok) return null;
  const body = (await res.json().catch(() => null)) as Partial<PriceSnapshots> | null;
  if (!body || !Array.isArray(body.snapshots) || !Array.isArray(body.checks)) return null;
  return { snapshots: body.snapshots, checks: body.checks };
}

export type StartedJobs = { jobs: { itemId: string; jobId: string }[] } | Failed;

/** Refresh prices on one item: 202 `{ jobId }`, else the route's code (`no_source_link`, ...). */
export async function startItemRefresh(
  projectId: string,
  itemId: string,
  fetchFn: typeof fetch = fetch,
): Promise<StartedJobs> {
  const res = await call(
    `/api/catalog/${encodeURIComponent(itemId)}/refresh`,
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ projectId }) },
    fetchFn,
  );
  if ('failed' in res) return res;
  if (res.status !== 202) return { failed: await codeOf(res) };
  const body = (await res.json().catch(() => null)) as { jobId?: unknown } | null;
  return typeof body?.jobId === 'string' ? { jobs: [{ itemId, jobId: body.jobId }] } : { failed: 'failed' };
}

/** Refresh all on the In this project collection: one job per item with a source link. */
export async function startRefreshAll(projectId: string, fetchFn: typeof fetch = fetch): Promise<StartedJobs> {
  const res = await call(`${base(projectId)}/refresh`, { method: 'POST' }, fetchFn);
  if ('failed' in res) return res;
  if (res.status !== 202) return { failed: await codeOf(res) };
  const body = (await res.json().catch(() => null)) as { jobs?: unknown } | null;
  if (!Array.isArray(body?.jobs)) return { failed: 'failed' };
  const jobs = (body.jobs as { itemId?: unknown; jobId?: unknown }[]).flatMap((j) =>
    typeof j?.itemId === 'string' && typeof j.jobId === 'string' ? [{ itemId: j.itemId, jobId: j.jobId }] : [],
  );
  return { jobs };
}

/** Accept or Reject one check: this project's snapshot of the item after it (null: none), else the route's code. */
export async function decidePriceCheck(
  projectId: string,
  checkId: string,
  decision: 'accept' | 'reject',
  fetchFn: typeof fetch = fetch,
): Promise<{ snapshot: PriceSnapshot | null } | Failed> {
  const res = await call(
    `${base(projectId)}/checks/${encodeURIComponent(checkId)}`,
    { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ decision }) },
    fetchFn,
  );
  if ('failed' in res) return res;
  if (res.status !== 200) return { failed: await codeOf(res) };
  const body = (await res.json().catch(() => null)) as { snapshot?: PriceSnapshot | null } | null;
  if (body === null || body.snapshot === undefined) return { failed: 'failed' };
  return { snapshot: body.snapshot };
}

/** The job's end: `done`, or `failed` with its error code; null while it runs. */
export async function fetchJobEnd(
  jobId: string,
  fetchFn: typeof fetch = fetch,
): Promise<{ status: 'done' } | { status: 'failed'; code: string } | null> {
  const res = await call(`/api/jobs/${encodeURIComponent(jobId)}`, { method: 'GET' }, fetchFn);
  if ('failed' in res) return null;
  if (!res.ok) return { status: 'failed', code: 'failed' };
  const body = (await res.json().catch(() => null)) as { job?: { status?: unknown; error?: unknown } } | null;
  const status = body?.job?.status;
  if (status === 'done') return { status: 'done' };
  if (status === 'failed') return { status: 'failed', code: typeof body?.job?.error === 'string' ? body.job.error : 'failed' };
  return null;
}

/** Calls `onEnd` once per job when it ends; returns the unsubscribe. */
export function watchJobs(
  channel: Channel,
  jobIds: readonly string[],
  onEnd: (jobId: string, end: { status: 'done' } | { status: 'failed'; code: string }) => void,
  fetchFn: typeof fetch = fetch,
  quietSchedule: readonly number[] = JOB_QUIET_READ_MS,
): () => void {
  const open = new Set(jobIds);
  let stopped = false;
  const check = (jobId: string) => {
    if (stopped || !open.has(jobId)) return;
    fetchJobEnd(jobId, fetchFn)
      .then((end) => {
        if (end === null || stopped || !open.has(jobId)) return;
        open.delete(jobId);
        if (open.size === 0) quiet.stop();
        onEnd(jobId, end);
      })
      .catch(() => {
        // A failed fetch is ignored: the next event or resync fetches again.
      });
  };
  const checkAll = () => {
    for (const id of [...open]) check(id);
  };
  const quiet = quietReads(checkAll, quietSchedule);
  if (open.size === 0) quiet.stop();
  const off = channel.on('job.progress', (p) => {
    if (!open.has(p.jobId)) return;
    quiet.heard();
    if (p.status === 'done' || p.status === 'failed') check(p.jobId);
  });
  const offResync = channel.onResync(checkAll);
  void channel.ready.then(checkAll);
  return () => {
    stopped = true;
    quiet.stop();
    off();
    offResync();
  };
}
