// EZD-2201 (AC-EZD-2201-2; vault/build/assumptions/EZD-2201.md): the safety net under a job's live messages.
// The Realtime server stops its database broadcast stream every 10 minutes (it rebalances the tenant's database
// connection) and starts it again only at the next channel join anywhere, so a joined page can miss every message
// about a job while its channel stays healthy, with nothing on the socket to say so. Job progress still arrives by
// push (11 rule 11). The watch's own job is read again only after a quiet stretch, at most once per step of a
// fixed, growing schedule that ends after the job's lease and retry wait: no interval, never more than
// JOB_QUIET_READ_MS.length extra reads per watch, and none once the job has ended or the watch stopped.

/** Waits (ms) before each quiet re-read: 5 s, then doubling, 7 reads at most, the last 635 s after the start. */
export const JOB_QUIET_READ_MS: readonly number[] = [5_000, 10_000, 20_000, 40_000, 80_000, 160_000, 320_000];

export type QuietReads = {
  /** A message about the job arrived: the current wait starts again (the step does not advance). */
  heard(): void;
  /** The job ended or the watch stopped: no more reads. */
  stop(): void;
};

export function quietReads(read: () => void, schedule: readonly number[] = JOB_QUIET_READ_MS): QuietReads {
  let step = 0;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const clear = () => {
    if (timer !== null) clearTimeout(timer);
    timer = null;
  };
  const arm = () => {
    clear();
    if (stopped || step >= schedule.length) return;
    timer = setTimeout(() => {
      timer = null;
      step += 1;
      read();
      arm();
    }, schedule[step]);
  };
  arm();
  return {
    heard: arm,
    stop() {
      stopped = true;
      clear();
    },
  };
}
