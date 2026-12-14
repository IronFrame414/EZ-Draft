// EZD-2144 (S17 States "Offline: fully usable after first load"; S17 Offline status icon "Green offline_pin = pack
// cached; spinner while caching"): whether the worker is still storing what this page's load named (warm-message.ts
// startWarm sets it before the page's message goes out and clears it on the worker's "done" answer). The offline
// icon shows the spinner, not the green pin, while it is set: the field page's copy is stored the moment the page
// loads (sw-rules.mjs answerFieldPage), before the worker has stored the page's files and the parts that load on a
// tap, so a stored page alone does not mean the phone can work offline yet. Its own small module so the icon does
// not pull in the warm message code.
let pending = false;
const watchers = new Set<() => void>();

export const warmPending = (): boolean => pending;

export function setWarmPending(next: boolean): void {
  if (pending === next) return;
  pending = next;
  for (const tell of [...watchers]) tell();
}

// Tells `listener` when the answer changes. Answers the function that stops it.
export function onWarmPending(listener: () => void): () => void {
  watchers.add(listener);
  return () => void watchers.delete(listener);
}
