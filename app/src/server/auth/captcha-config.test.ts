// EZD-034 T1, T9 (vault/plans/EZD-034.md Tests; Steps 1 and 2; section 6 wording; R-013 (5), (6); Q-0030 (a)):
// captchaConfig reads the site key per call; the two captcha messages exist in en and es.
import { describe, expect, it } from 'vitest';
import { en } from '../messages/catalogs/en';
import { es } from '../messages/catalogs/es';
import {
  DEV_CAPTCHA_HEADER,
  TURNSTILE_SCRIPT_URL,
  TURNSTILE_TEST_SITE_KEY,
  TURNSTILE_VERIFY_URL,
  captchaConfig,
  signUpCaptcha,
} from './captcha-config';

describe('EZD-034 captcha config', () => {
  it('EZD-034 T1 an empty or missing site key is null; a key is trimmed', () => {
    expect(TURNSTILE_SCRIPT_URL).toBe(
      'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit',
    );
    expect(TURNSTILE_TEST_SITE_KEY).toBe('1x00000000000000000000AA');
    expect(captchaConfig({})).toBeNull();
    expect(captchaConfig({ TURNSTILE_SITE_KEY: '' })).toBeNull();
    expect(captchaConfig({ TURNSTILE_SITE_KEY: '  ' })).toBeNull();
    expect(captchaConfig({ TURNSTILE_SITE_KEY: ' 0xAB ' })).toEqual({
      siteKey: '0xAB',
      scriptUrl: TURNSTILE_SCRIPT_URL,
    });
  });

  it('EZD-034 T9 the captcha messages exist in en (section 6 text) and es', () => {
    const e = en as Record<string, unknown>;
    const s = es as Record<string, unknown>;
    expect(e['error.captcha_failed']).toBe("The security check didn't go through. Try again.");
    expect(e['error.captcha_unavailable']).toBe(
      "The security check didn't load. Check your connection and reload the page.",
    );
    for (const key of ['error.captcha_failed', 'error.captcha_unavailable']) {
      expect(typeof s[key]).toBe('string');
      expect((s[key] as string).length).toBeGreaterThan(0);
      expect(s[key]).not.toBe(e[key]);
    }
  });
});

// EZD-2103 (AC-EZD-2103-1; Q-0243): the sign-up form's server-side check. Cloudflare's documented check address.
describe('EZD-2103 sign-up security check config', () => {
  it('checks tokens at Cloudflare\'s siteverify address', () => {
    expect(TURNSTILE_VERIFY_URL).toBe('https://challenges.cloudflare.com/turnstile/v0/siteverify');
  });

  it('is on only with both keys (trimmed)', () => {
    expect(signUpCaptcha({ TURNSTILE_SITE_KEY: ' 0xSITE ', TURNSTILE_SECRET_KEY: ' 0xSECRET ' })).toEqual({
      mode: 'on',
      secret: '0xSECRET',
    });
    expect(
      signUpCaptcha({ TURNSTILE_SITE_KEY: '0xSITE', TURNSTILE_SECRET_KEY: '0xSECRET', VERCEL_ENV: 'production' }),
    ).toEqual({ mode: 'on', secret: '0xSECRET' });
  });

  it('is off with no key outside production (local and tests), and closed in production', () => {
    expect(signUpCaptcha({})).toEqual({ mode: 'off' });
    expect(signUpCaptcha({ TURNSTILE_SITE_KEY: ' ', TURNSTILE_SECRET_KEY: '' })).toEqual({ mode: 'off' });
    expect(signUpCaptcha({ VERCEL_ENV: 'preview' })).toEqual({ mode: 'off' });
    expect(signUpCaptcha({ VERCEL_ENV: 'production' })).toEqual({ mode: 'closed' });
  });

  it('is closed with only one key anywhere: a check that cannot be shown or cannot be checked', () => {
    for (const VERCEL_ENV of [undefined, 'preview', 'production']) {
      expect(signUpCaptcha({ VERCEL_ENV, TURNSTILE_SITE_KEY: '0xSITE' })).toEqual({ mode: 'closed' });
      expect(signUpCaptcha({ VERCEL_ENV, TURNSTILE_SECRET_KEY: '0xSECRET' })).toEqual({ mode: 'closed' });
    }
  });
});

// EZD-2107 (AC-EZD-2107-2; Q-0243): the browser test's switch that turns the widget on at /sign-in and /sign-up.
describe('EZD-2107 the test switch for the security check', () => {
  const TEST = { siteKey: '1x00000000000000000000AA', scriptUrl: TURNSTILE_SCRIPT_URL };

  it("the header value '1' turns the widget on with Cloudflare's test key, locally only", () => {
    expect(DEV_CAPTCHA_HEADER).toBe('x-ezd-dev-captcha');
    expect(captchaConfig({}, '1')).toEqual(TEST);
    expect(captchaConfig({ TURNSTILE_SITE_KEY: ' ' }, '1')).toEqual(TEST);
    expect(captchaConfig({ VERCEL_ENV: 'development' }, '1')).toEqual(TEST);
    expect(captchaConfig({ VERCEL_ENV: 'production' }, '1')).toBeNull();
    expect(captchaConfig({ VERCEL_ENV: 'preview' }, '1')).toBeNull();
  });

  it('any other value, or none, changes nothing; a set site key always wins', () => {
    for (const v of [null, '', '0', 'true', '11']) expect(captchaConfig({}, v)).toBeNull();
    expect(captchaConfig({ TURNSTILE_SITE_KEY: '0xAB' }, '1')).toEqual({
      siteKey: '0xAB',
      scriptUrl: TURNSTILE_SCRIPT_URL,
    });
  });
});
