// EZD-1420 (S22 Draft tasks with AI; States "drafting (progress)"; 11 rule 11 "Push, not poll"): the draft waits
// for its job on the project channel. Expected: the job is read once when the channel is ready, and again only when
// job.progress says this job finished (done or failed); another job's progress reads nothing; the answer is the
// job's end status, and the channel is released then.
import { describe, expect, it } from 'vitest';
import { waitForDraft } from './draft-wait';

type Listener = (p: { jobId: string; status: string }) => void;

function fakeChannel() {
  const listeners: Listener[] = [];
  let released = 0;
  const handle = {
    on: (_event: string, cb: Listener) => {
      listeners.push(cb);
      return () => listeners.splice(listeners.indexOf(cb), 1);
    },
    onResync: () => () => {},
    ready: Promise.resolve(),
  };
  return {
    channel: async () => ({ handle: handle as never, release: () => void released++ }),
    emit: (p: { jobId: string; status: string }) => [...listeners].forEach((l) => l(p)),
    released: () => released,
    listeners: () => listeners.length,
  };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('EZD-1420 waitForDraft', () => {
  it('reads the job on ready and on its own finish event, then resolves and releases', async () => {
    const ch = fakeChannel();
    const reads: string[] = [];
    let status = 'running';
    const w = waitForDraft('p1', 'job1', {
      channel: ch.channel,
      jobStatus: async (id) => {
        reads.push(id);
        return status;
      },
    });
    await flush();
    expect(reads).toEqual(['job1']);
    ch.emit({ jobId: 'other', status: 'done' });
    ch.emit({ jobId: 'job1', status: 'running' });
    await flush();
    expect(reads).toEqual(['job1']);
    status = 'done';
    ch.emit({ jobId: 'job1', status: 'done' });
    expect(await w.done).toBe('done');
    expect(ch.released()).toBe(1);
    expect(ch.listeners()).toBe(0);
  });

  it('a job that already failed is found on ready', async () => {
    const ch = fakeChannel();
    const w = waitForDraft('p1', 'job2', { channel: ch.channel, jobStatus: async () => 'failed' });
    expect(await w.done).toBe('failed');
  });
});
