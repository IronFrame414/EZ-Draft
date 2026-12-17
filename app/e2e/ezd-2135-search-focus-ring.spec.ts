// EZD-2135 (AC-EZD-2135-1, AC-EZD-2135-2; a11y audit 2026-12-11 A18; 11 Non-functional requirements,
// Accessibility). Untagged, so desktop only. The keyboard tabs into each of the four text boxes: the code-rule search
// (Settings > Code edition), the catalog drawer search, the Add product link box and the pasted-text box. The box
// that wraps the input (the textarea itself for pasted text, which has no wrapper) then shows the cobalt ring the
// Projects search box has (2px solid var(--ez-cobalt)), and it is gone when focus leaves.
import type { Locator, Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';

const tid = (page: Page, id: string): Locator => page.getByTestId(id);

type Outline = { style: string; width: string; color: string; cobalt: string };

/** The box's computed outline, and what var(--ez-cobalt) computes to on the same page. */
const outlineOf = (box: Locator): Promise<Outline> =>
  box.evaluate((el) => {
    const probe = document.createElement('span');
    probe.style.outlineColor = 'var(--ez-cobalt)';
    probe.style.outlineStyle = 'solid';
    document.body.append(probe);
    const cobalt = getComputedStyle(probe).outlineColor;
    probe.remove();
    const cs = getComputedStyle(el);
    return { style: cs.outlineStyle, width: cs.outlineWidth, color: cs.outlineColor, cobalt };
  });

/** Tab into `input` from the stop before it, check the ring on `box`, then Tab away and check it is gone. */
async function expectRing(page: Page, input: Locator, box: Locator): Promise<void> {
  await expect(input).toBeVisible();
  // Leave by keyboard to the stop before the box, so the Tab below is what brings focus in.
  await input.focus();
  await page.keyboard.press('Shift+Tab');
  await expect(input).not.toBeFocused();
  expect((await outlineOf(box)).style).toBe('none');

  await page.keyboard.press('Tab');
  await expect(input).toBeFocused();
  const ring = await outlineOf(box);
  expect(ring.style).toBe('solid');
  expect(ring.width).toBe('2px');
  expect(ring.color).toBe(ring.cobalt);

  await page.keyboard.press('Shift+Tab');
  await expect(input).not.toBeFocused();
  expect((await outlineOf(box)).style).toBe('none');
}

const wrapperOf = (input: Locator): Locator => input.locator('xpath=..');

test.describe('EZD-2135 focus ring on the four text boxes', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2135-2: the code-rule search box shows the ring', async ({ page, signInAs }) => {
    const tenant = await createTenant();
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['settings_code_edition']);
    await signInAs(member.email);
    await page.goto('/settings/code-edition');
    await expect(tid(page, 'code-rules-list')).toBeVisible();
    const input = tid(page, 'code-rules-search');
    await expectRing(page, input, wrapperOf(input));
  });

  test('AC-EZD-2135-2: the catalog search, product link and pasted-text boxes show the ring', async ({
    page,
    signInAs,
  }) => {
    const tenant = await createTenant();
    const [project] = await createProjects(tenant, 1);
    const member = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, member.membershipId, ['view_projects', 'edit_catalog', 'see_company_costs']);
    await signInAs(member.email);
    await page.goto(`/dev/catalog?view=drawer&project=${project}`);
    await expect(tid(page, 'catalog-drawer')).toBeVisible();

    const search = tid(page, 'catalog-drawer-search');
    await expectRing(page, search, wrapperOf(search));

    await tid(page, 'catalog-drawer-add-product').click();
    await expect(tid(page, 'add-product-card')).toBeVisible();
    const url = tid(page, 'add-product-url');
    await expectRing(page, url, wrapperOf(url));

    await tid(page, 'add-product-mode-text').click();
    await expect(tid(page, 'add-product-mode-text')).toHaveAttribute('aria-pressed', 'true');
    // The pasted-text box has no wrapper: the textarea is the box.
    const text = tid(page, 'add-product-text');
    await expectRing(page, text, text);
  });
});
