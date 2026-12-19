// EZD-341 (vault/plans/EZD-341.md): starts the browser Sentry client as Sentry.init does (sdk.js, 11.8.0), but
// through initAndBind, so getDefaultIntegrations and its nine integrations are not bundled. The options are
// EZD-024's browserSentryOptions() plus the stack parser, the integration list and the fetch transport.
// EZD-2200: the client also drops Next's redirect and not-found errors (lib/errors/router-errors.ts says why), as an
// event processor, so the EZD-024 options and the three integrations stay as they are.
import { BrowserClient, defaultStackParser, makeFetchTransport, normalizeStringifyValue } from '@sentry/browser';
import {
  getIntegrationsToSetup,
  initAndBind,
  setNormalizeStringifier,
  stackParserFromStackParserOptions,
} from '@sentry/core';
import { browserSentryOptions } from './browser-options';
import { dropRouterControlErrors } from './router-errors';
import type { KeptError } from './browser-start';

export function browserClientOptions(): ConstructorParameters<typeof BrowserClient>[0] {
  const options = browserSentryOptions();
  return {
    ...options,
    stackParser: stackParserFromStackParserOptions(defaultStackParser),
    integrations: getIntegrationsToSetup({
      integrations: options.integrations,
      defaultIntegrations: options.defaultIntegrations,
    }),
    transport: makeFetchTransport,
  };
}

let started = false;

type InstrumentedWindow = {
  onerror?: ((msg: unknown, url?: string, line?: number, column?: number, error?: unknown) => unknown) | null;
  onunhandledrejection?: ((event: PromiseRejectionEvent) => unknown) | null;
};

// EZD-2080: starts the client once, however many callers ask (the page's watcher in lib/errors/browser-start.ts, and
// captureBrowserError when a handled error comes first). `kept` are the uncaught errors and unhandled rejections the
// watcher held while this module was not downloaded: each goes through the window handler the SDK's global handlers
// have just installed, with the values the browser gave window.onerror, so it is reported as it would have been.
export function startBrowserSentry(kept: readonly KeptError[] = [], win?: InstrumentedWindow): void {
  if (!started) {
    started = true;
    setNormalizeStringifier(normalizeStringifyValue);
    initAndBind(BrowserClient, browserClientOptions()).addEventProcessor(dropRouterControlErrors);
  }
  if (kept.length === 0) return;
  const w = win ?? (globalThis as InstrumentedWindow);
  for (const item of kept) {
    if (item.kind === 'error') {
      const e = item.event;
      w.onerror?.(e.message, e.filename, e.lineno, e.colno, e.error);
    } else {
      w.onunhandledrejection?.(item.event);
    }
  }
}
