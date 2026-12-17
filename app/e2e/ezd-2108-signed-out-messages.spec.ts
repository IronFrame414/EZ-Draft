// EZD-2108 (AC-EZD-2108-2; external security audit 2026-12-11 X15; Q-0814; CLAUDE.md rule 11 "a page sends only its
// own messages"): at the real server, the HTML of the signed-out pages /sign-in, /sign-up and /c/<token> holds no
// error.* message key other than the ones the page itself and the not-found fallback show. Before, each held the
// whole error.* list (a map of what the product does). The expected keys are written out here: the fallback's
// error.page_not_found (Q-0273 (b)); the sign-in forms' answers (SignInError, InviteCodeError, the security check);
// the client page's five refusals (S18). A link that matches nothing is enough for /c/<token>: the page sends the
// same messages for every state. Desktop project only (no device tag).
// AC-EZD-2108-3: the not-found page shows the same text signed out and signed in: "Page not found." (Q-0273 (b)),
// the disclaimer line (Q-0208) and, signed in, "Back to Projects" (Q-0808).
import type { APIRequestContext } from '@playwright/test';
import { en } from '../src/server/messages/catalogs/en';
import { closeHarness, expect, signInAsOwner, test } from '../test-harness/e2e/test';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde';

const FALLBACK = ['error.page_not_found'];
const SIGN_IN = [
  'error.captcha_failed',
  'error.captcha_unavailable',
  'error.code_invalid',
  'error.code_throttled',
  'error.db_unavailable',
  'error.email_throttled',
  'error.invalid_email',
  'error.invite_code_invalid',
  'error.ip_throttled',
  'error.no_access',
  'error.password_throttled',
  'error.password_wrong',
  'error.sign_in_failed',
  'error.too_many_requests',
];
const CLIENT = [
  'error.client_email_mismatch',
  'error.client_verify_throttled',
  'error.selection_locked',
  'error.share_link_expired',
  'error.share_link_unavailable',
];

const D_EN =
  "For design and planning only. All calculations and codes must be verified by the user and a licensed professional in the project's jurisdiction.";

const ALL_ERROR_KEYS = Object.keys(en).filter((k) => k.startsWith('error.'));

/** The error.* message keys of the catalog that the HTML holds (a key is never matched inside a longer one). */
function errorKeysIn(html: string): string[] {
  return ALL_ERROR_KEYS.filter((key) =>
    new RegExp(`(?<![a-z0-9_.])${key.replace(/\./g, '\\.')}(?![a-z0-9_.])`).test(html),
  ).sort();
}

async function htmlOf(request: APIRequestContext, path: string, headers?: Record<string, string>): Promise<string> {
  const r = await request.get(path, { maxRedirects: 0, headers });
  expect(r.status(), path).toBe(200);
  const html = await r.text();
  // The page's messages are in the HTML at all (so an empty answer never reads as a pass).
  expect(html, path).toContain('error.page_not_found');
  expect(html, path).toContain('common.disclaimer');
  return html;
}

test.describe('EZD-2108 signed-out pages send only their own error messages', () => {
  test('the catalog has the whole list this test looks for', () => {
    // Audit X15: "well over a hundred lines".
    expect(ALL_ERROR_KEYS.length).toBeGreaterThan(100);
    for (const key of [...FALLBACK, ...SIGN_IN, ...CLIENT]) expect(ALL_ERROR_KEYS, key).toContain(key);
  });

  test('AC-EZD-2108-2 /sign-in holds the sign-in answers and the fallback line only', async ({ request }) => {
    const html = await htmlOf(request, '/sign-in');
    expect(errorKeysIn(html)).toEqual([...SIGN_IN, ...FALLBACK].sort());
  });

  test('AC-EZD-2108-2 /sign-in in Spanish holds the same keys', async ({ request }) => {
    const html = await htmlOf(request, '/sign-in', { cookie: 'ezd_sign_in_lang=es' });
    expect(html).toContain('Página no encontrada.');
    expect(errorKeysIn(html)).toEqual([...SIGN_IN, ...FALLBACK].sort());
  });

  // EZD-2103 (AC-EZD-2103-1): the sign-up form now has the sign-in page's security check, so /sign-up also holds
  // that check's two answers, and nothing else. The emailed link's page has no check and holds the fallback only.
  // EZD-2165 (AC-EZD-2165-1, -3): and the form's own line for the sign-up email limits.
  test('AC-EZD-2108-2 /sign-up holds the security check answers and the fallback line only', async ({ request }) => {
    const html = await htmlOf(request, '/sign-up');
    expect(errorKeysIn(html)).toEqual(
      ['error.captcha_failed', 'error.captcha_unavailable', 'error.signup_email_limit', ...FALLBACK].sort(),
    );
  });

  test('AC-EZD-2108-2 /sign-up/<token> holds the fallback line only', async ({ request }) => {
    const html = await htmlOf(request, `/sign-up/${TOKEN}`);
    expect(errorKeysIn(html)).toEqual(FALLBACK);
  });

  test('AC-EZD-2108-2 /c/<token> holds the client refusals and the fallback line only', async ({ request }) => {
    const html = await htmlOf(request, `/c/${TOKEN}`);
    expect(errorKeysIn(html)).toEqual([...CLIENT, ...FALLBACK].sort());
  });

  test('AC-EZD-2108-2 none of the pages names what the audit found in the page source', async ({ request }) => {
    for (const path of ['/sign-in', '/sign-up', `/c/${TOKEN}`]) {
      const html = await htmlOf(request, path);
      // Audit X15: AI keys "start with sk-ant-".
      expect(html, path).not.toContain('sk-ant-');
    }
  });

  test('AC-EZD-2108-3 the not-found page shows the same text signed out and signed in', async ({ page }) => {
    const out = await page.goto('/dev/no-such-page');
    expect(out?.status()).toBe(404);
    await expect(page.getByTestId('not-found')).toHaveText('Page not found.');
    await expect(page.getByTestId('disclaimer')).toHaveText(D_EN);

    await signInAsOwner(page);
    const signedIn = await page.goto('/no-such-page');
    expect(signedIn?.status()).toBe(404);
    await expect(page.getByTestId('not-found')).toHaveText('Page not found.');
    await expect(page.getByTestId('disclaimer')).toHaveText(D_EN);
    await expect(page.getByRole('link', { name: 'Back to Projects' })).toBeVisible();
  });

  test.afterAll(async () => {
    await closeHarness();
  });
});
