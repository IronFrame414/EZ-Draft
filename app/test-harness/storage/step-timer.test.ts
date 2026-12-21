// EZD-2208 (AC-EZD-2208-1): the step recorder storage.db.test.ts T13 and its afterAll use to say which step used up
// the time. A stub clock stands in for performance.now(); expected values are the stub's own readings.
import { describe, expect, it } from 'vitest';
import { stepTimer } from './step-timer';

function clock(...readings: number[]) {
  let i = 0;
  return () => readings[Math.min(i++, readings.length - 1)];
}

describe('EZD-2208 step timer', () => {
  it('records each finished step with its milliseconds, in order, and passes the result through', async () => {
    // start 0, end 12; start 12, end 4012.
    const t = stepTimer(clock(0, 12, 12, 4012));
    expect(await t.step('start upload', async () => 'a')).toBe('a');
    expect(await t.step('wait for offset', async () => 7)).toBe(7);
    expect(t.steps).toEqual([
      { name: 'start upload', ms: 12, outcome: 'done' },
      { name: 'wait for offset', ms: 4000, outcome: 'done' },
    ]);
    expect(t.report()).toBe('start upload 12 ms, wait for offset 4000 ms');
  });

  it('a failing step keeps its error and is marked failed', async () => {
    const t = stepTimer(clock(100, 350));
    const boom = new Error('boom');
    await expect(t.step('resume', () => Promise.reject(boom))).rejects.toBe(boom);
    expect(t.steps).toEqual([{ name: 'resume', ms: 250, outcome: 'failed' }]);
    expect(t.report()).toBe('resume 250 ms (failed)');
  });

  it('names the step still running when the test is ended mid-step, and how long it has run', async () => {
    // done: 0 -> 30; hung step starts at 30; the report reads the clock at 15030.
    const t = stepTimer(clock(0, 30, 30, 15030));
    await t.step('first chunk', async () => undefined);
    void t.step('resume HEAD', () => new Promise<never>(() => {}));
    expect(t.report()).toBe('first chunk 30 ms; still running: resume HEAD after 15000 ms');
  });

  it('an inner step (one request of an upload) is recorded and reported with the step around it', async () => {
    // outer starts 0; inner starts 5, ends 25; outer ends 40; second outer starts 40, its inner at 50; report at 9050.
    const t = stepTimer(clock(0, 5, 25, 40, 40, 50, 9050));
    await t.step('interrupted upload', () => t.step('interrupted upload PATCH', async () => undefined));
    void t.step('resume', () => t.step('resume HEAD', () => new Promise<never>(() => {})));
    expect(t.steps).toEqual([
      { name: 'interrupted upload PATCH', ms: 20, outcome: 'done' },
      { name: 'interrupted upload', ms: 40, outcome: 'done' },
    ]);
    expect(t.report()).toBe(
      'interrupted upload PATCH 20 ms, interrupted upload 40 ms; still running: resume after 9010 ms, resume HEAD after 9000 ms',
    );
  });

  it('says so when no step has finished', () => {
    expect(stepTimer(clock(0)).report()).toBe('no step finished');
  });
});
