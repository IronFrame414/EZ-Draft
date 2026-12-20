// EZD-2201 (AC-EZD-2201-2; vault/build/assumptions/EZD-2201.md): the bounded quiet re-read, and the price-check
// watcher (catalog drawer) that follows several jobs with it. Expected times come from JOB_QUIET_READ_MS as chosen
// in the assumptions file: 5 s, then doubling, 7 reads at most.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Channel } from '../../components/catalog-drawer/add-product-client';
import { watchJobs } from '../../components/catalog-drawer/price-check-client';
import { JOB_QUIET_READ_MS, quietReads } from './quiet-reads';

describe('EZD-2201 quietReads', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('the schedule is 5, 10, 20, 40, 80, 160 and 320 s', () => {
    expect(JOB_QUIET_READ_MS).toEqual([5_000, 10_000, 20_000, 40_000, 80_000, 160_000, 320_000]);
  });

  it('reads once per step after quiet, heard() restarts the current wait without advancing, stop() ends it', async () => {
    const read = vi.fn();
    const q = quietReads(read, [1_000, 2_000]);
    await vi.advanceTimersByTimeAsync(900);
    q.heard();
    await vi.advanceTimersByTimeAsync(999);
    expect(read).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(1);
    expect(read).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(read).toHaveBeenCalledTimes(2);
    q.heard();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(read).toHaveBeenCalledTimes(2);

    const read2 = vi.fn();
    const q2 = quietReads(read2, [1_000]);
    q2.stop();
    q2.heard();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(read2).toHaveBeenCalledTimes(0);
  });
});

describe('EZD-2201 price-check watchJobs when job messages are missed', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  function setup(jobIds: string[]) {
    const handlers: Array<(p: { jobId: string; status: string }) => void> = [];
    const channel = {
      on: (_name: string, h: (p: { jobId: string; status: string }) => void) => {
        handlers.push(h);
        return () => {};
      },
      onResync: () => () => {},
      ready: Promise.resolve('subscribed'),
    } as unknown as Channel;
    const status: Record<string, string> = Object.fromEntries(jobIds.map((id) => [id, 'running']));
    const reads: string[] = [];
    const f = (async (input: RequestInfo | URL) => {
      const id = String(input).split('/').at(-1)!;
      reads.push(id);
      return new Response(JSON.stringify({ job: { status: status[id], error: null } }), { status: 200 });
    }) as typeof fetch;
    const ends: string[] = [];
    const off = watchJobs(channel, jobIds, (id) => ends.push(id), f);
    return { handlers, status, reads, ends, off };
  }

  it('AC-EZD-2201-2 both checks end with no message: both end at the first quiet read, then nothing is read', async () => {
    const s = setup(['j1', 'j2']);
    await vi.advanceTimersByTimeAsync(0);
    expect(s.reads).toEqual(['j1', 'j2']); // the channel's ready read
    s.status.j1 = 'done';
    s.status.j2 = 'failed';
    await vi.advanceTimersByTimeAsync(5_000);
    expect(s.ends.sort()).toEqual(['j1', 'j2']);
    expect(s.reads).toHaveLength(4);
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(s.reads).toHaveLength(4);
  });

  it('AC-EZD-2201-2 only the open check is read again, and never after the watch stops', async () => {
    const s = setup(['j1', 'j2']);
    await vi.advanceTimersByTimeAsync(0);
    s.status.j1 = 'done';
    for (const h of s.handlers) h({ jobId: 'j1', status: 'done' });
    await vi.advanceTimersByTimeAsync(0);
    expect(s.ends).toEqual(['j1']);
    s.reads.length = 0;
    await vi.advanceTimersByTimeAsync(5_000);
    expect(s.reads).toEqual(['j2']);
    s.off();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(s.reads).toEqual(['j2']);
  });
});
