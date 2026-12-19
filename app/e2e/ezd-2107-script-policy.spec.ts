// EZD-2107 (AC-EZD-2107-1, -2, -3; external security audit 2026-12-11 X6; Q-0243; Q-0814): at the real server, the
// client link page, /sign-in and the sign-up pages answer with a script policy that names a per-request nonce
// ('strict-dynamic', nothing unsafe), every script tag in their HTML carries that nonce, and the browser reports no
// policy violation while the pages work. With the security check turned on (the test switch header, Cloudflare's test
// site key) the Turnstile script tag carries the nonce; the Turnstile address is answered by this test with the
// stub script (page.route), so nothing reaches Cloudflare. Expected values: the acceptance criteria.
// Desktop project only (no device tag).
import type { APIRequestContext, Page } from '@playwright/test';
import { en } from '../src/server/messages/catalogs/en';
import {
  DEV_CAPTCHA_HEADER,
  TURNSTILE_SCRIPT_URL,
  TURNSTILE_TEST_SITE_KEY,
} from '../src/server/auth/captcha-config';
import { newClientToken } from '../src/server/sends/token';
import {
  cleanup,
  cleanupTestMembers,
  closeHarness,
  createPasswordMember,
  createProjects,
  createTenant,
  expect,
  harnessSql,
  test,
} from '../test-harness/e2e/test';

const T = en as Record<string, unknown>;
const NO_LINK = 'AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-abcde';
const BASE = "frame-ancestors 'self'; object-src 'none'; base-uri 'self'";
const POLICY =
  /^script-src 'nonce-([A-Za-z0-9+/]{22}==)' 'strict-dynamic'; frame-ancestors 'self'; object-src 'none'; base-uri 'self'$/;
const CLOUDFLARE = 'challenges.cloudflare.com';

/** The nonce of a policy header; fails when the header is not the script policy. */
function nonceOf(policy: string | undefined, where: string): string {
  expect(policy ?? '', where).toMatch(POLICY);
  expect(policy, where).not.toContain('unsafe-inline');
  expect(policy, where).not.toContain('unsafe-eval');
  return POLICY.exec(policy!)![1]!;
}

/** GETs a page and checks its policy and that every script tag in the HTML carries the nonce; answers the nonce. */
async function nonceOfPage(request: APIRequestContext, path: string): Promise<string> {
  const r = await request.get(path, { maxRedirects: 0 });
  expect(r.status(), path).toBe(200);
  const nonce = nonceOf(r.headers()['content-security-policy'], path);
  const tags = (await r.text()).match(/<script\b[^>]*>/g) ?? [];
  // Next writes its own script tags on every page (so an empty answer never reads as a pass).
  expect(tags.length, path).toBeGreaterThan(1);
  for (const tag of tags) expect(tag, path).toContain(`nonce="${nonce}"`);
  return nonce;
}

/** Records every policy violation the browser reports on the page: the DOM event and the console line. */
async function watchViolations(page: Page): Promise<string[]> {
  const found: string[] = [];
  await page.exposeFunction('__ezdCspViolation', (line: string) => {
    found.push(line);
  });
  await page.addInitScript(() => {
    document.addEventListener('securitypolicyviolation', (e) => {
      void (
        window as unknown as { __ezdCspViolation(line: string): Promise<void> }
      ).__ezdCspViolation(`${e.violatedDirective} ${e.blockedURI}`);
    });
  });
  page.on('console', (msg) => {
    if (/content security policy/i.test(msg.text())) found.push(msg.text());
  });
  return found;
}

/** Answers the Turnstile address with the stub script of /dev/captcha, so nothing reaches Cloudflare. */
async function stubTurnstile(page: Page): Promise<{ served: () => number }> {
  const stub = await page.request.get('/dev/captcha/stub');
  expect(stub.status()).toBe(200);
  const body = await stub.text();
  let served = 0;
  await page.route(`https://${CLOUDFLARE}/**`, async (route) => {
    expect(route.request().url()).toBe(TURNSTILE_SCRIPT_URL);
    served += 1;
    await route.fulfill({ status: 200, contentType: 'text/javascript; charset=utf-8', body });
  });
  return { served: () => served };
}

type Stub = { renders: { sitekey: string; language: string }[]; issue(): string };
const renders = (page: Page) =>
  page.evaluate(() => (window as unknown as { __captchaStub: Stub }).__captchaStub.renders);
const issue = (page: Page) =>
  page.evaluate(() => (window as unknown as { __captchaStub: Stub }).__captchaStub.issue());

