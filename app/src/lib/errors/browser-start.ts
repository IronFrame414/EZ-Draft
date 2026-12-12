// EZD-2080 (AC-EZD-2080-2; 11 Budgets download size; CLAUDE.md rule 11): browser error reporting stays always on, but
// the Sentry SDK is no longer part of any page's first download. Every page starts this small watcher instead. It
// keeps the uncaught errors and unhandled promise rejections the window reports, and asks for the SDK
// (lib/errors/browser-client.ts) at the first of them, or at the person's first pointer, touch or key input, so later
// errors are reported even when the network has gone since. Once the SDK has started, the kept errors are handed to
// it through the window handlers it installs (the path they would have taken had it been there), and the watcher
// stops listening. A download that fails is asked for again at the next error or input.
// This file imports nothing, so nothing of the SDK reaches a first download through it.

// What the SDK start takes back: the errors and rejections kept while it was not there, oldest first.
export type KeptError =
  | { kind: 'error'; event: ErrorEvent }
  | { kind: 'rejection'; event: PromiseRejectionEvent };

// The most errors kept while the SDK is not there; later ones are dropped (a page that throws in a loop).
export const KEPT_ERRORS_MAX = 20;

// The first of these on the window is the person's first action on the page.
export const FIRST_INPUT_EVENTS = ['pointerdown', 'pointermove', 'keydown', 'touchstart'] as const;

/**
 * EZD-2138: true for a pointermove the browser made itself, not the person. Headless Chromium on Linux (the GitHub
 * runner) sends one pointermove at the viewport's corner, client (0, 0), when a page first lays out, with no pointer
 * having moved; counting it as the first input put the SDK in the editor's first download there. A move at exactly
 * (0, 0) is therefore not a first input: the watcher keeps listening, and the person's next move, press, touch or key
 * asks for the SDK. Errors ask for it as before.
 */
export function isBrowserMadeMove(event: Event): boolean {
  if (event.type !== 'pointermove') return false;
  const { clientX, clientY } = event as PointerEvent;
  return clientX === 0 && clientY === 0;
}

type StartWindow = Pick<Window, 'addEventListener' | 'removeEventListener'>;
type SdkModule = { startBrowserSentry(kept?: readonly KeptError[]): void };

const loadSdk = (): Promise<SdkModule> => import('./browser-client');

/**
 * Starts the watcher on `win`. Returns a function that stops it (tests); once the SDK has started the watcher has
 * already stopped itself.
 */
export function startBrowserErrorReporting(
  win: StartWindow = window,
  load: () => Promise<SdkModule> = loadSdk,
): () => void {
  const kept: KeptError[] = [];
  let loading = false;
  let done = false;

  const unlistenInput = () => {
    for (const type of FIRST_INPUT_EVENTS) win.removeEventListener(type, onInput, true);
  };
  const stop = () => {
    done = true;
    unlistenInput();
    win.removeEventListener('error', onError);
    win.removeEventListener('unhandledrejection', onRejection);
  };
  const ask = () => {
    if (loading || done) return;
    loading = true;
    load().then(
      (sdk) => {
        if (done) return;
        // The SDK's handlers are on the window from here, so the watcher's own go in the same turn: no error is
        // seen by both or by neither.
        sdk.startBrowserSentry(kept);
        stop();
      },
      () => {
        loading = false;
      },
    );
  };
  const keep = (item: KeptError) => {
    if (kept.length < KEPT_ERRORS_MAX) kept.push(item);
    ask();
  };
  function onError(event: Event) {
    keep({ kind: 'error', event: event as ErrorEvent });
  }
  function onRejection(event: Event) {
    keep({ kind: 'rejection', event: event as PromiseRejectionEvent });
  }
  function onInput(event: Event) {
    if (isBrowserMadeMove(event)) return;
    unlistenInput();
    ask();
  }

  win.addEventListener('error', onError);
  win.addEventListener('unhandledrejection', onRejection);
  for (const type of FIRST_INPUT_EVENTS) win.addEventListener(type, onInput, { capture: true, passive: true });
  return stop;
}
