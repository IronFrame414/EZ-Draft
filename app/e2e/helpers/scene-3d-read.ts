// EZD-2076 (AC-EZD-2076-2): the one read the 3D browser specs wait on, run inside the page (page.evaluate sends this
// function's text, so it uses nothing outside itself).
// Why in the page: on the GitHub runner a page that is busy drawing the 3D scene in software WebGL answers a read
// from the test 1 to 6 seconds late (CI runs 47840442542, 47837743545: `camera()` took 6.5 s while the benchmark
// scene drew at 2880 x 1920; a `stats().frames` read took 3.3 s). An `expect.poll` with a 5 s limit then ended before
// its answer came back, though the answer was right (the camera had walked 24.57", the frame had been drawn). Here
// the limit runs on the page's own clock from the moment the page takes the question, and the value read last
// always comes back, so the spec's assertion sees it.
// The reads are the 3D dev hook's (editor/dev-hooks.ts `__ezdraft3d`): the frames drawn of the scene, or how far the
// camera is ahead of a start point along a heading (model inches).
export type Scene3dReading =
  | { readonly what: 'frames' }
  | { readonly what: 'ahead'; readonly from: readonly [number, number]; readonly heading: number };

export type Scene3dReadOver = {
  readonly reading: Scene3dReading;
  // Resolves as soon as the value is more than this.
  readonly over: number;
  // The longest wait on the page's clock; then the last value read is the answer.
  readonly limitMs: number;
};

// The value once it is over `over`, or the last value read when `limitMs` has passed. 0 while there is no 3D hook.
export function readScene3dOver(o: Scene3dReadOver): Promise<number> {
  type Hook = { stats(): { frames: number }; camera(): { position: number[] } };
  const read = (): number => {
    const hook = (globalThis as unknown as { __ezdraft3d?: Hook }).__ezdraft3d;
    if (hook === undefined) return 0;
    const r = o.reading;
    if (r.what === 'frames') return hook.stats().frames;
    const p = hook.camera().position;
    return (p[0]! - r.from[0]) * Math.cos(r.heading) + (p[1]! - r.from[1]) * Math.sin(r.heading);
  };
  return new Promise<number>((resolve) => {
    const began = performance.now();
    const step = (): void => {
      const value = read();
      if (value > o.over || performance.now() - began >= o.limitMs) resolve(value);
      else setTimeout(step, 50);
    };
    step();
  });
}
