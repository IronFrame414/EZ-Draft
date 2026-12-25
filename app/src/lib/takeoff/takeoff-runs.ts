// EZD-3113 (2.5D build spec "Takeoff": "computed from the model on every change and never typed in"; ticket: "each
// change starts a recompute in the worker with no fixed wait, at most one run at a time with the newest model run
// next"; AC-EZD-3113-4): the live takeoff's run order. No React, no geometry.
// - A change (`poke`) with no run in flight starts one at once; there is no wait.
// - A change while a run is in flight marks the model changed; when the run ends, one more run starts, reading the
//   model as it is then, so ten quick changes give one run in flight and one after it, never two at a time.
// - A run whose model changed while it ran is not shown: the next run's answer is, so the table ends on the newest
//   model's numbers.
export type TakeoffRuns = {
  /** The model (or what the takeoff reads) changed. */
  readonly poke: () => void;
  /** A run is in flight. */
  readonly busy: () => boolean;
  /** No more runs start and no answer is given. */
  readonly stop: () => void;
};

export function createTakeoffRuns<T>(o: {
  /** One run, reading the newest inputs when it is called. */
  readonly run: () => Promise<T>;
  /** The answer of a run whose inputs did not change while it ran. */
  readonly done: (result: T) => void;
  /** Such a run failed. */
  readonly failed: () => void;
}): TakeoffRuns {
  let running = false;
  let changed = false;
  let stopped = false;

  const finish = (give: () => void) => {
    running = false;
    if (stopped) return;
    if (changed) start();
    else give();
  };

  function start() {
    running = true;
    changed = false;
    let p: Promise<T>;
    try {
      p = o.run();
    } catch (e) {
      p = Promise.reject(e);
    }
    p.then(
      (r) => finish(() => o.done(r)),
      () => finish(o.failed),
    );
  }

  return {
    poke() {
      if (stopped) return;
      if (running) changed = true;
      else start();
    },
    busy: () => running,
    stop() {
      stopped = true;
    },
  };
}
