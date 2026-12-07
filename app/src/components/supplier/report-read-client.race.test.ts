// EZD-922a (found by the gate on app/e2e/supplier-states.spec.ts AC-EZD-922b-2; 11 rule 11 "Push, not poll"): the
// read made when the channel is ready can answer after a pushed job.progress, carrying the percent from before it.
// The pushed percent is the newer one and must stay. Pure test: a held fetch and a fake channel.
import { describe, expect, it } from 'vitest';
import type { ReportReadState } from '../../lib/supplier/report-read';
import { followReportRead } from './report-read-client';

type Payload = { jobId: string; status: string; progress: number };

describe('EZD-922a order report read: a late read does not undo a pushed percent', () => {
  it('keeps 70 from the push when the read begun before it answers 40 afterwards', async () => {
    let progress: ((p: Payload) => void) | null = null;
    const channel = async () => ({
      handle: {
        on: (_event: string, h: (p: Payload) => void) => {
          progress = h;
          return () => {};
        },
        onResync: () => () => {},
        ready: Promise.resolve(),
      } as never,
      release: () => {},
    });
    let answerRead: ((r: Response) => void) | null = null;
    const fetchImpl = () =>
      new Promise<Response>((resolve) => {
        answerRead = resolve;
      });
    const percents: number[] = [];
    const follow = followReportRead('p1', 'f1', 'j1', (p) => percents.push(p), {
      fetchImpl: fetchImpl as never,
      channel,
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(answerRead).not.toBeNull();
    // The job moves to 70 while the ready read (begun at 40) is still on its way.
    progress!({ jobId: 'j1', status: 'running', progress: 70 });
    const stale: ReportReadState = { status: 'running', jobId: 'j1', percent: 40 };
    answerRead!(new Response(JSON.stringify({ read: stale }), { status: 200 }));
    await new Promise((r) => setTimeout(r, 0));
    expect(percents).toEqual([70]);
    follow.stop();
  });
});
