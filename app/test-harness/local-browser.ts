// EZD-2067 (AC-EZD-2067-1): a Chromium for harness tests that run their own browser in Vitest, whose close cannot
// outlast a hook's time limit. On a busy Mac `browser.close()` took over 10 s (Vitest's hook limit) and failed
// test-harness/touch-targets.test.ts in afterAll. Here the browser runs as a server process this file holds, so
// close() asks it to close, waits the grace time (waitGrace below), and then stops the process by its own pid, which does not
// wait for the browser at all. Only the browser this file started is stopped.
import { chromium, type Browser, type BrowserServer } from '@playwright/test';

// The longest close() waits for the browser to close by itself: 3 s, well inside Vitest's 10 s hook limit.
export const CLOSE_GRACE_MS = 3000;

export type CloseResult = 'closed' | 'stopped';

export interface LocalBrowser {
  browser: Browser;
  // The browser process id, for tests that prove the process is gone.
  pid: number;
  // Resolves once the browser process has exited.
  exited: Promise<void>;
  // 'closed' when the browser closed by itself within the grace time, 'stopped' when its process was stopped.
  close(): Promise<CloseResult>;
}

export interface LocalBrowserOptions {
  graceMs?: number;
  // The polite close; tests replace it with one that never finishes.
  politeClose?: (server: BrowserServer) => Promise<void>;
  // EZD-2221: the clock the grace time runs on (performance.now and real timers by default). Tests that prove a
  // real browser's own close answers 'closed' pass a clock whose timer they never fire, so the answer comes from the
  // browser closing, not from a race with the grace time on a busy machine.
  clock?: GraceClock;
}

// EZD-2073: the grace wait, measured on the clock the callers and tests read (performance.now). A Node timer runs
// on the event loop's whole-millisecond clock, so setTimeout(200) can fire a fraction of a millisecond before 200 ms
// have passed on performance.now (199.857 ms on the GitHub runner, CI run 47432278541). So when a timer fires the
// clock is read, and the rest is waited again, until the full grace time has really passed. cancel() stops it.
export interface GraceWait {
  done: Promise<'late'>;
  cancel(): void;
}

export interface GraceClock {
  now(): number;
  setTimer(fn: () => void, ms: number): unknown;
  clearTimer(timer: unknown): void;
}

const REAL_CLOCK: GraceClock = {
  now: () => performance.now(),
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (timer) => clearTimeout(timer as NodeJS.Timeout),
};

export function waitGrace(graceMs: number, clock: GraceClock = REAL_CLOCK): GraceWait {
  const start = clock.now();
  let timer: unknown;
  let cancelled = false;
  const done = new Promise<'late'>((resolve) => {
    const check = () => {
      if (cancelled) return;
      const left = graceMs - (clock.now() - start);
      if (left <= 0) resolve('late');
      else timer = clock.setTimer(check, Math.ceil(left));
    };
    check();
  });
  return {
    done,
    cancel: () => {
      cancelled = true;
      clock.clearTimer(timer);
    },
  };
}

export async function openLocalBrowser(options: LocalBrowserOptions = {}): Promise<LocalBrowser> {
  const graceMs = options.graceMs ?? CLOSE_GRACE_MS;
  const politeClose = options.politeClose ?? ((server: BrowserServer) => server.close());
  const server = await chromium.launchServer();
  const child = server.process();
  const pid = child.pid;
  if (pid === undefined) throw new Error('the browser process has no pid');
  const exited = new Promise<void>((resolve) => {
    if (child.exitCode !== null || child.signalCode !== null) resolve();
    else child.once('exit', () => resolve());
  });
  let browser: Browser;
  try {
    browser = await chromium.connect(server.wsEndpoint());
  } catch (error) {
    child.kill('SIGKILL');
    throw error;
  }
  let result: Promise<CloseResult> | undefined;
  const close = (): Promise<CloseResult> => {
    result ??= (async (): Promise<CloseResult> => {
      const grace = waitGrace(graceMs, options.clock);
      const polite = politeClose(server).then(
        () => 'closed' as const,
        () => 'late' as const,
      );
      const first = await Promise.race([polite, grace.done]);
      grace.cancel();
      if (first === 'closed') return 'closed';
      // Sending the signal returns at once; nothing here waits for the browser.
      child.kill('SIGKILL');
      return 'stopped';
    })();
    return result;
  };
  return { browser, pid, exited, close };
}
