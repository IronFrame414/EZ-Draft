// EZD-2160 (AC-EZD-2160-1): the step log names every status and the call that had not answered.
import { describe, expect, it } from 'vitest';
import { createStepLog, stepReport } from './step-report';

function clock(times: number[]): () => number {
  let i = 0;
  return () => times[i++];
}

describe('EZD-2160 step log of a live-database test', () => {
  it('S1 keeps each step with its answer and its time, in order', async () => {
    const log = createStepLog(clock([0, 12, 100, 140]));
    const a = await log.timed(
      'prefill 590',
      async () => 'x',
      () => 'done',
    );
    const b = await log.timed(
      'POST resolve',
      async () => ({ status: 404 }),
      (r) => r.status,
    );
    expect(a).toBe('x');
    expect(b).toEqual({ status: 404 });
    expect(log.steps).toEqual([
      { step: 'prefill 590', answer: 'done', ms: 12 },
      { step: 'POST resolve', answer: 404, ms: 40 },
    ]);
  });

  it('S2 the report lists every status and says every step answered', async () => {
    const log = createStepLog(clock([0, 5, 5, 9, 9, 30]));
    await log.timed(
      'POST resolve',
      async () => 404,
      (s) => s,
    );
    await log.timed(
      'POST resolve',
      async () => 500,
      (s) => s,
    );
    await log.timed(
      'POST resolve',
      async () => 429,
      (s) => s,
    );
    expect(stepReport('R4', log.steps)).toBe(
      'Error in R4: every step answered; steps: 1. POST resolve: 404 (5 ms); 2. POST resolve: 500 (4 ms); 3. POST resolve: 429 (21 ms)',
    );
  });

  it('S3 a step still waiting when the test is stopped is named by its number', async () => {
    const log = createStepLog(clock([0, 7, 7]));
    await log.timed(
      'POST resolve',
      async () => 404,
      (s) => s,
    );
    void log.timed(
      'POST resolve',
      () => new Promise<number>(() => {}),
      (s) => s,
    );
    expect(stepReport('R2', log.steps)).toBe(
      'Error in R2: step 2 (POST resolve) had not answered; steps: 1. POST resolve: 404 (7 ms); 2. POST resolve: no answer yet',
    );
  });

  it('S4 a step that throws keeps the error name and its time, and the error still reaches the test', async () => {
    const log = createStepLog(clock([0, 3]));
    await expect(
      log.timed(
        'count slots',
        async () => {
          throw new TypeError('secret detail');
        },
        () => 'never',
      ),
    ).rejects.toThrow('secret detail');
    expect(log.steps).toEqual([{ step: 'count slots', answer: 'threw TypeError', ms: 3 }]);
  });

  it('S5 reset forgets the steps of the test before', async () => {
    const log = createStepLog(clock([0, 1]));
    await log.timed(
      'POST resolve',
      async () => 404,
      (s) => s,
    );
    log.reset();
    expect(log.steps).toEqual([]);
    expect(stepReport('R1', log.steps)).toBe('Error in R1: every step answered; steps: ');
  });
});
