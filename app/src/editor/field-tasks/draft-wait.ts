// EZD-1420 (S22 Field tasks Controls "Draft tasks with AI"; States "drafting (progress)"; 11 rule 11 "Push, not
// poll"): waits for one field_task_draft job. Its progress arrives on the project channel (job.progress); the job is
// read when it finishes, once when the channel is ready (a job that finished before the subscription) and after each
// resync. No timers. Realtime loads on first use, so the editor's first load holds none of it. Browser only.
import type { ProjectHandle } from '../../lib/realtime/hub';
import { fetchJobStatus } from '../../lib/field-tasks/client';

type Channel = Pick<ProjectHandle, 'on' | 'onResync' | 'ready'>;

export type DraftWaitDeps = {
  channel?: () => Promise<{ handle: Channel; release: () => void }>;
  jobStatus?: (jobId: string) => Promise<string | null>;
};

const hubChannel = (projectId: string) => async () => {
  const { getRealtimeHub } = await import('../../lib/realtime');
  const handle = getRealtimeHub().project(projectId);
  return { handle, release: () => handle.release() };
};

/** Resolves once with `done` or `failed`; `cancel` stops listening (the promise then never resolves). */
export function waitForDraft(
  projectId: string,
  jobId: string,
  deps: DraftWaitDeps = {},
): { done: Promise<'done' | 'failed'>; cancel: () => void } {
  const channelOf = deps.channel ?? hubChannel(projectId);
  const jobStatus = deps.jobStatus ?? ((id: string) => fetchJobStatus(id));
  let settled = false;
  let release: (() => void) | null = null;
  const offs: (() => void)[] = [];
  const stop = () => {
    settled = true;
    for (const off of offs) off();
    release?.();
  };
  const done = new Promise<'done' | 'failed'>((resolve) => {
    const check = () => {
      if (settled) return;
      void jobStatus(jobId).then((s) => {
        if (settled || (s !== 'done' && s !== 'failed')) return;
        stop();
        resolve(s);
      });
    };
    void channelOf().then(
      ({ handle, release: r }) => {
        if (settled) {
          r();
          return;
        }
        release = r;
        offs.push(
          handle.on('job.progress', (p) => {
            if (p.jobId === jobId && (p.status === 'done' || p.status === 'failed')) check();
          }),
          handle.onResync(() => check()),
        );
        void handle.ready.then(() => check());
      },
      () => check(),
    );
  });
  return { done, cancel: stop };
}
