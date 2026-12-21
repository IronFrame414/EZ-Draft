// EZD-3150 (AC-EZD-3150-1..4; 2.5D build spec "Starting a model" item 2; decision "Spec Q3. Layout import"; CLAUDE.md
// rule 5): the sketch read (layout.read_sketch) in stub mode. The stub replies are the committed recording's
// (sketch-read-recording.ts) or synthetic ones set per test; no live model is called. Expected values come from the
// acceptance criteria: "10'" is 120 in. and "8'" is 96 in.; the door's written "3'" is 3 x 12 = 36 in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { makeAiTestContext } from '../../../../test-harness/ai/context';
import { createFakeClock } from '../../../../test-harness/jobs/fake-clock';
import { expectSafeToRunTwice } from '../../../../test-harness/jobs/run-twice';
import { blockedAttempts } from '../../../../test-harness/net-guard/net-guard.mjs';
import { sketchReadOutputSchema } from '../../../lib/sketch/sketch-read';
import {
  clearStubRecordings,
  lastStubRequests,
  setStubRecording,
} from '../../ai/test-harness/stub';
import { aiReadHandler } from '../handlers/ai-read';
import type { JobQueue } from '../queue';
import type { JobRow } from '../registry';
import { runJobs } from '../runner';
import { getAiPurposes } from './index';
import { setSketchImageReader, sketchReadPurpose } from './sketch-read';
import { SKETCH_READ_STUB, sketchRecording } from './sketch-read-recording';

// The read never opens a database client: the stored file comes through the seam and nothing is written.
vi.mock('../db', () => ({
  createJobsDbClient: () => {
    throw new Error('EZD-3150: the sketch read must not open a database client in this test');
  },
}));

const TENANT = 'f3a1d6a4-1c55-4f2e-8a64-6b7a3b0b9c21';
const PROJECT = 'a7d2e1f0-5b3c-4d8e-9f10-2a3b4c5d6e7f';
const OTHER_TENANT = '0c7e2b9a-4d61-4f3a-9b8e-5a2d1c0f7e33';
const OTHER_PROJECT = '9e4b1c7d-2a3f-4e5b-8c6d-7f0a1b2c3d4e';
const FILE = '8b2f1d4e-6c3a-4f9b-8d72-1e5a4c3b2f77';
const image = { bucket: 'sources' as const, path: `${TENANT}/${PROJECT}/${FILE}` };

const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 16, 74, 70, 73, 70, 0, 1]);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const PDF = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x37, 0x0a, 0, 0, 0]);

const run = (reader: () => Promise<Uint8Array | null> = async () => PNG) => {
  setSketchImageReader(reader);
  return sketchReadPurpose.run(makeAiTestContext(), { image });
};

const stubReply = (reply: unknown) =>
  setStubRecording('anthropic', 'layout.read_sketch', sketchRecording(reply));

let guardBefore = 0;
beforeEach(() => {
  guardBefore = blockedAttempts().length;
});
afterEach(() => {
  setSketchImageReader(null);
  clearStubRecordings();
  expect(blockedAttempts().length, 'no test reaches the network').toBe(guardBefore);
});

// An in-memory job queue with the job_* fencing (as runner-write-error.test.ts), for one ai_read job.
function memoryQueue(payload: unknown, job: Partial<JobRow> = {}) {
  const row = {
    id: '6f1c9a52-3d0e-4a59-9a43-1b7f2f6f3150',
    tenant_id: TENANT,
    project_id: PROJECT,
    kind: 'ai_read',
    payload,
    state: null,
    status: 'queued',
    progress: 0,
    attempts: 0,
    max_attempts: 3,
    error: null,
    result: null,
    run_id: null,
    lease_expires_at: null,
    run_after: '2026-12-20T00:00:00Z',
    created_at: '2026-12-20T00:00:00Z',
    started_at: null,
    finished_at: null,
    created_by: null,
    ...job,
  } as unknown as JobRow;
  let claimed = false;
  const fenced = (jobId: string, runId: string, apply: () => void) => {
    if (row.id !== jobId || row.run_id !== runId || row.status !== 'running') return false;
    apply();
    return true;
  };
  const queue: JobQueue = {
    failExpired: async () => [],
    claim: async (runId) => {
      if (claimed) return null;
      claimed = true;
      Object.assign(row, { status: 'running', run_id: runId, attempts: row.attempts + 1 });
      return { ...row };
    },
    progress: async (jobId, runId, progress) =>
      fenced(jobId, runId, () => Object.assign(row, { progress })),
    complete: async (jobId, runId, result) =>
      fenced(jobId, runId, () => Object.assign(row, { status: 'done', result, run_id: null })),
    continueJob: async () => false,
    fail: async (jobId, runId, error) =>
      fenced(jobId, runId, () => Object.assign(row, { status: 'failed', error, run_id: null })),
  } as JobQueue;
  return { queue, row };
}

