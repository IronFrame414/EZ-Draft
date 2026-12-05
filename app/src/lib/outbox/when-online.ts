// EZD-1403 (S02 States "Offline"; phase-14 EZD-1403 row "Finish import ... queue"; vault/build/assumptions/EZD-1403.md
// Settled "Finish import ... queue"): an Import review open when the connection drops can press Finish import; the
// request waits here until the browser is online again, then goes after what the review's save queue holds (EZD-313
// order: the saves first, then Finish). Resolves at once when online; `stop` gives up (the page closed).
import { createOnlineSource, type OnlineSource } from '../network';

export function whenOnline(source: OnlineSource = createOnlineSource()): {
  ready: Promise<void>;
  stop: () => void;
} {
  if (source.getSnapshot()) return { ready: Promise.resolve(), stop: () => {} };
  let off: () => void = () => {};
  const ready = new Promise<void>((resolve) => {
    off = source.subscribe(() => {
      if (!source.getSnapshot()) return;
      off();
      resolve();
    });
  });
  return { ready, stop: () => off() };
}
