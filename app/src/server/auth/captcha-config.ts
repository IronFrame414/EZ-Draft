// EZD-034 Step 1 (vault/plans/EZD-034.md section 3; Q-0175 (b); Q-0243 (c); R-013 (5), (6)): the sign-in
// security check (Cloudflare Turnstile through Supabase Auth's captcha). The site key is read per request and
// passed to the page as a prop; an empty or missing key means no widget. This is the only app file that names
// Cloudflare's host.

export const TURNSTILE_SCRIPT_URL =
  'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

// Cloudflare's published always-pass test site key, used only by the /dev/captcha test page.
export const TURNSTILE_TEST_SITE_KEY = '1x00000000000000000000AA';

// The same-origin stub script the /dev/captcha test page loads in place of Cloudflare's.
export const DEV_CAPTCHA_STUB_URL = '/dev/captcha/stub';

export type CaptchaConfig = { siteKey: string; scriptUrl: string };

// EZD-2107 (AC-EZD-2107-2; Q-0243): the request header a browser test sends (value '1') to turn the widget on at /sign-in
// and /sign-up with Cloudflare's test site key and the real script URL, which the test answers itself with a stub.
// Honoured only where the developer test pages are (never on a Vercel production or preview deployment,
// server/dev-gate.ts) and only when no site key is set.
export const DEV_CAPTCHA_HEADER = 'x-ezd-dev-captcha';

export function captchaConfig(
  env: Record<string, string | undefined>,
  devSwitch: string | null = null,
): CaptchaConfig | null {
  const siteKey = (env.TURNSTILE_SITE_KEY ?? '').trim();
  if (siteKey !== '') return { siteKey, scriptUrl: TURNSTILE_SCRIPT_URL };
  const deployed = env.VERCEL_ENV === 'production' || env.VERCEL_ENV === 'preview';
  if (devSwitch === '1' && !deployed)
    return { siteKey: TURNSTILE_TEST_SITE_KEY, scriptUrl: TURNSTILE_SCRIPT_URL };
  return null;
}

// EZD-2103 (audit 2026-12-11 X10; AC-EZD-2103-1): the sign-up form's security check is checked by this app's
// server (sign-up does not go through Supabase Auth, so Auth's captcha never sees it). Cloudflare's token check:
export const TURNSTILE_VERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';

// Whether sign-up checks the token. 'on' needs both keys: the site key shows the widget, the secret key checks
// its token. With neither key the check is off, but never in production (Q-0243: off locally and in tests).
// Anything else is 'closed': sign-up never opens with a check that cannot be shown or cannot be checked.
export type SignUpCaptcha = { mode: 'off' } | { mode: 'closed' } | { mode: 'on'; secret: string };

export function signUpCaptcha(env: Record<string, string | undefined>): SignUpCaptcha {
  const siteKey = (env.TURNSTILE_SITE_KEY ?? '').trim();
  const secret = (env.TURNSTILE_SECRET_KEY ?? '').trim();
  if (siteKey !== '' && secret !== '') return { mode: 'on', secret };
  if (siteKey === '' && secret === '' && env.VERCEL_ENV !== 'production') return { mode: 'off' };
  return { mode: 'closed' };
}
