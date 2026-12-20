// EZD-2201 (AC-EZD-2201-1, -2; vault/build/assumptions/EZD-2201.md): a page that misses one or all job.progress
// messages still learns the job's true state. A fake channel stands in for the project handle and delivers only
// what each case says, as the Realtime server does when its broadcast stream stops at a tenant rebalance (the
// channel stays joined; nothing arrives). The schedule is JOB_QUIET_READ_MS: 5 s, then doubling, 7 reads at most.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { JOB_QUIET_READ_MS } from './quiet-reads';
import { watchJob, type WatchedJob } from './watch-job';

type Cb = (payload: unknown) => void;

function fakeChannel() {
  const listeners = new Set<Cb>();
  const resyncs = new Set<() => void | Promise<void>>();
  return {
    channel: {
      on: (event: string, cb: Cb) => {
        if (event === 'job.progress') listeners.add(cb);
        return () => listeners.delete(cb);
      },
      onResync: (cb: () => void | Promise<void>) => {
        resyncs.add(cb);
        return () => resyncs.delete(cb);
      },
    },
    emit: (payload: Record<string, unknown>) => [...listeners].forEach((cb) => cb(payload)),
    resync: async () => {
      for (const cb of [...resyncs]) await cb();
    },
  };
}

const msg = (status: string, progress: number, attempts: number) => ({ jobId: 'J', kind: 'reference_diff', status, progress, attempts });

/** The job row as the server answers it; the case changes it the way the runner would. */
function jobRow() {
  let row: WatchedJob = { status: 'queued', progress: 0, attempts: 0, result: null, error: null };
  return {
    set: (next: Partial<WatchedJob>) => {
      row = { ...row, ...next };
    },
    fetchJob: vi.fn(async () => ({ ...row })),
  };
}

