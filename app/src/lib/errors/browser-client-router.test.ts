// EZD-2200 R1-R3 (AC-EZD-2200-1): the browser reporter does not send Next's redirect or not-found errors. The money
// pages sweep's report (CI run 50528589940, trace of W2) was React error #419 raised while /settings hydrated: the
// page's redirect to /settings/company happened after streaming began, so Next failed the boundary with the digest
// "NEXT_REDIRECT;replace;/settings/company;307;" and React reported #419 with that digest. Each error takes the path
// that one took: an uncaught error the window reports, kept by the watcher and handed to the SDK's window handler
// (startBrowserSentry). The transport is a stub.
import { getClient } from '@sentry/core';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startBrowserSentry } from './browser-client';
import type { KeptError } from './browser-start';
import { isRouterControlError } from './router-errors';

let n = 0;

// React's error as hydration makes it: the minified message, an empty stack and the server's digest. Each message is
// new, so the Dedupe integration never drops one as a repeat of the last.
function react419(digest: string): Error {
  n += 1;
  const e = new Error(`Minified React error #419; visit https://react.dev/errors/419 for the full message (${n})`);
  e.stack = '';
  (e as Error & { digest: string }).digest = digest;
  return e;
}

describe('EZD-2200 browser reporter and Next router errors', () => {
  let send: ReturnType<typeof vi.fn>;

  beforeAll(() => {
    startBrowserSentry();
    const transport = getClient()!.getTransport()!;
    send = vi.fn(async () => ({}));
    transport.send = send as unknown as typeof transport.send;
  });
  afterAll(async () => {
    await getClient()?.close(0);
  });

  async function sent(error: Error): Promise<number> {
    send.mockClear();
    const event = {
      message: error.message,
      filename: 'http://app/_next/static/chunks/a.js',
      lineno: 1,
      colno: 1,
      error,
    };
    startBrowserSentry([{ kind: 'error', event } as unknown as KeptError]);
    await getClient()!.flush(1000);
    return send.mock.calls.length;
  }

  it('EZD-2200 R1 the #419 of a redirect inside a streamed page is not sent', async () => {
    expect(await sent(react419('NEXT_REDIRECT;replace;/settings/company;307;'))).toBe(0);
    expect(await sent(react419('NEXT_REDIRECT;push;/onboarding;307;'))).toBe(0);
  });

  it('EZD-2200 R2 a not-found, forbidden or unauthorized page is not sent', async () => {
    for (const status of ['404', '403', '401']) {
      expect(await sent(react419(`NEXT_HTTP_ERROR_FALLBACK;${status}`)), status).toBe(0);
    }
  });

  it('EZD-2200 R3 every other error is still sent, a #419 with another digest or none too', async () => {
    expect(await sent(new Error('real failure'))).toBe(1);
    expect(await sent(react419('3141592653'))).toBe(1);
    expect(await sent(react419(''))).toBe(1);
    // A digest only names a router error at its start.
    expect(await sent(react419('x NEXT_REDIRECT;replace;/a;307;'))).toBe(1);
    expect(isRouterControlError({ digest: 7 })).toBe(false);
    expect(isRouterControlError(null)).toBe(false);
    expect(isRouterControlError('NEXT_REDIRECT;replace;/a;307;')).toBe(false);
  });
});
