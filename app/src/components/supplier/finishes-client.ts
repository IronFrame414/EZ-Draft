// EZD-920 (S12 Controls "Suggested catalog matches"; Decisions 5; Q-0785; 11 rule 11 "Push, not poll";
// vault/build/assumptions/EZD-920.md Settled rows): the browser side of Suggested finishes. GET and POST
// /api/projects/[id]/finish-suggestions read the state and start a read; POST .../[jobId] confirms one suggestion
// (and applies it with Confirm and apply). Skip sends nothing (AC-EZD-920-1). While a read runs, its finish arrives on
// the project channel (job.progress); the state is read again then, once when the channel is ready and after each
// resync, as Read codes does (read-codes-client.ts). No timers. The realtime hub loads only when a read is followed
// (CLAUDE.md rule 11). Browser only.
import type { ProjectHandle } from '../../lib/realtime/hub';
import type { FinishKind, FinishesState } from '../../lib/supplier/finishes';

type Channel = Pick<ProjectHandle, 'on' | 'onResync' | 'ready'>;
export type ChannelSource = () => Promise<{ handle: Channel; release: () => void }>;

const hubChannel =
  (projectId: string): ChannelSource =>
  async () => {
    const { getRealtimeHub } = await import('../../lib/realtime');
    const handle = getRealtimeHub().project(projectId);
    return { handle, release: () => handle.release() };
  };

const jsonInit = (body: unknown): RequestInit => ({
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  credentials: 'same-origin',
  body: JSON.stringify(body),
});

const base = (projectId: string) => `/api/projects/${encodeURIComponent(projectId)}/finish-suggestions`;

/** The file's Suggested finishes, or null when they cannot be read. */
export async function fetchFinishes(
  projectId: string,
  fileId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<FinishesState | null> {
  try {
    const res = await fetchImpl(`${base(projectId)}?file=${encodeURIComponent(fileId)}`, {
      credentials: 'same-origin',
    });
    if (res.status !== 200) return null;
    const body = (await res.json().catch(() => null)) as { finishes?: FinishesState } | null;
    return body?.finishes ?? null;
  } catch {
    return null;
  }
}

/** Starts a read: its job id, or null when refused or failed. */
export async function startFinishes(
  projectId: string,
  fileId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<string | null> {
  try {
    const res = await fetchImpl(base(projectId), jsonInit({ sourceFileId: fileId }));
    const body = (await res.json().catch(() => null)) as { jobId?: unknown } | null;
    return res.status === 202 && typeof body?.jobId === 'string' ? body.jobId : null;
  } catch {
    return null;
  }
}

export type ConfirmAnswer =
  | { ok: true; appliedAt: string | null; cabinets: number | null }
  | { ok: false; code: 'nothing_to_apply' | 'failed' };

/** Confirm (apply false) or Confirm and apply (apply true) of one suggested item. */
export async function confirmFinish(
  projectId: string,
  input: { jobId: string; kind: FinishKind; itemId: string; apply: boolean; lockEpoch: number },
  fetchImpl: typeof fetch = fetch,
): Promise<ConfirmAnswer> {
  try {
    const { jobId, ...body } = input;
    const res = await fetchImpl(`${base(projectId)}/${encodeURIComponent(jobId)}`, jsonInit(body));
    const answer = (await res.json().catch(() => null)) as {
      confirmed?: { appliedAt?: string | null };
      cabinets?: number;
      error?: { code?: string };
    } | null;
    if (res.status === 200 && answer?.confirmed) {
      return {
        ok: true,
        appliedAt: answer.confirmed.appliedAt ?? null,
        cabinets: typeof answer.cabinets === 'number' ? answer.cabinets : null,
      };
    }
    if (answer?.error?.code === 'nothing_to_apply') return { ok: false, code: 'nothing_to_apply' };
    return { ok: false, code: 'failed' };
  } catch {
    return { ok: false, code: 'failed' };
  }
}

/**
 * Follows the read `jobId` of the file until it is no longer running; resolves once with the state then (null when it
 * cannot be read). `stop()` ends the wait early and resolves nothing.
 */
export function followFinishes(
  projectId: string,
  fileId: string,
  jobId: string,
  deps: { fetchImpl?: typeof fetch; channel?: ChannelSource } = {},
): { done: Promise<FinishesState | null>; stop: () => void } {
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
  const done = new Promise<FinishesState | null>((resolve) => {
    const check = () => {
      if (settled) return;
      void fetchFinishes(projectId, fileId, fetchImpl).then((state) => {
        if (settled || state === null) return;
        if (state.status === 'running' && state.jobId === jobId) return;
        end();
        resolve(state);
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
