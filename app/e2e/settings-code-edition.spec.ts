// EZD-613 (AC-EZD-613-1). Untagged, so desktop only (1600 x 1000). Each test makes its own tenant and member
// through createTenant / createMember / setPermissions and never touches seeded rows. Expected values: Q-0210
// (the page and save need settings_code_edition; the nav item is absent without it; no access in place,
// Q-0214), S15g (Default for new projects, v1 FBC 9th ed. with NEC 2023 only, Q-0220; Optional load-calc method
// switch; Save; the note "Changing the default does not change existing projects."; existing projects keep their
// own edition), S15g States (offline read-only). EZD-643: Q-0765 and board S15gCode (By permit date, From 12/31/26,
// Before, FBC 8th ed. · NEC 2020).
import type { Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';

const NO_ACCESS = "You don't have access to this. Ask your supervisor.";
const OFFLINE = "Offline. Code edition settings can't be changed until you're back online.";

const tid = (page: Page, id: string) => page.getByTestId(id);

async function open(
  signInAs: (email: string) => Promise<unknown>,
  page: Page,
  permissions: string[] = ['settings_code_edition'],
) {
  const tenant = await createTenant();
  const member = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, member.membershipId, permissions as never);
  await signInAs(member.email);
  await page.goto('/settings/code-edition');
  return tenant;
}

test.describe('EZD-613 Settings > Code edition', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('without settings_code_edition: no nav item, no access in place', async ({ page, signInAs }) => {
    await open(signInAs, page, ['settings_company']);
    await expect(tid(page, 'no-access')).toContainText(NO_ACCESS);
    await expect(tid(page, 'code-edition-form')).toHaveCount(0);
    await expect(page.locator('[data-settings-nav="code_edition"]')).toHaveCount(0);
  });

  test('AC-EZD-613-1: saving the default leaves a project on its own edition', async ({ page, signInAs }) => {
    const tenant = await open(signInAs, page);
    const [project] = await createProjects(tenant, 1);
    await harnessSql()`update public.project set code_edition = 'fbc9_nec2023' where id = ${project}::uuid`;
    const before = (
      await harnessSql()`select code_edition, updated_at from public.project where id = ${project}::uuid`
    )[0];

    await expect(tid(page, 'code-edition-form')).toBeVisible();
    await expect(page.locator('main')).toContainText(
      'Changing the default does not change existing projects.',
    );
    await expect(tid(page, 'code-edition-default')).toHaveValue('fbc9_nec2023');
    // EZD-643 (Q-0220; Q-0765; board S15gCode) adds By permit date and the 8th Edition.
    await expect(tid(page, 'code-edition-default').locator('option')).toHaveText([
      'By permit date (automatic)',
      'FBC 9th ed. · NEC 2023',
      'FBC 8th ed. · NEC 2020',
    ]);
    await expect(tid(page, 'code-edition-rule-sets')).toContainText('FBC 9th ed. · NEC 2023');
    await expect(tid(page, 'code-edition-save')).toBeDisabled();

    const optional = tid(page, 'code-edition-optional-load-calc');
    await expect(optional).toHaveAttribute('aria-checked', 'false');
    await optional.click();
    await expect(optional).toHaveAttribute('aria-checked', 'true');
    const saved = page.waitForResponse(
      (r) => r.url().endsWith('/api/settings/code-edition') && r.request().method() === 'PATCH',
    );
    await tid(page, 'code-edition-save').click();
    expect((await saved).status()).toBe(200);
    await expect(tid(page, 'code-edition-save')).toBeDisabled();

    const t = (await harnessSql()`select defaults from public.tenant where id = ${tenant}::uuid`)[0];
    expect((t.defaults as Record<string, unknown>).optional_load_calc).toBe(true);
    const after = (
      await harnessSql()`select code_edition, updated_at from public.project where id = ${project}::uuid`
    )[0];
    expect(after).toEqual(before);

    await page.reload();
    await expect(tid(page, 'code-edition-optional-load-calc')).toHaveAttribute('aria-checked', 'true');
  });

  test('EZD-643: By permit date shows its two lines, saves, and new projects follow their permit date', async ({
    page,
    signInAs,
  }) => {
    const tenant = await open(signInAs, page);
    await expect(tid(page, 'code-edition-rule-sets')).toContainText('FBC 8th ed. · NEC 2020');
    await expect(tid(page, 'code-edition-by-date')).toHaveCount(0);
    await tid(page, 'code-edition-default').selectOption('by_permit_date');
    await expect(tid(page, 'code-edition-by-date')).toContainText('From 12/31/26');
    await expect(tid(page, 'code-edition-by-date')).toContainText('Before');
    const saved = page.waitForResponse(
      (r) => r.url().endsWith('/api/settings/code-edition') && r.request().method() === 'PATCH',
    );
    await tid(page, 'code-edition-save').click();
    expect((await saved).status()).toBe(200);
    const t = (
      await harnessSql()`select code_edition from public.tenant where id = ${tenant}::uuid`
    )[0];
    expect(t.code_edition).toBe('by_permit_date');

    // Q-0765: a project made now follows its permit application date.
    const [project] = await createProjects(tenant, 1);
    await harnessSql()`update public.project set permit_application_date = '2026-12-15' where id = ${project}::uuid`;
    const p = (
      await harnessSql()`select code_edition, code_edition_auto from public.project where id = ${project}::uuid`
    )[0];
    expect(p).toEqual({ code_edition: 'fbc8_nec2020', code_edition_auto: true });

    await page.reload();
    await expect(tid(page, 'code-edition-default')).toHaveValue('by_permit_date');
    // Board S15gCode footer: the status bar says "By permit date", without "(automatic)".
    const status = page.locator('[data-settings-status="default"]');
    await expect(status).toContainText('By permit date');
    await expect(status).not.toContainText('(automatic)');
  });

  test('offline: banner, controls read-only, Save disabled', async ({ page, signInAs, network }) => {
    await open(signInAs, page);
    await expect(tid(page, 'code-edition-form')).toBeVisible();
    await tid(page, 'code-edition-optional-load-calc').click();
    await network.set(page, 'off');
    await expect(tid(page, 'code-edition-offline')).toContainText(OFFLINE);
    await expect(tid(page, 'code-edition-optional-load-calc')).toBeDisabled();
    await expect(tid(page, 'code-edition-default')).toBeDisabled();
    await expect(tid(page, 'code-edition-save')).toBeDisabled();
    await network.set(page, 'on');
  });
});