async function runQueued(payload: unknown, job: Partial<JobRow> = {}) {
  const q = memoryQueue(payload, job);
  const clock = createFakeClock(0);
  await runJobs({
    queue: q.queue,
    handlers: { ai_read: aiReadHandler } as never,
    clock: { now: clock.now, sleep: clock.sleep },
  });
  return q.row as unknown as { status: string; error: string | null; result: unknown };
}

const payload = { purpose: 'layout.read_sketch', input: { image } };

describe('EZD-3150 sketch read', () => {
  it('is registered for production too, and the committed recording answers it', () => {
    vi.stubEnv('VERCEL_ENV', 'production');
    try {
      expect(Object.keys(getAiPurposes())).toContain('layout.read_sketch');
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("AC-EZD-3150-1 a four-wall sketch: four corners, four walls, one door with its wall and width, 10' = 120 in. and 8' = 96 in. on their walls", async () => {
    const out = await run(async () => JPEG);
    expect(out).toEqual({
      status: 'read',
      corners: SKETCH_READ_STUB.corners,
      walls: SKETCH_READ_STUB.walls,
      openings: [{ kind: 'door', wall: 'w3', at: 0.4, widthText: "3'", widthIn: 36 }],
      dimensions: [
        { text: "10'", inches: 120, measures: { wall: 'w1' } },
        { text: "8'", inches: 96, measures: { wall: 'w2' } },
      ],
    });
    if (out.status !== 'read') throw new Error('read');
    expect(out.corners).toHaveLength(4);
    expect(out.walls).toHaveLength(4);
    expect(sketchReadOutputSchema.safeParse(out).success).toBe(true);
    const requests = lastStubRequests('anthropic');
    expect(requests).toHaveLength(1);
    expect(JSON.stringify(requests[0])).toContain('image/jpeg');
  });

  it('the image type sent is the one the first bytes show', async () => {
    await run(async () => PNG);
    expect(JSON.stringify(lastStubRequests('anthropic'))).toContain('image/png');
  });

  it('AC-EZD-3150-1 a dimension across corners and a window and cased opening are kept; feet-and-inches text is parsed', async () => {
    stubReply({
      ...SKETCH_READ_STUB,
      openings: [
        { kind: 'Window', wall: 'w1', at: 0.25, width: '36"' },
        { kind: 'cased opening', wall: 'w2', at: 0.5, width: null },
      ],
      dimensions: [
        { text: '12\'6"', wall: 'w1' },
        { text: '34 1/2', from: 'c1', to: 'c3' },
      ],
    });
    const out = await run();
    expect(out).toMatchObject({
      status: 'read',
      openings: [
        { kind: 'window', wall: 'w1', at: 0.25, widthText: '36"', widthIn: 36 },
        { kind: 'cased_opening', wall: 'w2', at: 0.5, widthText: null, widthIn: null },
      ],
      dimensions: [
        { text: '12\'6"', inches: 150, measures: { wall: 'w1' } },
        { text: '34 1/2', inches: 34.5, measures: { from: 'c1', to: 'c3' } },
      ],
    });
  });

  it('AC-EZD-3150-2 a written dimension the parser cannot read keeps its text and has no value', async () => {
    stubReply({
      ...SKETCH_READ_STUB,
      openings: [{ kind: 'door', wall: 'w3', at: 0.4, width: '3 ft?' }],
      dimensions: [
        { text: 'ten ft', wall: 'w1' },
        { text: "8'", wall: 'w2' },
      ],
    });
    const out = await run();
    expect(out).toMatchObject({
      status: 'read',
      openings: [{ widthText: '3 ft?', widthIn: null }],
      dimensions: [
        { text: 'ten ft', inches: null, measures: { wall: 'w1' } },
        { text: "8'", inches: 96, measures: { wall: 'w2' } },
      ],
    });
  });

  it('AC-EZD-3150-2 a reply with no walls is unreadable', async () => {
    for (const reply of [
      { corners: SKETCH_READ_STUB.corners, walls: [], openings: [], dimensions: [] },
      { corners: [], walls: null },
      {},
    ]) {
      stubReply(reply);
      expect(await run()).toEqual({ status: 'unreadable' });
    }
  });

  it('AC-EZD-3150-2 a missing, empty, non-image (PDF or HEIC) or over-limit file is unreadable and calls no model', async () => {
    const heic = new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 104, 101, 105, 99]);
    const big = new Uint8Array(4_000_001);
    big.set(JPEG);
    for (const bytes of [null, new Uint8Array(0), PDF, heic, big]) {
      expect(await run(async () => bytes)).toEqual({ status: 'unreadable' });
    }
    expect(lastStubRequests('anthropic')).toEqual([]);
  });

  it('a file at the limit is read', async () => {
    const atLimit = new Uint8Array(4_000_000);
    atLimit.set(PNG);
    expect((await run(async () => atLimit)).status).toBe('read');
  });

  it('AC-EZD-3150-3 the output schema refuses a wall naming a corner not listed and an opening on a wall not listed', () => {
    const good = {
      status: 'read',
      corners: SKETCH_READ_STUB.corners,
      walls: SKETCH_READ_STUB.walls,
      openings: [{ kind: 'door', wall: 'w3', at: 0.4, widthText: "3'", widthIn: 36 }],
      dimensions: [{ text: "10'", inches: 120, measures: { wall: 'w1' } }],
    };
    expect(sketchReadOutputSchema.safeParse(good).success).toBe(true);
    const bad = [
      { ...good, walls: [...good.walls.slice(0, 3), { id: 'w4', from: 'c4', to: 'c9' }] },
      { ...good, openings: [{ ...good.openings[0], wall: 'w9' }] },
      { ...good, dimensions: [{ text: "10'", inches: 120, measures: { wall: 'w9' } }] },
      { ...good, dimensions: [{ text: "10'", inches: 120, measures: { from: 'c1', to: 'c9' } }] },
      { ...good, corners: [...good.corners, { id: 'c1', x: 1, y: 1 }] },
    ];
    for (const v of bad) expect(sketchReadOutputSchema.safeParse(v).success).toBe(false);
  });

  it('AC-EZD-3150-3 a reply with a dangling corner or wall fails the job with invalid_result', async () => {
    setSketchImageReader(async () => PNG);
    stubReply({
      ...SKETCH_READ_STUB,
      walls: [...SKETCH_READ_STUB.walls.slice(0, 3), { id: 'w4', from: 'c4', to: 'c9' }],
    });
    expect(await runQueued(payload)).toMatchObject({ status: 'failed', error: 'invalid_result' });

    stubReply({ ...SKETCH_READ_STUB, openings: [{ kind: 'door', wall: 'w9', at: 0.5 }] });
    expect(await runQueued(payload)).toMatchObject({ status: 'failed', error: 'invalid_result' });
  });

  it('AC-EZD-3150-4 a queued read of its own project finishes with the read', async () => {
    setSketchImageReader(async () => PNG);
    const row = await runQueued(payload);
    expect(row.status).toBe('done');
    expect(row.result).toMatchObject({ purpose: 'layout.read_sketch', output: { status: 'read' } });
  });

  it('AC-EZD-3150-4 a file of another company or another project is never read: the job fails invalid_payload', async () => {
    const reader = vi.fn(async () => PNG);
    setSketchImageReader(reader);
    for (const path of [
      `${OTHER_TENANT}/${PROJECT}/${FILE}`,
      `${TENANT}/${OTHER_PROJECT}/${FILE}`,
    ]) {
      const row = await runQueued({
        purpose: 'layout.read_sketch',
        input: { image: { ...image, path } },
      });
      expect(row).toMatchObject({ status: 'failed', error: 'invalid_payload' });
    }
    expect(reader).not.toHaveBeenCalled();
    expect(lastStubRequests('anthropic')).toEqual([]);
  });

  it('AC-EZD-3150-4 takes only a sources bucket path', () => {
    expect(sketchReadPurpose.input.safeParse({ image }).success).toBe(true);
    expect(sketchReadPurpose.input.safeParse({ image: { ...image, bucket: 'jobs' } }).success).toBe(
      false,
    );
    expect(sketchReadPurpose.input.safeParse({ image, extra: 1 }).success).toBe(false);
  });

  it('AC-EZD-3150-4 reads only the named file and writes nothing (no database client is opened)', async () => {
    const reader = vi.fn(async () => PNG);
    await run(reader);
    expect(reader).toHaveBeenCalledTimes(1);
    expect(reader).toHaveBeenCalledWith(image);
  });

  it('AC-EZD-3150-4 is safe to run twice', async () => {
    setSketchImageReader(async () => PNG);
    await expectSafeToRunTwice('ai_read', {
      payload,
      job: { tenant_id: TENANT, project_id: PROJECT },
    });
  });
});
