// EZD-2188 (11 Operations "Exports, imports, renders and AI reads run in the background queue and never block the
// editor"; flaky-test audit 2026-12-17 row 3): a background job runs in the same Node process as the requests of
// the function that started it, so a long step that never returns to the event loop leaves every other request
// unanswered until it ends. A job awaits this between its steps: the requests that came in meanwhile are answered,
// then the job goes on.
export function eventLoopTurn(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

/** How long a job stands aside after a long step (EZD-2188). */
export const EVENT_LOOP_PAUSE_MS = 20;

// One turn lets the event loop take what is ready, but a request is answered over several turns (its bytes are
// read, its file or database answer comes back, its answer is written). After a long step a job stands aside for
// EVENT_LOOP_PAUSE_MS, so a request that waited through that step is answered before the next long step starts,
// not after all of them.
export function eventLoopPause(ms: number = EVENT_LOOP_PAUSE_MS): Promise<void> {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}
