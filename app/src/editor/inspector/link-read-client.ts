// EZD-3130 (2.5D build spec "Selections and materials > Sources": "Supplier links: the image and size are pulled from
// the product page where the page allows it, else entered by hand"; 11 rule 11 "Push, not poll"; vault/build/
// assumptions/EZD-3130.md): the browser side of a selection form's Read. POST .../material-selections/read-link
// starts the ai_read job; its progress arrives on the project channel (job.progress); the job is fetched when it
// finishes, once when the channel is ready (a read that finished before the subscription), after each resync and
// after each quiet stretch (lib/jobs/quiet-reads.ts, as editor/electrical/panel-read-client.ts). Then the read's
// fill (name, width, height, image link; never a price) is fetched from GET .../read-link. The realtime hub loads
// only when a read starts, so nothing here is in the editor's first load. No zod: the answers are checked by hand.
import { quietReads } from '../../lib/jobs/quiet-reads';
import type { ProjectHandle } from '../../lib/realtime/hub';

/** What a read fills in a selection form; null where the page gave nothing. */
export type LinkReadFill = {
  readId: string;
  name: string | null;
  width: number | null;
  height: number | null;
  imageUrl: string | null;
};

/** `invalid_url`: not an http or https link; `denied`: no Edit model; `failed`: the page or the read failed. */
export type LinkReadAnswer =
  | { status: 'done'; read: LinkReadFill }
  | { status: 'failed'; reason: 'invalid_url' | 'denied' | 'failed' };

export type LinkReader = (url: string) => Promise<LinkReadAnswer>;

type Channel = Pick<ProjectHandle, 'on' | 'onResync' | 'ready'>;
type Fetch = (input: string, init?: RequestInit) => Promise<Response>;

export type LinkReaderDeps = {
  fetchImpl?: Fetch;
  channel?: () => Promise<{ handle: Channel; release: () => void }>;
  quietSchedule?: readonly number[];
};

const hubChannel = (projectId: string) => async () => {
  const { getRealtimeHub } = await import('../../lib/realtime');
  const handle = getRealtimeHub().project(projectId);
  return { handle, release: () => handle.release() };
};

/** The finished job's read id, null while it runs, or `failed`. */
export async function fetchLinkReadJob(
  jobId: string,
  fetchImpl: Fetch,
): Promise<string | 'failed' | null> {
  const res = await fetchImpl(`/api/jobs/${encodeURIComponent(jobId)}`, {
    credentials: 'same-origin',
  });
  if (!res.ok) return 'failed';
  const body = (await res.json().catch(() => null)) as {
    job?: { status?: unknown; result?: { output?: { readId?: unknown } } | null };
  } | null;
  const status = body?.job?.status;
  if (status === 'failed') return 'failed';
  if (status !== 'done') return null;
  const readId = body?.job?.result?.output?.readId;
  return typeof readId === 'string' ? readId : 'failed';
}

/** Resolves once with the job's read id (or `failed`); every listener is removed then. */
export function waitForLinkRead(
  channel: Channel,
  jobId: string,
  fetchImpl: Fetch,
  quietSchedule?: readonly number[],
): Promise<string | 'failed'> {
  return new Promise((resolve) => {
    let settled = false;
    const offs: (() => void)[] = [];
    const check = () => {
      if (settled) return;
      fetchLinkReadJob(jobId, fetchImpl).then(
        (out) => {
          if (out === null || settled) return;
          settled = true;
          quiet.stop();
          for (const off of offs) off();
          resolve(out);
        },
        () => {
          // A failed fetch is ignored: the next event, resync or quiet read fetches again.
        },
      );
    };
    const quiet =
      quietSchedule === undefined ? quietReads(check) : quietReads(check, quietSchedule);
    offs.push(
      channel.on('job.progress', (p) => {
        if (p.jobId !== jobId) return;
        quiet.heard();
        if (p.status === 'done' || p.status === 'failed') check();
      }),
      channel.onResync(() => check()),
    );
    void channel.ready.then(() => check());
  });
}

const num = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null;
const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

/** The read's fill from GET .../read-link, or null. Only the named keys are kept. */
export async function fetchLinkRead(
  projectUrl: string,
  readId: string,
  fetchImpl: Fetch,
): Promise<LinkReadFill | null> {
  const res = await fetchImpl(`${projectUrl}/read-link?id=${encodeURIComponent(readId)}`, {
    credentials: 'same-origin',
    cache: 'no-store',
  });
  if (!res.ok) return null;
  const body = (await res.json().catch(() => null)) as { read?: Record<string, unknown> } | null;
  const r = body?.read;
  if (r === undefined || r === null || typeof r.readId !== 'string') return null;
  return {
    readId: r.readId,
    name: str(r.name),
    width: num(r.width),
    height: num(r.height),
    imageUrl: str(r.imageUrl),
  };
}

export function createLinkReader(projectId: string, deps: LinkReaderDeps = {}): LinkReader {
  const fetchImpl: Fetch = deps.fetchImpl ?? ((input, init) => fetch(input, init));
  const channelOf = deps.channel ?? hubChannel(projectId);
  const projectUrl = `/api/projects/${encodeURIComponent(projectId)}/material-selections`;
  return async (url) => {
    let jobId: string;
    try {
      const res = await fetchImpl(`${projectUrl}/read-link`, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url }),
      });
      const body = (await res.json().catch(() => null)) as {
        jobId?: unknown;
        error?: { code?: unknown };
      } | null;
      if (res.status !== 202 || typeof body?.jobId !== 'string') {
        if (body?.error?.code === 'invalid_url') return { status: 'failed', reason: 'invalid_url' };
        if (res.status === 403) return { status: 'failed', reason: 'denied' };
        return { status: 'failed', reason: 'failed' };
      }
      jobId = body.jobId;
    } catch {
      return { status: 'failed', reason: 'failed' };
    }
    let channel: { handle: Channel; release: () => void };
    try {
      channel = await channelOf();
    } catch {
      return { status: 'failed', reason: 'failed' };
    }
    try {
      const readId = await waitForLinkRead(channel.handle, jobId, fetchImpl, deps.quietSchedule);
      if (readId === 'failed') return { status: 'failed', reason: 'failed' };
      const read = await fetchLinkRead(projectUrl, readId, fetchImpl).catch(() => null);
      return read === null ? { status: 'failed', reason: 'failed' } : { status: 'done', read };
    } finally {
      channel.release();
    }
  };
}
