// EZD-918 (S12 Controls Tool: Read codes; S12 States "Loading: progress bar ... while reading ... codes"; 11 rule 11
// "Push, not poll"; vault/build/assumptions/EZD-918.md Settled rows): the browser side of Read codes. GET and POST
// /api/projects/[id]/supplier-tags/read-codes read the state and start a read; PATCH confirms or skips one suggestion.
// While a read runs, its finish arrives on the project channel (job.progress); the state is read again then, once
// when the channel is ready (a read that finished before the subscription) and after each resync. No timers. The
// realtime hub loads only when a read is followed (CLAUDE.md rule 11). Browser only.
import type { ProjectHandle } from '../../lib/realtime/hub';
import type { ReadCodesState, SupplierTag } from '../../lib/supplier/tags';

type Channel = Pick<ProjectHandle, 'on' | 'onResync' | 'ready'>;
export type ChannelSource = () => Promise<{ handle: Channel; release: () => void }>;

const hubChannel =
  (projectId: string): ChannelSource =>
  async () => {
    const { getRealtimeHub } = await import('../../lib/realtime');
    const handle = getRealtimeHub().project(projectId);
    return { handle, release: () => handle.release() };
  };

const jsonInit = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  credentials: 'same-origin',
  body: JSON.stringify(body),
});

const base = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/supplier-tags/read-codes`;

/** The file's Read codes state, or null when it cannot be read. */
export async function fetchReadCodes(
  projectId: string,
  fileId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<ReadCodesState | null> {
  try {
    const res = await fetchImpl(`${base(projectId)}?file=${encodeURIComponent(fileId)}`, {
      credentials: 'same-origin',
    });
    if (res.status !== 200) return null;
    const body = (await res.json().catch(() => null)) as { read?: ReadCodesState } | null;
    return body?.read ?? null;
  } catch {
    return null;
  }
}

/** Starts a read: its job id, or null when refused or failed. */
export async function startReadCodes(
  projectId: string,
  fileId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  try {
    const res = await fetchImpl(base(projectId), jsonInit('POST', { sourceFileId: fileId }));
    const body = (await res.json().catch(() => null)) as { jobId?: unknown } | null;
    return res.status === 202 && typeof body?.jobId === 'string' ? body.jobId : null;
  } catch {
    return null;
  }
}

export type DecideAnswer =
  | { ok: true; tag: SupplierTag | null }
  | { ok: false; code: 'handled' | 'invalid_code' | 'failed' };

/** Confirms (the new tag) or skips one suggestion of the job. */
export async function decideSuggestion(
  projectId: string,
  input: { jobId: string; index: number; decision: 'confirm' | 'skip'; lockEpoch: number | null },
  fetchImpl: typeof fetch = fetch,
): Promise<DecideAnswer> {
  try {
    const res = await fetchImpl(base(projectId), jsonInit('PATCH', input));
    const body = (await res.json().catch(() => null)) as {
      tag?: SupplierTag;
      error?: { code?: string };
    } | null;
    if (res.status === 201 && body?.tag) return { ok: true, tag: body.tag };
    if (res.status === 200) return { ok: true, tag: null };
    if (body?.error?.code === 'suggestion_handled') return { ok: false, code: 'handled' };
    if (body?.error?.code === 'invalid_code') return { ok: false, code: 'invalid_code' };
    return { ok: false, code: 'failed' };
  } catch {
    return { ok: false, code: 'failed' };
  }
}

/**
 * Follows the read `jobId` of the file until it is no longer running; resolves once with the state then (null when it
 * cannot be read). `stop()` ends the wait early and resolves nothing.
 */
export function followReadCodes(
  projectId: string,
  fileId: string,
  jobId: string,
  deps: { fetchImpl?: typeof fetch; channel?: ChannelSource } = {},
): { done: Promise<ReadCodesState | null>; stop: () => void } {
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
  const done = new Promise<ReadCodesState | null>((resolve) => {
    const check = () => {
      if (settled) return;
      void fetchReadCodes(projectId, fileId, fetchImpl).then((read) => {
        if (settled || read === null) return;
        if (read.status === 'running' && read.jobId === jobId) return;
        end();
        resolve(read);
      });
    };
    channelOf().then(
      (ch) => {
        if (settled) return ch.release();
        release = ch.release;
        offs.push(
          ch.handle.on('job.progress', (p) => {
            if (p.jobId === jobId && (p.status === 'done' || p.status === 'failed')) check();
          }),
          ch.handle.onResync(() => check()),
        );
        void ch.handle.ready.then(() => check());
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
