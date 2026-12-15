// EZD-2107 (AC-EZD-2107-1, -2; external security audit 2026-12-11 X6): the script policy of the client link page,
// /sign-in and the sign-up pages. Expected values: the acceptance criteria (script-src with the request's nonce,
// 'strict-dynamic' allowed, no 'unsafe-inline' or 'unsafe-eval', the three older parts kept).
// AC-EZD-2107-4 ("The gate passes.") is the gate itself, `node scripts/check.mjs`: its test step runs this file and
// the EZD-2107 cases of proxy.test.ts and captcha-config.test.ts, and its e2e step runs
// e2e/ezd-2107-script-policy.spec.ts; nothing here calls a live service.
import { describe, expect, it } from 'vitest';
import { BASE_POLICY, hasScriptPolicy, newNonce, scriptPolicy } from './script-policy';

describe('EZD-2107 script policy', () => {
  it('names the nonce, strict-dynamic and the three older parts, and nothing unsafe', () => {
    expect(BASE_POLICY).toBe("frame-ancestors 'self'; object-src 'none'; base-uri 'self'");
    const parts = scriptPolicy('abc123==')
      .split(';')
      .map((d) => d.trim());
    expect(parts).toEqual([
      "script-src 'nonce-abc123==' 'strict-dynamic'",
      "frame-ancestors 'self'",
      "object-src 'none'",
      "base-uri 'self'",
    ]);
    expect(scriptPolicy('abc123==')).not.toContain('unsafe-inline');
    expect(scriptPolicy('abc123==')).not.toContain('unsafe-eval');
    // No default-src or frame-src: the security check's challenge frame needs no allowance (AC-EZD-2107-2).
    expect(parts.some((d) => d.startsWith('default-src') || d.startsWith('frame-src'))).toBe(false);
  });

  it('a nonce is 16 random bytes in base64 and differs each time', () => {
    const seen = new Set<string>();
    for (let i = 0; i < 50; i += 1) {
      const nonce = newNonce();
      expect(nonce).toMatch(/^[A-Za-z0-9+/]{22}==$/);
      seen.add(nonce);
    }
    expect(seen.size).toBe(50);
  });

  it('covers the client link page, sign-in and the sign-up pages, in any spelling the router accepts', () => {
    for (const p of [
      '/c',
      '/c/',
      '/c/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde',
      '/c/tok/sheet',
      '/sign-in',
      '/sign-in/',
      '/sign-up',
      '/sign-up/',
      '/sign-up/tok',
      '/%73ign-in',
      '/sign%2Din',
      '/%63/tok',
      '/sign-%75p/tok',
    ]) {
      expect(hasScriptPolicy(p), p).toBe(true);
    }
  });

  it('covers no other path', () => {
    for (const p of [
      '/',
      '/projects',
      '/clients',
      '/c-other',
      '/sign-in-help',
      '/sign-in/more',
      '/sign-upgrade',
      '/api/c/tok',
      '/api/profile',
      '/dev/captcha',
      '/invite/tok',
      '/%zz',
    ]) {
      expect(hasScriptPolicy(p), p).toBe(false);
    }
  });
});