/** The nonce the Turnstile script tag carries (a nonce is hidden from the attribute, so the property is read). */
const turnstileTagNonce = (page: Page) =>
  page.evaluate((host) => {
    const tag = [...document.scripts].find((s) => s.src.includes(host));
    return tag === undefined ? null : tag.nonce;
  }, CLOUDFLARE);

async function clientLink(): Promise<string> {
  const tenant = await createTenant();
  const [project] = await createProjects(tenant, 1);
  const sql = harnessSql();
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
    values (${project}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, 3, now()) returning id`;
  const { token, hash } = newClientToken();
  await sql`
    insert into public.sent_package
      (tenant_id, project_id, model_version_id, kind, recipients, token_hash, created_at, expires_at)
    values (${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'client', '["client@example.test"]'::jsonb, ${hash},
      now(), now() + interval '30 days')`;
  return token;
}

const SIGN_UP_PREFIX = 'script-policy-e2e-';
async function removeSignUps(): Promise<void> {
  const s = harnessSql();
  await s`delete from public.company_signup where email like ${`${SIGN_UP_PREFIX}%`}`;
  // The lane database is kept between runs: the site-wide daily count starts from nothing for this spec.
  await s`delete from public.signup_email_day where tenant_id is null`;
}

test.describe('EZD-2107 script policy with a per-request nonce', () => {
  test.beforeAll(removeSignUps);

  test.afterAll(async () => {
    try {
      await removeSignUps();
      await cleanupTestMembers();
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2107-1 each page answers with the policy, every script tag carries the nonce, and two requests differ', async ({
    request,
  }) => {
    for (const path of [
      '/sign-in',
      '/sign-up',
      `/sign-up/${NO_LINK}`,
      `/c/${NO_LINK}`,
      `/c/${await clientLink()}`,
    ]) {
      const first = await nonceOfPage(request, path);
      const second = await nonceOfPage(request, path);
      expect(second, path).not.toBe(first);
    }
  });

  test('AC-EZD-2107-1 every answer for those paths carries the policy; AC-EZD-2107-2 other paths keep the older parts', async ({
    request,
  }) => {
    // A bare /c (no page) and percent-escaped spellings (the router reads /%63/x as /c/x; an escaped sign-in is not
    // on the gate's public list, so signed out it is sent to sign-in).
    for (const path of ['/c', `/%63/${NO_LINK}`, '/%73ign-in']) {
      const r = await request.get(path, { maxRedirects: 0 });
      nonceOf(r.headers()['content-security-policy'], path);
    }
    // The older policy parts stay on every page: here an /api answer and a gate redirect (EZD-2166: /terms now has
    // the script policy, ezd-2166-gate-and-policy.spec.ts).
    for (const path of ['/api/health', '/projects', '/dev/captcha']) {
      const r = await request.get(path, { maxRedirects: 0 });
      expect(r.headers()['content-security-policy'], path).toBe(BASE);
    }
    // The client link headers stay next to the policy (EZD-1202).
    const client = await request.get(`/c/${NO_LINK}`);
    expect(client.headers()['referrer-policy']).toBe('no-referrer');
    expect(client.headers()['x-robots-tag']).toBe('noindex');
    expect(client.headers()['cache-control']).toBe('no-store');
  });

  test('AC-EZD-2107-3 the client page opens and works with no policy violation', async ({
    page,
    context,
  }) => {
    const violations = await watchViolations(page);
    const res = await page.goto(`/c/${await clientLink()}`);
    nonceOf(res?.headers()['content-security-policy'], 'client page');
    await expect(page.locator('[data-client-state="active"]')).toBeVisible();
    await expect(page.getByTestId('client-version')).toContainText('Version 3');
    // The policy does not stop the app's own service worker (a worker is checked against script-src).
    expect(
      await page.evaluate(() => navigator.serviceWorker.ready.then((r) => r.active !== null)),
    ).toBe(true);
    // The page's scripts ran: it notices the connection going away (S18 States).
    await context.setOffline(true);
    await expect(page.getByText('Connect to approve')).toBeVisible();
    await context.setOffline(false);
    // A link that matches nothing is the same page.
    await page.goto(`/c/${NO_LINK}`);
    await expect(page.getByTestId('disclaimer')).toBeVisible();
    expect(violations).toEqual([]);
  });

  test('AC-EZD-2107-3 sign-in and sign-up open and work with no policy violation', async ({
    page,
  }) => {
    const violations = await watchViolations(page);
    const res = await page.goto('/sign-in');
    nonceOf(res?.headers()['content-security-policy'], 'sign-in');
    // The page's scripts ran: Continue opens the emailed-link view (EZD-1961).
    await page.getByTestId('sign-in-email').fill('nobody@example.test');
    await page.getByTestId('sign-in-submit').click();
    await expect(page.getByTestId('sign-in-link-send')).toBeVisible();

    const up = await page.goto('/sign-up');
    nonceOf(up?.headers()['content-security-policy'], 'sign-up');
    await expect(page.getByTestId('sign-up-form')).toBeVisible();
    // The page's scripts ran: a bad email is answered in the form.
    await page.getByTestId('sign-up-company').fill('Policy Co');
    await page.getByTestId('sign-up-name').fill('Pat Policy');
    await page.getByTestId('sign-up-email').fill('not-an-email');
    await page.getByTestId('sign-up-terms').check();
    await page.getByTestId('sign-up-submit').click();
    await expect(page.getByTestId('sign-up-field-error')).toHaveText(
      T['office.signup.email_invalid'] as string,
    );

    const finish = await page.goto(`/sign-up/${NO_LINK}`);
    nonceOf(finish?.headers()['content-security-policy'], 'sign-up link');
    await expect(page.getByTestId('sign-up-expired')).toBeVisible();
    expect(violations).toEqual([]);
  });

  test('AC-EZD-2107-2 sign-in with the security check on: the Turnstile tag carries the nonce and sign-in works', async ({
    page,
  }) => {
    const m = await createPasswordMember({ tenantId: await createTenant() });
    const turnstile = await stubTurnstile(page);
    const violations = await watchViolations(page);
    await page.setExtraHTTPHeaders({ [DEV_CAPTCHA_HEADER]: '1' });

    const res = await page.goto('/sign-in');
    const nonce = nonceOf(res?.headers()['content-security-policy'], 'sign-in');
    await expect(page.locator('[data-testid=captcha-stub-widget]')).toBeVisible();
    expect(turnstile.served()).toBe(1);
    expect(await turnstileTagNonce(page)).toBe(nonce);
    expect((await renders(page))[0]).toEqual({ sitekey: TURNSTILE_TEST_SITE_KEY, language: 'en' });

    await expect(page.getByTestId('sign-in-password-submit')).toBeDisabled();
    await page.getByTestId('sign-in-email').fill(m.email);
    await page.getByTestId('sign-in-password').fill(m.password);
    expect(await issue(page)).toBe('stub-token-1');
    await page.getByTestId('sign-in-password-submit').click();
    await page.waitForURL((u) => u.pathname === '/');
    expect(violations).toEqual([]);
  });

  test('AC-EZD-2107-2 sign-up with the security check on: the Turnstile tag carries the nonce and the form sends', async ({
    page,
  }) => {
    const turnstile = await stubTurnstile(page);
    const violations = await watchViolations(page);
    await page.setExtraHTTPHeaders({ [DEV_CAPTCHA_HEADER]: '1' });

    const res = await page.goto('/sign-up');
    const nonce = nonceOf(res?.headers()['content-security-policy'], 'sign-up');
    await expect(page.locator('[data-testid=captcha-stub-widget]')).toBeVisible();
    expect(turnstile.served()).toBe(1);
    expect(await turnstileTagNonce(page)).toBe(nonce);
    expect((await renders(page))[0]).toEqual({ sitekey: TURNSTILE_TEST_SITE_KEY, language: 'en' });

    const submit = page.getByTestId('sign-up-submit');
    await expect(submit).toBeDisabled();
    await page.getByTestId('sign-up-company').fill('Policy Co');
    await page.getByTestId('sign-up-name').fill('Pat Policy');
    await page
      .getByTestId('sign-up-email')
      .fill(`${SIGN_UP_PREFIX}${Math.random().toString(16).slice(2, 12)}@example.test`);
    await page.getByTestId('sign-up-terms').check();
    expect(await issue(page)).toBe('stub-token-1');
    await submit.click();
    await expect(page.getByTestId('sign-up-sent')).toHaveText(T['office.signup.sent'] as string);
    expect(violations).toEqual([]);
  });

  test('a script without the nonce does not run on a covered page (the policy is enforced)', async ({
    page,
  }) => {
    const violations = await watchViolations(page);
    await page.goto('/sign-in');
    await expect(page.getByTestId('sign-in-email')).toBeVisible();
    // What injected markup would bring: an inline handler, which has no nonce.
    await page.evaluate(() => {
      const img = document.createElement('img');
      img.setAttribute('onerror', 'window.__ezdInjected = 1');
      img.src = 'data:image/png;base64,AA';
      document.body.appendChild(img);
    });
    await expect.poll(() => violations.length).toBeGreaterThan(0);
    expect(violations.join('\n')).toContain('script-src');
    expect(
      await page.evaluate(() => (window as unknown as { __ezdInjected?: number }).__ezdInjected),
    ).toBeUndefined();
  });
});
