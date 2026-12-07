// EZD-2076 (AC-EZD-2076-2): the read the 3D browser specs wait on (e2e/helpers/scene-3d-read.ts), run here as the
// page runs it. The walk numbers are the ones in the failing CI trace (run 47840442542, e2e devices shard 3,
// scene-3d-walk.spec.ts:201): the camera started at (1200, 1080) heading 1.0303768265243125 rad and was read at
// (1212.641601707216, 1101.069336178694): 12.6416 x cos + 21.0693 x sin = 6.504 + 18.067 = 24.57" ahead, over the
// 12" the test asks for, in a read that came back after the old 5 s poll had ended.
// AC-EZD-2076-4 (the gate passes): the gate's test step runs this file, and its e2e step runs the specs that use the
// helper (e2e/helpers/scene-3d.ts lists them).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { readScene3dOver } from '../../e2e/helpers/scene-3d-read';

type Hook = { stats(): { frames: number }; camera(): { position: number[] } };
const g = globalThis as unknown as { __ezdraft3d?: Hook };

const hookWith = (o: { frames?: () => number; position?: () => number[] }): Hook => ({
  stats: () => ({ frames: o.frames?.() ?? 0 }),
  camera: () => ({ position: o.position?.() ?? [0, 0, 0] }),
});

describe('EZD-2076 the in-page read of the 3D specs', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  });
  afterEach(() => {
    vi.useRealTimers();
    delete g.__ezdraft3d;
  });

  it('answers at once when the frame is already drawn, however late the question arrives', async () => {
    g.__ezdraft3d = hookWith({ frames: () => 1 });
    await expect(readScene3dOver({ reading: { what: 'frames' }, over: 0, limitMs: 5000 })).resolves.toBe(1);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('waits for the first frame and answers when it is drawn', async () => {
    let frames = 0;
    g.__ezdraft3d = hookWith({ frames: () => frames });
    let answer: number | null = null;
    void readScene3dOver({ reading: { what: 'frames' }, over: 0, limitMs: 5000 }).then((v) => {
      answer = v;
    });
    await vi.advanceTimersByTimeAsync(4400);
    expect(answer).toBeNull();
    frames = 1;
    await vi.advanceTimersByTimeAsync(50);
    expect(answer).toBe(1);
  });

  it('waits for the hook: no hook reads as 0 frames', async () => {
    let answer: number | null = null;
    void readScene3dOver({ reading: { what: 'frames' }, over: 0, limitMs: 5000 }).then((v) => {
      answer = v;
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(answer).toBeNull();
    g.__ezdraft3d = hookWith({ frames: () => 2 });
    await vi.advanceTimersByTimeAsync(50);
    expect(answer).toBe(2);
  });

  it('gives the last value when the limit passes, so the assertion still fails on a scene that draws nothing', async () => {
    g.__ezdraft3d = hookWith({ frames: () => 0 });
    let answer: number | null = null;
    void readScene3dOver({ reading: { what: 'frames' }, over: 0, limitMs: 5000 }).then((v) => {
      answer = v;
    });
    await vi.advanceTimersByTimeAsync(4950);
    expect(answer).toBeNull();
    await vi.advanceTimersByTimeAsync(50);
    expect(answer).toBe(0);
  });

  it('reads how far the camera is ahead along the heading (the CI trace: 24.57")', async () => {
    g.__ezdraft3d = hookWith({ position: () => [1212.641601707216, 1101.069336178694, 66] });
    const ahead = await readScene3dOver({
      reading: { what: 'ahead', from: [1200, 1080], heading: 1.0303768265243125 },
      over: 12,
      limitMs: 5000,
    });
    expect(ahead).toBeCloseTo(24.57, 2);
  });

  // AC-EZD-2076-1 (the cause, found from the CI traces): the page answered the test's read late. Run 47840442542,
  // scene-3d-walk.spec.ts:201: the one camera() read of the old poll took 6.5 s (43,751 to 50,239 ms in the trace)
  // against the poll's 5 s, so the poll ended with no answer, though the camera stood 24.57" ahead (over the 12" asked
  // for). The same late answer is modelled here both ways: a wait whose 5 s run on the test's clock gets nothing; the
  // in-page read, whose 5 s start when the page takes the question, gets the 24.57".
  it('AC-EZD-2076-1 an answer that takes 6.5 s is lost by a 5 s wait on the test clock and read by the in-page wait', async () => {
    g.__ezdraft3d = hookWith({ position: () => [1212.641601707216, 1101.069336178694, 66] });
    const ask = { reading: { what: 'ahead' as const, from: [1200, 1080] as const, heading: 1.0303768265243125 }, over: 12, limitMs: 5000 };
    // The busy page takes the question 6.5 s after the test asks it.
    const late = () => new Promise<number>((resolve) => setTimeout(() => void readScene3dOver(ask).then(resolve), 6500));

    // The old wait: the answer must be back within 5 s of asking.
    let old: number | 'no answer' | null = null;
    void Promise.race([late(), new Promise<'no answer'>((r) => setTimeout(() => r('no answer'), 5000))]).then((v) => {
      old = v;
    });
    await vi.advanceTimersByTimeAsync(5000);
    expect(old).toBe('no answer');

    // The new wait: no limit on the test's side; the page's 5 s start at the read.
    let now: number | null = null;
    void late().then((v) => {
      now = v;
    });
    await vi.advanceTimersByTimeAsync(6500);
    expect(now).toBeCloseTo(24.57, 2);
  });

  it('a camera that has not gone far enough is waited for, then read as it is', async () => {
    // 6" east of the start, heading east: 6" ahead, under the 12" asked for.
    g.__ezdraft3d = hookWith({ position: () => [106, 50, 66] });
    let answer: number | null = null;
    void readScene3dOver({
      reading: { what: 'ahead', from: [100, 50], heading: 0 },
      over: 12,
      limitMs: 5000,
    }).then((v) => {
      answer = v;
    });
    await vi.advanceTimersByTimeAsync(4950);
    expect(answer).toBeNull();
    await vi.advanceTimersByTimeAsync(50);
    expect(answer).toBe(6);
  });
});
