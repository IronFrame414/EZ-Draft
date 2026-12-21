// EZD-1713 browser test (AC-EZD-1713-1: "A new company completes onboarding and its owner lands on Projects with
// an empty list"), desktop 1600 x 1000, with the email stub and the Stripe stub (playwright.config.ts). Expected
// values: vault/build/assumptions/EZD-1713.md Settled rows (the sign-up form and its wording; the email subject is
// EZD-2103's fixed "Finish signing up for EZ Draft", with no company name), the steps "Your company" then "Invite your team" with "Skip for
// now", the company name prefilled, resume at the first unfinished step, the 14-day trial), Q-0214 (the empty
// Projects list says "No projects yet"), Q-0237 (trial with no card).
import type { Page } from '@playwright/test';
import { closeHarness, expect, harnessSql, linksIn, readStubOutboxDir, test } from '../test-harness/e2e/test';
import { cleanupCreated } from '../test-harness/rls/fixtures';
import { hex8 } from '../test-harness/users/fixtures';

const tid = (page: Page, id: string) => page.getByTestId(id);
const EMAIL_PREFIX = 'onb-e2e-';
const stubMail = (email: string) =>
  readStubOutboxDir(process.env.EMAIL_STUB_DIR as string).filter((m) => m.to.toLowerCase() === email);

// Sign-up rows of this spec, and the companies and people made from them (also what an earlier run left behind,
// so the 3-an-hour limit per address never counts an old run).
async function removeSignUps(): Promise<void> {
  const s = harnessSql();
  const like = `${EMAIL_PREFIX}%`;
  const signups = await s<{ tenant_id: string | null }[]>`
    select tenant_id from public.company_signup where email like ${like}`;
  const users = await s<{ id: string; auth_user_id: string | null }[]>`
    select id, auth_user_id from public.app_user where email like ${like}`;
  await cleanupCreated({
    tenantIds: signups.flatMap((r) => (r.tenant_id ? [r.tenant_id] : [])),
    appUserIds: users.map((u) => u.id),
    authUserIds: users.flatMap((u) => (u.auth_user_id ? [u.auth_user_id] : [])),
  });
  await s`delete from public.company_signup where email like ${like}`;
  // EZD-2103: the lane database is kept between runs, so the site-wide daily count of sign-up emails starts
  // from nothing for this spec (its cap is proven in signup-email-cap.db.test.ts and signup.test.ts).
  await s`delete from public.signup_email_day where tenant_id is null`;
}

