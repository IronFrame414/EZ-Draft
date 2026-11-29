// EZD-2007 (audit 2026-11-27 S2):
// AC-EZD-2007-1, AC-EZD-2007-2, AC-EZD-2007-3. At the real server, a signed-out visitor who opens a client
// link (/c/<token>) is answered by the client page itself, never 307 to /sign-in?next=/c/<token>, and the answer
// carries Referrer-Policy: no-referrer so the token in the path is never sent on. A link that matches nothing is
// enough here: the gate decides before the page looks the token up. Desktop project only (no device tag).
import { expect, test } from '../test-harness/e2e/test';

const TOKEN = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde';

test.describe('EZD-2007 client link is public', () => {
  test('AC-EZD-2007-1 a signed-out visitor gets the client page, not sign-in', async ({ request }) => {
    const r = await request.get(`/c/${TOKEN}`, { maxRedirects: 0 });
    expect(r.status()).toBeLessThan(300);
    expect(r.headers()['location']).toBeUndefined();
    expect(r.url()).not.toContain('/sign-in');
  });

  test('AC-EZD-2007-2 the answer carries Referrer-Policy: no-referrer', async ({ request }) => {
    const r = await request.get(`/c/${TOKEN}`, { maxRedirects: 0 });
    expect(r.headers()['referrer-policy']).toBe('no-referrer');
  });

  test('AC-EZD-2007-2 a signed-out visit never copies the token into a sign-in next', async ({ page }) => {
    await page.context().clearCookies();
    await page.goto(`/c/${TOKEN}`);
    const url = new URL(page.url());
    expect(url.pathname).toBe(`/c/${TOKEN}`);
    expect(url.search).toBe('');
    const cookies = await page.context().cookies();
    for (const c of cookies) expect(c.value, c.name).not.toContain(TOKEN);
  });
});
