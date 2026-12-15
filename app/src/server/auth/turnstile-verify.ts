// EZD-2103 (audit 2026-12-11 X10; AC-EZD-2103-1; Q-0241): checks one Turnstile token with Cloudflare, on the
// server, for the sign-up form. The secret key and the token go only to Cloudflare's check address
// (captcha-config.ts names the host) and are never logged or returned. 'failed': Cloudflare refused the token
// (or there was none). 'unavailable': the check could not be made, so the caller never treats it as a pass.
import 'server-only';
import { TURNSTILE_VERIFY_URL } from './captcha-config';

export type TurnstileResult = 'ok' | 'failed' | 'unavailable';

// Cloudflare's own limit on a token's length.
export const TURNSTILE_TOKEN_MAX = 2048;
export const TURNSTILE_VERIFY_TIMEOUT_MS = 5000;

export async function verifyTurnstile(input: {
  secret: string;
  token: string | null;
  ip: string | null;
  fetchImpl?: typeof fetch;
}): Promise<TurnstileResult> {
  const { secret, token, ip } = input;
  if (token === null || token === '' || token.length > TURNSTILE_TOKEN_MAX) return 'failed';
  const body = new URLSearchParams({ secret, response: token });
  if (ip !== null) body.set('remoteip', ip);
  try {
    const response = await (input.fetchImpl ?? fetch)(TURNSTILE_VERIFY_URL, {
      method: 'POST',
      body,
      signal: AbortSignal.timeout(TURNSTILE_VERIFY_TIMEOUT_MS),
      cache: 'no-store',
    });
    if (!response.ok) return 'unavailable';
    const answer: unknown = await response.json();
    if (typeof answer !== 'object' || answer === null) return 'unavailable';
    const success = (answer as { success?: unknown }).success;
    if (success === true) return 'ok';
    return success === false ? 'failed' : 'unavailable';
  } catch {
    return 'unavailable';
  }
}
