// EZD-922b (S12 States "Loading: progress bar ... while reading the order report"; AC-EZD-922b-2; assumptions EZD-922b
// Settled "AC-2 ... checks the bar reads the job's percent"; 11 rule 11 "Push, not poll"): a running order report read
// is followed on the project channel. Each job.progress of the job passes its percent on (40, then 70); the state is
// read when the channel is ready, when the job ends and after a resync; no timers. Starting a read is an import of
// the one file.
import { describe, expect, it, vi } from 'vitest';
import type { ReportReadState } from '../../lib/supplier/report-read';
import { followReportRead, startReportRead } from './report-read-client';

type Payload = { jobId: string; status: string; progress: number };
type Handler = (p: Payload) => void;

function fakeChannel() {
  let progress: Handler | null = null;
  let resync: (() => void) | null = null;
  const released = vi.fn();
  const source = async () => ({
    handle: {
      on: (_event: string, h: Handler) => {
        progress = h;
        return () => {
          progress = null;
        };
      },
      onResync: (h: () => void) => {
        resync = h;
        return () => {
          resync = null;
        };
      },
      ready: Promise.resolve(),
    } as never,
    release: released,
  });
  return {
    source,
    released,
    emit: (p: Payload) => progress?.(p),
    resync: () => resync?.(),
  };
}

const answer = (read: ReportReadState) => new Response(JSON.stringify({ read }), { status: 200 });
const flush = () => new Promise((r) => setTimeout(r, 0));

describe('EZD-922b order report read in the browser', () => {
  it('passes on the job percent while it runs and resolves when it is done', async () => {
    let state: ReportReadState = { status: 'running', jobId: 'j1', percent: 40 };
    const fetchImpl = vi.fn(async (_url: string) => answer(state));
    const ch = fakeChannel();
    const percents: number[] = [];
    const follow = followReportRead('p1', 'f1', 'j1', (p) => percents.push(p), {
      fetchImpl: fetchImpl as never,
      channel: ch.source,
    });
    await flush();
    // The ready read gives the percent the job had before the subscription.
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(fetchImpl.mock.calls[0]![0]).toBe('/api/projects/p1/supplier-tags/report-read?file=f1');
    expect(percents).toEqual([40]);
    // Another job's progress is not this read's.
    ch.emit({ jobId: 'other', status: 'running', progress: 90 });
    ch.emit({ jobId: 'j1', status: 'running', progress: 70 });
    expect(percents).toEqual([40, 70]);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    state = { status: 'done', jobId: 'j1' };
    ch.emit({ jobId: 'j1', status: 'done', progress: 100 });
    await expect(follow.done).resolves.toEqual({ status: 'done', jobId: 'j1' });
    expect(ch.released).toHaveBeenCalledTimes(1);
  });

  it('reads again after a resync and resolves a failed read', async () => {
    let state: ReportReadState = { status: 'running', jobId: 'j1', percent: 10 };
    const fetchImpl = vi.fn(async () => answer(state));
    const ch = fakeChannel();
    const follow = followReportRead('p1', 'f1', 'j1', () => {}, {
      fetchImpl: fetchImpl as never,
      channel: ch.source,
    });
    await flush();
    state = { status: 'failed', jobId: 'j1' };
    ch.resync();
    await expect(follow.done).resolves.toEqual({ status: 'failed', jobId: 'j1' });
  });

  it('stop ends the wait and releases the channel', async () => {
    const fetchImpl = vi.fn(async () => answer({ status: 'running', jobId: 'j1', percent: 5 }));
    const ch = fakeChannel();
    const follow = followReportRead('p1', 'f1', 'j1', () => {}, {
      fetchImpl: fetchImpl as never,
      channel: ch.source,
    });
    await flush();
    follow.stop();
    expect(ch.released).toHaveBeenCalledTimes(1);
  });

  it('starts a read as an import of the one file', async () => {
    const fetchImpl = vi.fn(
      async (_url: string, _init?: RequestInit) =>
        new Response(JSON.stringify({ jobId: 'j9' }), { status: 202 }),
    );
    await expect(startReportRead('p1', 'f1', fetchImpl as never)).resolves.toBe('j9');
    const [url, init] = fetchImpl.mock.calls[0]!;
    expect(url).toBe('/api/projects/p1/imports');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({ sourceFileIds: ['f1'] });
    const refused = vi.fn(async () => new Response('{}', { status: 403 }));
    await expect(startReportRead('p1', 'f1', refused as never)).resolves.toBeNull();
  });
});
