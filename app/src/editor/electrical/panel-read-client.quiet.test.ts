// EZD-2213 (AC-EZD-2213-1, AC-EZD-2213-5): the panel label read must not wait forever when its job's finish
// message is lost. On GitHub (release check run 50943699635) the local Realtime server stopped its database
// broadcast stream for a tenant rebalance ("Tenant realtime-dev has been terminated: {:shutdown, :rebalancing}",
// 147 ms before the read started); the job finished in the gap, its job.progress message was never delivered, the
// channel stayed joined so no resync came, and the dialog never showed the read. docs/architecture.md "Missed
// messages (EZD-2201)": a job watch also reads the job after each quiet stretch on JOB_QUIET_READ_MS (5, 10, 20,
// 40, 80, 160, 320 s, 7 reads at most), each message about the job restarting the current wait, and stops once the
// job has ended. Expected times come from that schedule.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ProjectChannelEvents } from '../../lib/realtime/events';
import { waitForPanelRead } from './panel-read-client';

const JOB = '8b2f1d4e-6c3a-4f9b-8d72-1e5a4c3b2f03';
const OTHER = '8b2f1d4e-6c3a-4f9b-8d72-1e5a4c3b2f04';
const LABEL = { brand: 'Square D', rating: 200, spaces: 40 };
const OUTPUT = { status: 'read', label: LABEL };

type Progress = ProjectChannelEvents['job.progress'];

// A joined channel that delivers only what the test emits (nothing, when the stream has stopped).
function quietChannel() {
  const listeners: ((p: Progress) => void)[] = [];
  return {
    handle: {
      ready: Promise.resolve('subscribed' as const),
      on: (_e: string, cb: (p: Progress) => void) => {
        listeners.push(cb);
        return () => void listeners.splice(listeners.indexOf(cb), 1);
      },
      onResync: () => () => {},
    } as never,
    emit: (p: Progress) => [...listeners].forEach((cb) => cb(p)),
  };
}

// GET /api/jobs/[id]: the job runs until `done()` is called, then answers the label.
function jobServer() {
  let finished = false;
  let reads = 0;
  const fetchImpl: typeof fetch = async () => {
    reads += 1;
    return Response.json({
      job: finished
        ? { status: 'done', result: { purpose: 'panel.label', output: OUTPUT } }
        : { status: 'running', result: null },
    });
  };
  return { fetchImpl, reads: () => reads, done: () => void (finished = true) };
}

const progress = (jobId: string, status: Progress['status']): Progress =>
  ({ jobId, kind: 'ai_read', status, progress: 50, attempts: 1 }) as Progress;

describe('EZD-2213 panel read: a lost finish message', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('reads the job again after 5 s of quiet and answers the finished read, with no message at all', async () => {
    const ch = quietChannel();
    const srv = jobServer();
    let answer: unknown = 'waiting';
    void waitForPanelRead(ch.handle, 'label', JOB, srv.fetchImpl).then((a) => (answer = a));
    await vi.advanceTimersByTimeAsync(0);
    // The read on channel ready: still running.
    expect(srv.reads()).toBe(1);
    srv.done();
    await vi.advanceTimersByTimeAsync(4_999);
    expect(srv.reads()).toBe(1);
    expect(answer).toBe('waiting');
    await vi.advanceTimersByTimeAsync(1);
    expect(srv.reads()).toBe(2);
    expect(answer).toEqual(OUTPUT);
  });

  it('reads nothing more once the read has its answer', async () => {
    const ch = quietChannel();
    const srv = jobServer();
    srv.done();
    let answer: unknown = 'waiting';
    void waitForPanelRead(ch.handle, 'label', JOB, srv.fetchImpl).then((a) => (answer = a));
    await vi.advanceTimersByTimeAsync(0);
    expect(answer).toEqual(OUTPUT);
    await vi.advanceTimersByTimeAsync(635_000);
    expect(srv.reads()).toBe(1);
  });

  it('a message about the job restarts the quiet wait; a message about another job does not', async () => {
    const ch = quietChannel();
    const srv = jobServer();
    void waitForPanelRead(ch.handle, 'label', JOB, srv.fetchImpl);
    await vi.advanceTimersByTimeAsync(4_000);
    ch.emit(progress(OTHER, 'running'));
    ch.emit(progress(JOB, 'running'));
    await vi.advanceTimersByTimeAsync(4_999);
    expect(srv.reads()).toBe(1);
    await vi.advanceTimersByTimeAsync(1);
    expect(srv.reads()).toBe(2);
  });

  it('a job that never ends is read at most 7 more times, the last 635 s after the start', async () => {
    const ch = quietChannel();
    const srv = jobServer();
    void waitForPanelRead(ch.handle, 'label', JOB, srv.fetchImpl);
    await vi.advanceTimersByTimeAsync(634_999);
    expect(srv.reads()).toBe(1 + 6);
    await vi.advanceTimersByTimeAsync(1);
    expect(srv.reads()).toBe(1 + 7);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(srv.reads()).toBe(1 + 7);
  });
});
