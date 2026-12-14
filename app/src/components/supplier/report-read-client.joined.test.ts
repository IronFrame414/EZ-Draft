// EZD-2099 (AC-EZD-2099-1, AC-EZD-2099-2; S12 States "Loading: progress bar ... while reading the order report"; 11
// rule 11 "Push, not poll"): when the project's live channel reports it has joined, the order report job is read
// once, so progress written while joining is shown. The channel is the real hub (lib/realtime/hub) over the fake
// adapter (test-harness/realtime/fake-adapter): its join is held by holding the token, and no job.progress message
// is ever emitted here, so every percent comes from a read made at a join. Expected numbers are the ticket's: the
// job is at 40 before the join and is moved to 70 while joining, so 70 is shown right after the join.
// AC-EZD-2099-4 (the gate passes): the gate's test step runs the app Vitest project and its e2e stage every spec in
// app/e2e; the last test shows both take this ticket's test files.
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { createOnlineSource } from '../../lib/network';
import type { RealtimeToken } from '../../lib/realtime/adapter';
import { createRealtimeHub } from '../../lib/realtime/hub';
import type { ReportReadState } from '../../lib/supplier/report-read';
import { createFakeAdapter, flush } from '../../../test-harness/realtime/fake-adapter';
import { followReportRead, type ChannelSource } from './report-read-client';

const SELF = randomUUID();
const TOKEN: RealtimeToken = {
  url: 'http://127.0.0.1:54321',
  apiKey: 'publishable-test-key',
  accessToken: 't1',
  expiresAt: 4_102_444_800,
  appUserId: SELF,
};

// Lets the hub's promise chains and a read (fetch, then its JSON body) finish.
const settle = async () => {
  for (let i = 0; i < 3; i++) {
    await flush();
    await new Promise((r) => setTimeout(r, 0));
  }
};

function setup(opts: { holdToken?: boolean } = {}) {
  const adapter = createFakeAdapter();
  let giveToken: (t: RealtimeToken) => void = () => {};
  const fetchToken = opts.holdToken
    ? () =>
        new Promise<RealtimeToken>((resolve) => {
          giveToken = resolve;
        })
    : async () => TOKEN;
  const hub = createRealtimeHub({
    fetchToken,
    adapter,
    env: { online: createOnlineSource(new EventTarget(), { onLine: true }) },
    onSessionEnded: () => {},
  });
  const projectId = randomUUID();
  // As the client's own source: the handle is handed over one turn after it is taken.
  const channel: ChannelSource = async () => {
    const handle = hub.project(projectId);
    return { handle, release: () => handle.release() };
  };
  const job = { state: { status: 'running', jobId: 'j1', percent: 40 } as ReportReadState };
  const urls: string[] = [];
  const fetchImpl = vi.fn(async (url: string) => {
    urls.push(url);
    return new Response(JSON.stringify({ read: job.state }), { status: 200 });
  });
  const percents: number[] = [];
  const follow = () =>
    followReportRead(projectId, 'f1', 'j1', (p) => percents.push(p), {
      fetchImpl: fetchImpl as never,
      channel,
    });
  const projectChannel = () => adapter.channelsFor('project:').filter((c) => !c.removed);
  return {
    adapter,
    hub,
    projectId,
    job,
    fetchImpl,
    urls,
    percents,
    follow,
    projectChannel,
    join: () => giveToken(TOKEN),
  };
}

describe('EZD-2099 order report read: the job is read when the live channel joins', () => {
  it('AC-EZD-2099-2 a job moved from 40 to 70 before the join is shown as 70 right after it, with no live message', async () => {
    const t = setup({ holdToken: true });
    const follow = t.follow();
    await settle();
    // Still joining: nothing is read and nothing is shown yet by the follow.
    expect(t.projectChannel()).toHaveLength(0);
    expect(t.fetchImpl).toHaveBeenCalledTimes(0);
    expect(t.percents).toEqual([]);

    // The job moves while the page is joining: no channel, so no message carries it.
    t.job.state = { status: 'running', jobId: 'j1', percent: 70 };
    await settle();
    expect(t.fetchImpl).toHaveBeenCalledTimes(0);

    t.join();
    await settle();
    expect(t.projectChannel()).toHaveLength(1);
    expect(t.projectChannel()[0]!.delivered).toEqual(['SUBSCRIBED']);
    // One read, made at the join, and the bar gets 70.
    expect(t.fetchImpl).toHaveBeenCalledTimes(1);
    expect(t.urls).toEqual([`/api/projects/${t.projectId}/supplier-tags/report-read?file=f1`]);
    expect(t.percents).toEqual([70]);
    follow.stop();
  });

  it('AC-EZD-2099-1 reads once more on each rejoin', async () => {
    const t = setup();
    const follow = t.follow();
    await settle();
    expect(t.fetchImpl).toHaveBeenCalledTimes(1);
    expect(t.percents).toEqual([40]);

    // The connection drops; the job moves to 70 while the page is away; the channel joins again.
    t.adapter.closeSocket();
    await settle();
    t.job.state = { status: 'running', jobId: 'j1', percent: 70 };
    expect(t.fetchImpl).toHaveBeenCalledTimes(1);
    t.adapter.openSocket();
    await settle();
    expect(t.projectChannel()[0]!.delivered).toEqual(['SUBSCRIBED', 'SUBSCRIBED']);
    expect(t.fetchImpl).toHaveBeenCalledTimes(2);
    expect(t.percents).toEqual([40, 70]);
    follow.stop();
  });

  it('AC-EZD-2099-1 a channel already joined when the read is followed counts as a join: one read', async () => {
    const t = setup();
    const other = t.hub.project(t.projectId);
    await settle();
    expect(other.status).toBe('subscribed');
    t.job.state = { status: 'running', jobId: 'j1', percent: 70 };

    const follow = t.follow();
    await settle();
    expect(t.fetchImpl).toHaveBeenCalledTimes(1);
    expect(t.percents).toEqual([70]);
    follow.stop();
    other.release();
  });

  it('AC-EZD-2099-1 a job that ended while joining resolves the follow at the join', async () => {
    const t = setup({ holdToken: true });
    const follow = t.follow();
    await settle();
    t.job.state = { status: 'done', jobId: 'j1' };
    t.join();
    await expect(follow.done).resolves.toEqual({ status: 'done', jobId: 'j1' });
    expect(t.fetchImpl).toHaveBeenCalledTimes(1);
    expect(t.percents).toEqual([]);
    await settle();
    // The follow released its handle: the project channel is gone.
    expect(t.projectChannel()).toHaveLength(0);
  });
});

describe("EZD-2099 the gate runs this ticket's tests", () => {
  it("AC-EZD-2099-4 the gate's test step and browser stage take this ticket's test files", () => {
    const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
    const read = (rel: string) => readFileSync(path.join(appDir, rel), 'utf8');
    expect(read('vitest.config.mts')).toContain(
      "include: ['src/**/*.test.{ts,tsx}', 'test-harness/**/*.test.ts']",
    );
    for (const file of [
      'src/components/supplier/report-read-client.joined.test.ts',
      'src/components/supplier/OrderReportCard.test.tsx',
    ])
      expect(existsSync(path.join(appDir, file)), file).toBe(true);
    expect(read('playwright.config.ts')).toContain("testDir: path.join(app, 'e2e')");
    for (const spec of ['e2e/ezd-2099-report-progress.spec.ts', 'e2e/supplier-states.spec.ts'])
      expect(existsSync(path.join(appDir, spec)), spec).toBe(true);
  });
});