test.describe('EZD-1713 onboarding a new company', () => {
  test.beforeAll(removeSignUps);
  test.afterAll(async () => {
    try {
      await removeSignUps();
    } finally {
      await closeHarness();
    }
  });

  test('B1 sign up, open the emailed link, finish Your company, skip Invite your team: Projects shows No projects yet (AC-EZD-1713-1)', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const company = `Onboard Co ${hex8()}`;
    const email = `${EMAIL_PREFIX}${hex8()}@example.test`;

    // The public form.
    await page.goto('/sign-up');
    await expect(tid(page, 'sign-up-title')).toHaveText('Start your free trial');
    await expect(page.getByLabel('Company name')).toBeVisible();
    await expect(page.getByLabel('Your name')).toBeVisible();
    await expect(page.getByLabel('Work email')).toBeVisible();
    await expect(tid(page, 'sign-up-terms-link')).toHaveAttribute('href', '/terms');
    await expect(tid(page, 'sign-up-submit')).toHaveText('Create account');
    await tid(page, 'sign-up-company').fill(company);
    await tid(page, 'sign-up-name').fill('Ona Owner');
    await tid(page, 'sign-up-email').fill(email);
    await tid(page, 'sign-up-terms').check();
    await tid(page, 'sign-up-submit').click();
    await expect(tid(page, 'sign-up-sent')).toHaveText('Check your email for a link to finish signing up.');

    // No company yet: only the sign-up row.
    const s = harnessSql();
    const before = await s<{ tenant_id: string | null; consumed_at: string | null }[]>`
      select tenant_id, consumed_at from public.company_signup where email = ${email}`;
    expect(before).toEqual([{ tenant_id: null, consumed_at: null }]);

    // The email and its link.
    await expect.poll(() => stubMail(email).length).toBe(1);
    const mail = stubMail(email)[0];
    expect(mail.subject).toBe('Finish signing up for EZ Draft');
    expect(mail.subject).not.toContain(company);
    const link = linksIn(mail).text.find((l) => l.includes('/sign-up/'));
    expect(link).toBeTruthy();
    const linkPath = new URL(link as string).pathname;

    // Opening the link changes nothing; Finish makes the company and signs its owner in.
    await page.goto(linkPath);
    await expect(tid(page, 'sign-up-finish')).toHaveText('Finish signing up');
    expect(
      await s`select 1 from public.company_signup where email = ${email} and consumed_at is not null`,
    ).toHaveLength(0);
    await tid(page, 'sign-up-finish').click();

    // Step 1: Your company, the name prefilled.
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(tid(page, 'onboarding')).toHaveAttribute('data-step', 'company');
    await expect(tid(page, 'onboarding-title')).toHaveText('Your company');
    await expect(tid(page, 'onboarding-company-name')).toHaveValue(company);

    // The company: an active Owner, a 14-day trial with no card.
    const [made] = await s<
      { tenant_id: string; name: string; status: string; trial_days: number; has_terms: boolean }[]
    >`
      select t.id as tenant_id, t.name, b.status,
             round(extract(epoch from (b.trial_ends_at - t.created_at)) / 86400)::int as trial_days,
             t.terms_accepted_at is not null as has_terms
      from public.company_signup c
      join public.tenant t on t.id = c.tenant_id
      join public.billing_account b on b.tenant_id = t.id
      where c.email = ${email}`;
    expect(made.name).toBe(company);
    expect(made.status).toBe('trialing');
    expect(made.trial_days).toBe(14);
    expect(made.has_terms).toBe(true);
    const members = await s<{ status: string; role: string; email: string }[]>`
      select m.status, r.name as role, u.email
      from public.membership m
      join public.role r on r.id = m.role_id
      join public.app_user u on u.id = m.user_id
      where m.tenant_id = ${made.tenant_id}::uuid`;
    expect(members).toEqual([{ status: 'active', role: 'Owner', email }]);

    // Projects sends the owner back to the first unfinished step.
    await page.goto('/');
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(tid(page, 'onboarding')).toHaveAttribute('data-step', 'company');

    // The phone input is controlled: a fill before React hydrates it is reset to '' and the step saves no phone.
    // Wait until React owns the input, then check the value stuck before continuing.
    await page.waitForFunction(() => {
      const el = document.querySelector('[data-testid="onboarding-company-phone"]');
      return !!el && Object.keys(el).some((k) => k.startsWith('__reactProps'));
    });
    await tid(page, 'onboarding-company-phone').fill('555-0100');
    await expect(tid(page, 'onboarding-company-phone')).toHaveValue('555-0100');
    await tid(page, 'onboarding-continue').click();

    // Step 2: Invite your team, which can be skipped. A reload resumes here.
    await expect(tid(page, 'onboarding')).toHaveAttribute('data-step', 'team');
    await expect(tid(page, 'onboarding-title')).toHaveText('Invite your team');
    await page.goto('/');
    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(tid(page, 'onboarding')).toHaveAttribute('data-step', 'team');
    await expect(tid(page, 'onboarding-skip')).toHaveText('Skip for now');
    await tid(page, 'onboarding-skip').click();

    // Projects, with an empty list.
    await expect(tid(page, 'projects-empty')).toBeVisible();
    await expect(tid(page, 'projects-empty')).toContainText('No projects yet');
    expect(new URL(page.url()).pathname).toBe('/');
    expect(await s`select 1 from public.project where tenant_id = ${made.tenant_id}::uuid`).toHaveLength(0);
    const [done] = await s<{ onboarding_step: string | null; phone: string | null }[]>`
      select onboarding_step, contact ->> 'phone' as phone from public.tenant where id = ${made.tenant_id}::uuid`;
    expect(done).toEqual({ onboarding_step: null, phone: '555-0100' });

    // Onboarding is over: its page sends the owner on to Projects, and the link no longer works.
    await page.goto('/onboarding');
    await expect(tid(page, 'projects-empty')).toBeVisible();
    await page.goto(linkPath);
    await expect(tid(page, 'sign-up-expired')).toHaveText('That link has expired. Sign up again.');
  });
});