// EZD-1710 (AC-EZD-1710-1, AC-EZD-1710-3; S15g; board S15gCode; vault/build/assumptions/EZD-1710.md Settled rows).
// Expected values: 09c (1,248 catalog rules), R3-049's check text (70 sq ft), the board's columns, chips and panel
// labels, and the Settled wording.
test.describe('EZD-1710 Code check rules list', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1710-1: the list holds every registered rule; search, chips and Mark verified', async ({
    page,
    signInAs,
  }) => {
    const tenant = await open(signInAs, page);
    const list = tid(page, 'code-rules-list');
    await expect(list).toBeVisible();
    const total = Number(await list.getAttribute('data-rows'));
    // 1,248 catalog rules (09c) plus the company rules.
    expect(total).toBeGreaterThan(1248);
    await expect(tid(page, 'code-rules-draft')).toHaveText(`${total} draft`);
    await expect(page.locator('[data-settings-status="rules"]')).toContainText(`${total} · 0 verified · ${total} draft`);
    // The list draws a window of rows, not all of them.
    expect(await tid(page, 'code-rule-row').count()).toBeLessThan(60);
    await expect(tid(page, 'code-edition-rule-count').first()).toContainText('rules');

    await tid(page, 'code-rules-search').fill('R3-049');
    await expect(list).toHaveAttribute('data-rows', '1');
    const row = page.locator('[data-testid="code-rule-row"][data-rule-id="R3-049"]');
    await expect(row).toContainText('Minimum room area');
    await expect(row).toContainText('R304.1');
    await expect(row).toContainText('FBC-R 8th / 9th');
    await expect(row).toContainText('Draft');

    await row.click();
    const detail = tid(page, 'code-rule-detail');
    await expect(detail).toContainText('Floor area at least 70 sq ft.');
    await expect(detail).toContainText('When the drawing does not meet the check');
    await expect(detail).toContainText('Our wording, no code text.');
    await tid(page, 'code-rule-note').fill('9th Edition, p. 3-12');
    const saved = page.waitForResponse(
      (r) => r.url().endsWith('/api/settings/code-rules/R3-049') && r.request().method() === 'POST',
    );
    await tid(page, 'code-rule-mark-verified').click();
    expect((await saved).status()).toBe(200);
    await expect(row.getByTestId('code-rule-status')).toHaveAttribute('data-verified', 'true');
    await expect(tid(page, 'code-rules-verified')).toHaveText('1 verified');
    const [review] = await harnessSql()`
      select note, verified_at from public.code_rule_review where tenant_id = ${tenant}::uuid and rule_id = 'R3-049'`;
    expect(review?.note).toBe('9th Edition, p. 3-12');
    expect(review?.verified_at).not.toBeNull();

    // The Draft chip leaves the verified rule out; Company lists the company rules.
    await tid(page, 'code-rules-search').fill('');
    await page.locator('[data-testid="code-rules-chip"][data-filter="draft"]').click();
    await expect(list).toHaveAttribute('data-rows', String(total - 1));
    await page.locator('[data-testid="code-rules-chip"][data-filter="company"]').click();
    await expect(page.locator('[data-testid="code-rule-row"]').first()).toContainText('Company rule');

    // Edit rule: a new 9th Edition section clears the verification.
    await tid(page, 'code-rules-search').fill('R3-049');
    await page.locator('[data-testid="code-rules-chip"][data-filter="all"]').click();
    await row.click();
    await tid(page, 'code-rule-edit').click();
    await tid(page, 'code-rule-section-input').fill('R304.1.1');
    await tid(page, 'code-rule-edit-save').click();
    await expect(row).toContainText('R304.1.1');
    await expect(row.getByTestId('code-rule-status')).toHaveAttribute('data-verified', 'false');
  });

  test('the print page lists every rule with its sections, status and verifier', async ({ page, signInAs }) => {
    const tenant = await open(signInAs, page);
    await harnessSql()`
      insert into public.code_rule_review (tenant_id, rule_id, verified_at) values (${tenant}::uuid, 'R3-050', now())`;
    await tid(page, 'code-rules-print').click();
    await expect(page).toHaveURL(/\/settings\/code-edition\/print$/);
    await expect(tid(page, 'code-rules-print-title')).toContainText('EZ Draft code rules · ');
    // EZD-2163 (wording review 2026-12-17, row 23213057): the print table's first column head is "Rule".
    await expect(tid(page, 'code-rules-print-sheet').locator('thead th').first()).toHaveText('Rule');
    expect(await tid(page, 'code-rules-print-row').count()).toBeGreaterThan(1248);
    const r050 = page.locator('[data-testid="code-rules-print-row"][data-rule-id="R3-050"]');
    await expect(r050).toContainText('R304.2');
    await expect(r050).toContainText('Minimum room dimension');
    await expect(r050).toContainText('Verified');
    await expect(tid(page, 'code-rules-print-button')).toBeVisible();
  });

  test('without settings_code_edition the print page shows no access', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['settings_company'] as never);
    await signInAs(member.email);
    await page.goto('/settings/code-edition/print');
    await expect(tid(page, 'no-access')).toContainText(NO_ACCESS);
    await expect(tid(page, 'code-rules-print-sheet')).toHaveCount(0);
  });
});
