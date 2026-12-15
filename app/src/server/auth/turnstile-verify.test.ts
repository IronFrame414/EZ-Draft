// EZD-2103 (AC-EZD-2103-1; Q-0241; Q-0243; CLAUDE.md rule 5): the server-side Turnstile check. Cloudflare is a
// stub fetch here: no test contacts Cloudflare. Expected values: Cloudflare's siteverify contract (a form POST of
// `secret`, `response` and optional `remoteip`; the answer's `success` is true or false; a token is at most 2048
// characters).
import { describe, expect, it, vi } from 'vitest';

vi.mock('server-only', () => ({}));

import { TURNSTILE_TOKEN_MAX, verifyTurnstile } from './turnstile-verify';

const answer = (body: unknown, status = 200): typeof fetch =>
  vi.fn(async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

describe('EZD-2103 verifyTurnstile', () => {
  it('posts the secret, the token and the address to the check address, and passes on success', async () => {
    const fetchImpl = answer({ success: true });
    expect(await verifyTurnstile({ secret: '0xSECRET', token: 'tok', ip: '203.0.113.7', fetchImpl })).toBe('ok');
    const calls = vi.mocked(fetchImpl).mock.calls;
    expect(calls).toHaveLength(1);
    const [url, init] = calls[0];
    expect(url).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
    expect(init?.method).toBe('POST');
    expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual({
      secret: '0xSECRET',
      response: 'tok',
      remoteip: '203.0.113.7',
    });
  });

  it('leaves the address out when there is none', async () => {
    const fetchImpl = answer({ success: true });
    await verifyTurnstile({ secret: 's', token: 'tok', ip: null, fetchImpl });
    const body = vi.mocked(fetchImpl).mock.calls[0][1]?.body as URLSearchParams;
    expect(body.has('remoteip')).toBe(false);
  });

  it('a token Cloudflare refuses is failed', async () => {
    const fetchImpl = answer({ success: false, 'error-codes': ['invalid-input-response'] });
    expect(await verifyTurnstile({ secret: 's', token: 'bad', ip: null, fetchImpl })).toBe('failed');
  });

  it('no token, an empty one or one over 2048 characters is failed without asking Cloudflare', async () => {
    expect(TURNSTILE_TOKEN_MAX).toBe(2048);
    const fetchImpl = answer({ success: true });
    for (const token of [null, '', 'x'.repeat(2049)]) {
      expect(await verifyTurnstile({ secret: 's', token, ip: null, fetchImpl })).toBe('failed');
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('an error status, an answer that is not the contract or a failed call is unavailable, never a pass', async () => {
    const input = { secret: 's', token: 'tok', ip: null };
    expect(await verifyTurnstile({ ...input, fetchImpl: answer({ success: true }, 500) })).toBe('unavailable');
    expect(await verifyTurnstile({ ...input, fetchImpl: answer({}) })).toBe('unavailable');
    expect(await verifyTurnstile({ ...input, fetchImpl: answer({ success: 'true' }) })).toBe('unavailable');
    expect(await verifyTurnstile({ ...input, fetchImpl: answer(null) })).toBe('unavailable');
    const down = vi.fn(async () => {
      throw new Error('network');
    }) as unknown as typeof fetch;
    expect(await verifyTurnstile({ ...input, fetchImpl: down })).toBe('unavailable');
  });
});
