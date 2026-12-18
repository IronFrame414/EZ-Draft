// EZD-2190 (AC-EZD-2190-1, -3): the fresh-stream precondition of the edit lock e2e steps. Fakes only: no
// database, no Realtime. The stop comes 600 s after the stream starts (R-048, local Realtime log
// "Tenant realtime-dev has been terminated: {:shutdown, :rebalancing}" 10 minutes after "Starting stream").
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  FRESH_STREAM_MIN_LEFT_MS,
  STREAM_LIFETIME_MS,
  freshStreamWith,
  type FreshStreamDeps,
} from './realtime-stream';

// A fake stream: `ages` are the answers of successive age reads; the clock moves only on sleep.
function fake(ages: Array<number | null>) {
  let t = 0;
  let i = 0;
  const log: string[] = [];
  const deps: FreshStreamDeps = {
    age: async () => {
      const a = ages[Math.min(i, ages.length - 1)];
      i++;
      log.push(`age:${a}`);
      return a;
    },
    join: async () => {
      log.push('join');
      return async () => {
        log.push('close');
      };
    },
    sleep: async (ms) => {
      t += ms;
      log.push(`sleep:${ms}`);
    },
    now: () => t,
  };
  return { deps, log, elapsed: () => t };
}

describe('EZD-2190 freshStream', () => {
  it('uses the spec values: a 600 s stream life and 30 s left before a step', () => {
    expect(STREAM_LIFETIME_MS).toBe(600_000);
    expect(FRESH_STREAM_MIN_LEFT_MS).toBe(30_000);
  });

  it('a running stream with more than 30 s left is used as it is: no join, no wait', async () => {
    const f = fake([100_000]);
    expect(await freshStreamWith(f.deps)).toEqual({ waitedForStop: false, joined: false });
    expect(f.log).toEqual(['age:100000']);
  });

  it('exactly 30 s left is enough', async () => {
    const f = fake([570_000]);
    expect(await freshStreamWith(f.deps)).toEqual({ waitedForStop: false, joined: false });
  });

  it('no stream running: one join starts it, the join is closed once the stream runs', async () => {
    const f = fake([null, null, 200]);
    expect(await freshStreamWith(f.deps)).toEqual({ waitedForStop: false, joined: true });
    expect(f.log).toEqual(['age:null', 'join', 'age:null', 'sleep:250', 'age:200', 'close']);
  });

  it('a stream with less than 30 s left is waited out until it stops, then a join starts a new one', async () => {
    const f = fake([590_000, 590_250, null, null, 50]);
    expect(await freshStreamWith(f.deps)).toEqual({ waitedForStop: true, joined: true });
    expect(f.log).toEqual([
      'age:590000',
      'sleep:250',
      'age:590250',
      'sleep:250',
      'age:null',
      'join',
      'age:null',
      'sleep:250',
      'age:50',
      'close',
    ]);
  });

  it('a stream that never stops is an error after 30 s plus the 20 s start limit, not a pass', async () => {
    const f = fake([595_000]);
    await expect(freshStreamWith(f.deps)).rejects.toThrow('realtime_stream_did_not_stop');
    expect(f.elapsed()).toBe(50_000);
    expect(f.log).not.toContain('join');
  });

  it('a stream that does not start within 20 s is an error, and the join is still closed', async () => {
    const f = fake([null]);
    await expect(freshStreamWith(f.deps)).rejects.toThrow('realtime_stream_not_started');
    expect(f.elapsed()).toBe(20_000);
    expect(f.log.at(-1)).toBe('close');
  });
});

// AC-EZD-2190-4: no timeout is raised and no check is taken out of the two files this ticket changed. The values are
// the ones both files had before EZD-2190 (develop 8f0ccab30): every test or expect timeout in order, and the
// number of expect( and expect.poll( calls. freshStream's own limits are pinned by the tests above.
describe('AC-EZD-2190-4 the edit lock tests keep their time limits and checks', () => {
  const read = (rel: string) =>
    readFileSync(fileURLToPath(new URL(`../../e2e/${rel}`, import.meta.url)), 'utf8');
  const limits = (src: string) =>
    [...src.matchAll(/(?:timeout: |setTimeout\()([\d_]+)/g)].map((m) => Number(m[1].replace(/_/g, '')));
  const count = (src: string, s: string) => src.split(s).length - 1;

  it('edit-lock.spec.ts: E1, E2 and E3 at 180 s, the viewer toast at 8 s, 58 expects and 3 polls', () => {
    const src = read('edit-lock.spec.ts');
    expect(limits(src)).toEqual([180_000, 180_000, 180_000, 8000]);
    expect(count(src, 'expect(')).toBe(58);
    expect(count(src, 'expect.poll(')).toBe(3);
  });

  it('plan-rcp-detail.ts: the same 23 time limits in the same order, 132 expects and 16 polls', () => {
    const src = read('screen-states-editor-tabs/plan-rcp-detail.ts');
    expect(limits(src)).toEqual([
      30_000, 30_000, 60_000, 20_000, 180_000, 180_000, 120_000, 90_000, 90_000, 20_000, 180_000, 90_000,
      120_000, 90_000, 15_000, 90_000, 20_000, 180_000, 90_000, 90_000, 15_000, 15_000, 90_000,
    ]);
    expect(count(src, 'expect(')).toBe(132);
    expect(count(src, 'expect.poll(')).toBe(16);
  });
});