describe('EZD-2201 watchJob when job messages are missed', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('AC-EZD-2201-1 every message lost (CI 50532721958): the finished job shows done within the first quiet read', async () => {
    const fake = fakeChannel();
    const job = jobRow();
    const onChange = vi.fn();
    watchJob({ channel: fake.channel as never, jobId: 'J', fetchJob: job.fetchJob, onChange });

    // The join's resync read answers running, attempts 1 (as GET /api/jobs/<id> did at 20:13:44.243).
    job.set({ status: 'running', attempts: 1 });
    await fake.resync();
    await vi.advanceTimersByTimeAsync(0);
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'running', attempts: 1 }));

    // The job ends in the database; its queued, running and done messages never reach the page.
    job.set({ status: 'done', progress: 100, result: { changes: 3 } });
    await vi.advanceTimersByTimeAsync(JOB_QUIET_READ_MS[0]! - 1);
    expect(onChange).not.toHaveBeenCalledWith(expect.objectContaining({ status: 'done' }));
    await vi.advanceTimersByTimeAsync(1);
    expect(onChange).toHaveBeenLastCalledWith({ status: 'done', progress: 100, attempts: 1, result: { changes: 3 }, error: null });
    expect(job.fetchJob).toHaveBeenCalledTimes(2);

    // Ended: no further reads at all.
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(job.fetchJob).toHaveBeenCalledTimes(2);
  });

  it('AC-EZD-2201-1 the done message alone lost (CI 50484426653): queued and running arrive, the end comes from a quiet read', async () => {
    const fake = fakeChannel();
    const job = jobRow();
    const onChange = vi.fn();
    watchJob({ channel: fake.channel as never, jobId: 'J', fetchJob: job.fetchJob, onChange });
    fake.emit(msg('queued', 0, 0));
    await vi.advanceTimersByTimeAsync(1_000);
    job.set({ status: 'running', attempts: 1 });
    fake.emit(msg('running', 0, 1));
    job.set({ status: 'failed', error: 'dxf_unreadable' });
    // The running message started the first wait again: 5 s after it, not after the watch began.
    await vi.advanceTimersByTimeAsync(JOB_QUIET_READ_MS[0]! - 1);
    expect(job.fetchJob).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'failed', error: 'dxf_unreadable' }));
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(job.fetchJob).toHaveBeenCalledTimes(1);
  });

  it('AC-EZD-2201-2 a job that never ends is read at most 7 times, at 5, 15, 35, 75, 155, 315 and 635 s, never by interval', async () => {
    const setIntervalSpy = vi.spyOn(globalThis, 'setInterval');
    const fake = fakeChannel();
    const job = jobRow();
    job.set({ status: 'running', attempts: 1 });
    watchJob({ channel: fake.channel as never, jobId: 'J', fetchJob: job.fetchJob, onChange: vi.fn() });
    const at: number[] = [];
    for (let s = 1; s <= 3_600; s++) {
      const before = job.fetchJob.mock.calls.length;
      await vi.advanceTimersByTimeAsync(1_000);
      if (job.fetchJob.mock.calls.length > before) at.push(s);
    }
    expect(at).toEqual([5, 15, 35, 75, 155, 315, 635]);
    expect(setIntervalSpy).toHaveBeenCalledTimes(0);
  });

  it('AC-EZD-2201-2 messages that keep arriving mean no extra read; a done message ends the quiet reads', async () => {
    const fake = fakeChannel();
    const job = jobRow();
    watchJob({ channel: fake.channel as never, jobId: 'J', fetchJob: job.fetchJob, onChange: vi.fn() });
    for (let p = 10; p <= 90; p += 10) {
      await vi.advanceTimersByTimeAsync(4_000);
      fake.emit(msg('running', p, 1));
    }
    expect(job.fetchJob).toHaveBeenCalledTimes(0);
    job.set({ status: 'done', progress: 100 });
    fake.emit(msg('done', 100, 1));
    await vi.advanceTimersByTimeAsync(0);
    expect(job.fetchJob).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(job.fetchJob).toHaveBeenCalledTimes(1);
  });

  it("AC-EZD-2201-2 another job's messages do not postpone the read", async () => {
    const fake = fakeChannel();
    const job = jobRow();
    watchJob({ channel: fake.channel as never, jobId: 'J', fetchJob: job.fetchJob, onChange: vi.fn() });
    await vi.advanceTimersByTimeAsync(4_000);
    fake.emit({ ...msg('running', 50, 1), jobId: 'OTHER' });
    await vi.advanceTimersByTimeAsync(1_000);
    expect(job.fetchJob).toHaveBeenCalledTimes(1);
  });

  it('AC-EZD-2201-2 a stopped watch reads nothing more and reports nothing more', async () => {
    const fake = fakeChannel();
    let answer: (row: WatchedJob) => void = () => {};
    const fetchJob = vi.fn(() => new Promise<WatchedJob>((r) => (answer = r)));
    const onChange = vi.fn();
    const stop = watchJob({ channel: fake.channel as never, jobId: 'J', fetchJob, onChange });
    await vi.advanceTimersByTimeAsync(JOB_QUIET_READ_MS[0]!);
    expect(fetchJob).toHaveBeenCalledTimes(1);
    stop();
    answer({ status: 'done', progress: 100, attempts: 1, result: null, error: null });
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(fetchJob).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('AC-EZD-2201-2 a failed quiet read is not retried early: the next step reads again', async () => {
    const fake = fakeChannel();
    const job = jobRow();
    job.fetchJob.mockRejectedValueOnce(new Error('job_fetch_failed'));
    const onChange = vi.fn();
    watchJob({ channel: fake.channel as never, jobId: 'J', fetchJob: job.fetchJob, onChange });
    job.set({ status: 'done', progress: 100, attempts: 1 });
    await vi.advanceTimersByTimeAsync(5_000);
    expect(job.fetchJob).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(9_999);
    expect(job.fetchJob).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'done' }));
  });
});
