// EZD-922b (S12 States "Loading: progress bar with lines read while reading the order report"; S12 Order report import
// "Reads codes, sizes, finishes and order line numbers"; 11 rule 11 "Push, not poll"; assumptions EZD-916 Settled "How
// lines are read" "Progress is the job's percent"): the browser side of reading an order report from the Supplier
// markup screen. GET /api/projects/[id]/supplier-tags/report-read reads the file's state; POST
// /api/projects/[id]/imports starts the read (EZD-916's import job). While it runs, each job.progress of the job on the
// project channel moves the bar; the state is read again when the channel is ready (a read that moved before the
// subscription), when the job ends and after each resync. No timers. The realtime hub loads only when a read is
// followed (CLAUDE.md rule 11). Browser only.
// EZD-2099 (AC-EZD-2099-1; S12 States "Loading: progress bar ... while reading the order report"): each time the
// project channel reports it has joined (the first join, a channel already joined when the read is followed, and each
// rejoin), the job is read once, so progress written while joining, which no message carries, is shown.
import type { ProjectHandle } from '../../lib/realtime/hub';
import { percentOf, type ReportReadState } from '../../lib/supplier/report-read';

type Channel = Pick<ProjectHandle, 'on' | 'onResync' | 'ready'>;
export type ChannelSource = () => Promise<{ handle: Channel; release: () => void }>;

const hubChannel =
  (projectId: string): ChannelSource =>
  async () => {
    const { getRealtimeHub } = await import('../../lib/realtime');
    const handle = getRealtimeHub().project(projectId);
    return { handle, release: () => handle.release() };
  };

const project = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}`;

/** The order report's read state, or null when it cannot be read. */
export async function fetchReportRead(
  projectId: string,
  fileId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ReportReadState | null> {
  try {
    const res = await fetchImpl(
      `${project(projectId)}/supplier-tags/report-read?file=${encodeURIComponent(fileId)}`,
      { credentials: 'same-origin' },
    );
    if (res.status !== 200) {
      await res.text().catch(() => '');
      return null;
    }
    const body = (await res.json().catch(() => null)) as { read?: ReportReadState } | null;
    return body?.read ?? null;
  } catch {
    return null;
  }
}

/** Starts reading the report (an import of that one file): the job id, or null when refused or failed. */
export async function startReportRead(
  projectId: string,
  fileId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  try {
    const res = await fetchImpl(`${project(projectId)}/imports`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ sourceFileIds: [fileId] }),
    });
    const body = (await res.json().catch(() => null)) as { jobId?: unknown } | null;
    return res.status === 202 && typeof body?.jobId === 'string' ? body.jobId : null;
  } catch {
    return null;
  }
}

/**
 * Follows the read `jobId` of the file: `onPercent` gets each percent the job reports while it runs; `done` resolves once
 * with the state when the job is no longer running (null when it cannot be read). `stop()` ends early and resolves
 * nothing.
 */
export function followReportRead(
  projectId: string,
  fileId: string,
  jobId: string,
  onPercent: (percent: number) => void,
  deps: { fetchImpl?: typeof fetch; channel?: ChannelSource } = {},
): { done: Promise<ReportReadState | null>; stop: () => void } {
  const fetchImpl = deps.fetchImpl ?? ((input, init) => fetch(input, init));
  const channelOf = deps.channel ?? hubChannel(projectId);
  let settled = false;
  let release: (() => void) | null = null;
  const offs: (() => void)[] = [];
  const end = () => {
    settled = true;
    for (const off of offs) off();
    release?.();
  };
  const done = new Promise<ReportReadState | null>((resolve) => {
    // EZD-922a: a read started before a pushed percent can answer after it, with the older percent; the push is the
    // newer one, so that read's percent is dropped (the bar would otherwise fall back and stay there).
    let pushes = 0;
    const check = () => {
      if (settled) return;
      const pushesAtStart = pushes;
      void fetchReportRead(projectId, fileId, fetchImpl).then((read) => {
        if (settled || read === null) return;
        if (read.status === 'running' && read.jobId === jobId) {
          if (pushes === pushesAtStart) onPercent(read.percent);
          return;
        }
        end();
        resolve(read);
      });
    };
    // EZD-2099: one read per join. The hub reports a join twice in one turn (`ready` settles, then the resync
    // callbacks run); both land here and the read starts once, after that turn.
    let joinReadQueued = false;
    const joined = () => {
      if (settled || joinReadQueued) return;
      joinReadQueued = true;
      queueMicrotask(() => {
        joinReadQueued = false;
        check();
      });
    };
    channelOf().then(
      (ch) => {
        if (settled) return ch.release();
        release = ch.release;
        offs.push(
          ch.handle.on('job.progress', (p) => {
            if (p.jobId !== jobId) return;
            if (p.status === 'done' || p.status === 'failed') return check();
            pushes += 1;
            onPercent(percentOf(p.progress));
          }),
          ch.handle.onResync(joined),
        );
        void ch.handle.ready.then(joined);
      },
      () => {
        if (settled) return;
        end();
        resolve(null);
      },
    );
  });
  return { done, stop: end };
}
