// EZD-2187 (AC-EZD-2187-2; flaky-test audit 2026-12-17 T2; vault/build/assumptions/EZD-2187.md): text typed into
// the Assistant box is kept when the panel redraws for the key answer. The key read is held by a route, so the order
// is fixed: the box takes the text or the focus while the key is loading, the answer lands and the panel redraws
// (the loading bar goes, Photo turns on, the photo note comes), then the rest is typed. E1 types as a user does
// (a tap, then keys); E2 is the two steps of Playwright's `fill` (select and focus, then the text insert) with the
// redraw between them, the order assistant-preview.spec.ts B4 met. Own company and member, never tenant 1.
import type { Locator, Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  openAssistant,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { appOriginHeaders } from '../test-harness/e2e/same-origin';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const EDITOR = ['view_projects', 'edit_model'];
const id = (page: Page, testId: string): Locator => page.getByTestId(testId);

// The panel open with its key read held: `release` lets the answer through.
async function openWithKeyHeld(page: Page, signInAs: (email: string) => Promise<unknown>) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, EDITOR as never);
  await signInAs(user.email);
  const key = await page.request.post('/api/profile/ai-key', {
    headers: appOriginHeaders(),
    data: { key: 'sk-ant-api03-EZD2187' + randomUUID().replaceAll('-', '') },
  });
  expect(key.ok()).toBe(true);
  await page.goto(`/projects/${ids.P1}`);
  await expectEditorReady(page);
  let release!: () => void;
  const held = new Promise<void>((done) => {
    release = done;
  });
  await page.route('**/api/profile', async (r) => {
    if (r.request().method() !== 'GET') return r.fallback();
    await held;
    return r.fallback();
  });
  await openAssistant(page);
  const prompt = id(page, 'assistant-prompt');
  await expect(id(page, 'assistant-key-loading')).toHaveCount(1);
  await expect(prompt).toBeEnabled();
  return { prompt, release };
}

// The key answer has landed and the panel has redrawn.
async function expectRedrawn(page: Page) {
  await expect(id(page, 'assistant-photo')).toBeEnabled();
  await expect(id(page, 'assistant-key-loading')).toHaveCount(0);
}

test.describe('EZD-2187 typed text is kept when the Assistant panel redraws', () => {
  test.use({ serviceWorkers: 'block' });

  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'EZD-2187 E1 text typed before and after the key answer is all in the same box, still focused, and Send turns on',
    { tag: ['@ipad', '@desktop'] },
    async ({ page, signInAs }) => {
      const { prompt, release } = await openWithKeyHeld(page, signInAs);
      await prompt.click();
      await page.keyboard.type('add ');
      await expect(prompt).toHaveValue('add ');
      await expect(id(page, 'assistant-send')).toBeDisabled();
      const box = await prompt.elementHandle();
      release();
      await expectRedrawn(page);
      await expect(prompt).toHaveValue('add ');
      await expect(prompt).toBeFocused();
      await page.keyboard.type('a door');
      await expect(prompt).toHaveValue('add a door');
      expect(await prompt.evaluate((el, before) => el === before, box)).toBe(true);
      await expect(id(page, 'assistant-send')).toBeEnabled();
    },
  );

  test(
    'EZD-2187 E2 the box selected and focused before the key answer takes text inserted after it',
    { tag: ['@ipad', '@desktop'] },
    async ({ page, signInAs }) => {
      const { prompt, release } = await openWithKeyHeld(page, signInAs);
      await prompt.evaluate((el: HTMLTextAreaElement) => {
        el.select();
        el.focus();
      });
      const box = await prompt.elementHandle();
      release();
      await expectRedrawn(page);
      await expect(prompt).toBeFocused();
      await page.keyboard.insertText('add a door');
      await expect(prompt).toHaveValue('add a door');
      expect(await prompt.evaluate((el, before) => el === before, box)).toBe(true);
      await expect(id(page, 'assistant-send')).toBeEnabled();
    },
  );
});
