// EZD-009 Step 7 (vault/plans/EZD-009.md): follow one job over the project channel (EZD-018). Push, not
// poll (11 rule 11): every job.progress event for this job is passed on; the job is fetched once when it
// first finishes and once after each Realtime resync. No interval and no retries of a failed fetch.
// EZD-2201 (AC-EZD-2201-2): a page can miss every message about its job while the channel stays joined (the
// Realtime server's broadcast stream stops at each tenant rebalance), so the job is also read after a quiet
// stretch, on the bounded schedule of quiet-reads.ts, until the job has ended. Each message postpones that read.
import type { ProjectHandle } from '../realtime/hub';
import type { JobStatus } from './kinds';
import { JOB_QUIET_READ_MS, quietReads } from './quiet-reads';

export type JobUpdate = {
  status: JobStatus;
  progress: number;
  attempts: number;
  result?: unknown;
  error?: string | null;
};

export type WatchedJob = {
  status: JobStatus;
  progress: number;
  attempts: number;
  result: unknown;
  error: string | null;
};

const isEnd = (status: JobStatus) => status === 'done' || status === 'failed';

export function watchJob({
  channel,
  jobId,
  fetchJob,
  onChange,
  quietSchedule = JOB_QUIET_READ_MS,
}: {
  channel: Pick<ProjectHandle, 'on' | 'onResync'>;
  jobId: string;
  fetchJob: (jobId: string) => Promise<WatchedJob>;
  onChange: (update: JobUpdate) => void;
  quietSchedule?: readonly number[];
}): () => void {
  let fetchedOnFinish = false;
  let stopped = false;
  const fetchOnce = () => {
    fetchJob(jobId).then(
      ({ status, progress, attempts, result, error }) => {
        if (stopped) return;
        if (isEnd(status)) {
          fetchedOnFinish = true;
          quiet.stop();
        }
        onChange({ status, progress, attempts, result, error });
      },
      () => {
        // A failed fetch is ignored: the next resync or quiet read fetches again.
      },
    );
  };
  const quiet = quietReads(fetchOnce, quietSchedule);

  const offEvent = channel.on('job.progress', (payload) => {
    if (payload.jobId !== jobId) return;
    quiet.heard();
    onChange({ status: payload.status, progress: payload.progress, attempts: payload.attempts });
    if (isEnd(payload.status)) {
      quiet.stop();
      if (!fetchedOnFinish) {
        fetchedOnFinish = true;
        fetchOnce();
      }
    }
  });
  const offResync = channel.onResync(() => fetchOnce());

  return () => {
    stopped = true;
    quiet.stop();
    offEvent();
    offResync();
  };
}
