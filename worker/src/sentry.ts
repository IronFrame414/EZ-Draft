// EZD-1104b (docs/architecture.md "Render worker contract"; Settled "Error reporting"): the worker's error
// reporting. The Node Sentry SDK at the app's @sentry/* version, the placeholder DSN, the tunnel
// `<app origin>/api/monitoring`, the tag ezd.source=worker and the app's own scrubEvent, so the worker holds no Sentry
// secret and no new key, and its errors get the app's dedupe and owner email. No tracing, no default integrations.
import * as Sentry from '@sentry/node';
import { scrubEvent } from '../../app/src/lib/errors/scrub.ts';

// The app's PLACEHOLDER_DSN (app/src/lib/errors/browser-options.ts): the tunnel accepts only envelopes for it.
export const PLACEHOLDER_DSN = 'https://public@ezdraft.invalid/1';
export const TUNNEL_PATH = '/api/monitoring';

type Options = Parameters<typeof Sentry.init>[0] & {};

export function workerSentryOptions(
  origin: string,
  version: string,
  transport?: Options['transport'],
): Options {
  return {
    dsn: PLACEHOLDER_DSN,
    tunnel: `${origin}${TUNNEL_PATH}`,
    release: `ezdraft-worker@${version}`,
    beforeSend: scrubEvent,
    initialScope: { tags: { 'ezd.source': 'worker' } },
    defaultIntegrations: false,
    integrations: [
      Sentry.linkedErrorsIntegration(),
      Sentry.dedupeIntegration(),
      Sentry.onUncaughtExceptionIntegration(),
      Sentry.onUnhandledRejectionIntegration(),
    ],
    enableOpenTelemetrySetup: false,
    enableRuntimeChannelInjection: false,
    ...(transport ? { transport } : {}),
  };
}

export function initWorkerSentry(
  origin: string,
  version: string,
  transport?: Options['transport'],
): void {
  Sentry.init(workerSentryOptions(origin, version, transport));
}

export function reportWorkerError(error: unknown): void {
  Sentry.captureException(error);
}

export function flushWorkerSentry(ms = 2000): Promise<boolean> {
  return Sentry.flush(ms);
}
