// EZD-024 Step 6 (vault/plans/EZD-024.md): handled errors in browser code (EZD-013's service-worker
// registration, later screens) go to Sentry through the tunnel with their location as a tag.
// EZD-2080: the SDK no longer starts with the page (lib/errors/browser-start.ts), so a handled error that comes
// before the first uncaught error or input starts it here; a second start does nothing.
import * as Sentry from '@sentry/browser';
import { startBrowserSentry } from './browser-client';

export function captureBrowserError(error: unknown, location: string): void {
  startBrowserSentry();
  Sentry.withScope((scope) => {
    scope.setTag('ezd.location', location);
    Sentry.captureException(error);
  });
}
