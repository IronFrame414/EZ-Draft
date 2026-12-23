// EZD-2143 (Josh Q-0928; AC-EZD-2143-1, AC-EZD-2143-2, AC-EZD-2143-3): on a touch screen, a tap on the header's offline icon shows its
// label as a short line under the header; a second tap or a tap elsewhere hides it, and the line follows the icon's
// state while shown. Expected text: the existing labels in en.ts (field.offline_icon.* on the phone field pack,
// office.offline_icon.* in the editor; EZD-1401, EZD-1404), no new wording. Every test makes its own company
// (never tenant 1), as field-pack.spec.ts and project-offline.spec.ts.
import type { Locator, Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  expectTouchTargets,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { seedFieldPack } from './fixtures/field-pack';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const CREW = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'];
const EDITOR = ['view_projects', 'edit_model'];
const SAVE_ROUTE = '**/api/projects/*/objects';

const icon = (page: Page) => page.getByTestId('offline-icon');
const line = (page: Page) => page.getByTestId('offline-icon-line');

// The line sits below the header that holds the icon.
async function belowHeader(page: Page, header: Locator) {
  const h = await header.boundingBox();
  const l = await line(page).boundingBox();
  expect(h).not.toBeNull();
  expect(l).not.toBeNull();
  expect(l!.y).toBeGreaterThanOrEqual(h!.y + h!.height - 1);
}

// Removes the stored copy of this page, so the icon reads "being stored" once it checks again.
const dropPageCopy = (page: Page) =>
  page.evaluate(async () => {
    const url = new URL(location.href);
    url.hash = '';
    await (await caches.open('ezdraft-projects')).delete(url.href, { ignoreVary: true });
  });

// AC-EZD-2143-4 (the gate passes): the gate's e2e stage (scripts/check.mjs) runs this file in the phone and iPad
// projects, and its test stage runs the EZD-2143 case in src/editor/OfflineStatusIcon.test.tsx.
test.describe('EZD-2143 tapping the offline icon', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'AC-EZD-2143-1 AC-EZD-2143-2 AC-EZD-2143-3 on the phone field pack a tap shows the icon label under the header in each state',
    { tag: ['@phone'] },
    // EZD-2219 (AC-EZD-2219-3): checked for the same cause and unchanged: the phone header has no late part, so the icon never moves.
    async ({ page, signInAs, network }) => {
      test.setTimeout(120_000);
      const tenant = await createTenant();
      const [project] = (await createProjects(tenant, 1)) as [string];
      await seedFieldPack(harnessSql(), {
        tenantId: tenant,
        projectId: project,
        rooms: ['Kitchen'],
        versionNo: 2,
        tasks: [
          { text: 'Rough in the sink drain', phase: 'Rough-in', phasePosition: 1, position: 0 },
        ],
      });
      const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
      await setPermissions(tenant, crew.membershipId, CREW as never);
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      const header = page.locator('[data-phone-region="header"]');

      // Stored on this phone.
      await expect(icon(page)).toHaveAttribute('data-state', 'cached', { timeout: 20_000 });
      await expect(icon(page)).toHaveRole('button');
      await expect(icon(page)).toHaveAttribute('aria-label', 'Saved on this phone for offline use');
      await expect(icon(page)).toHaveAttribute('title', 'Saved on this phone for offline use');
      // 44 px tap area (11 Accessibility), with the revision badge beside it.
      expect(await expectTouchTargets(page, page.locator('[data-phone-header-top]'))).toBe(2);
      await expect(line(page)).toHaveCount(0);

      await icon(page).tap();
      await expect(line(page)).toHaveText('Saved on this phone for offline use');
      await expect(icon(page)).toHaveAttribute('aria-expanded', 'true');
      await belowHeader(page, header);
      // A second tap hides it.
      await icon(page).tap();
      await expect(line(page)).toHaveCount(0);
      await expect(icon(page)).toHaveAttribute('aria-expanded', 'false');
      // A tap elsewhere hides it.
      await icon(page).tap();
      await expect(line(page)).toBeVisible();
      await page.getByRole('heading', { level: 1 }).tap();
      await expect(line(page)).toHaveCount(0);

      // A number waiting to send, and the shown line follows the icon: the line is open while stored, then a task
      // is checked off offline from the keyboard (no tap, so the line stays open) and the line turns to the count.
      await page.getByRole('tab', { name: /Tasks/ }).tap();
      await icon(page).tap();
      await expect(line(page)).toHaveText('Saved on this phone for offline use');
      await network.set(page, 'off');
      await expect(line(page)).toHaveText('Saved on this phone for offline use');
      const done = page.getByRole('checkbox', { name: 'Mark done: Rough in the sink drain' });
      await done.focus();
      await page.keyboard.press('Space');
      await expect(done).toBeChecked();
      await expect(icon(page)).toHaveAttribute('data-state', 'queued');
      await expect(icon(page)).toHaveAttribute('aria-label', 'Offline. Changes waiting to sync: 1');
      await expect(line(page)).toHaveText('Offline. Changes waiting to sync: 1');
      await expect(line(page)).toHaveAttribute('data-state', 'queued');
      await belowHeader(page, header);
      await icon(page).tap();
      await expect(line(page)).toHaveCount(0);
      await icon(page).tap();
      await expect(line(page)).toHaveText('Offline. Changes waiting to sync: 1');
      await icon(page).tap();
      await network.set(page, 'on');
      await expect(icon(page)).toHaveAttribute('data-state', 'cached', { timeout: 20_000 });

      // Being stored: with the page copy gone, the icon reads "being stored" once it checks again (on the network
      // coming back), and a tap shows that label.
      await dropPageCopy(page);
      await network.set(page, 'off');
      await network.set(page, 'on');
      await expect(icon(page)).toHaveAttribute('data-state', 'caching');
      await icon(page).tap();
      await expect(line(page)).toHaveText('Saving for offline use…');
      await expect(line(page)).toHaveAttribute('data-state', 'caching');
      await belowHeader(page, header);
      await icon(page).tap();
      await expect(line(page)).toHaveCount(0);
    },
  );

  test(
    'AC-EZD-2143-1 AC-EZD-2143-2 AC-EZD-2143-3 in the editor on an iPad a tap shows the icon label and it follows the queued count',
    { tag: ['@ipad'] },
    async ({ page, signInAs, network }) => {
      test.setTimeout(120_000);
      const tenant = await createTenant();
      const ids = await seedFixtureS(tenant);
      const a = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
      await setPermissions(tenant, a.membershipId, EDITOR as never);
      await signInAs(a.email);
      await page.goto(`/projects/${ids.P1}`);
      await expectEditorReady(page);
      await expect(icon(page)).toHaveAttribute('data-state', 'cached', { timeout: 20_000 });
      await expect
        .poll(() =>
          page.evaluate(
            () =>
              (window as unknown as { __ezdraftEditor?: unknown }).__ezdraftEditor !== undefined,
          ),
        )
        .toBe(true);
      const header = page.locator('header').filter({ has: icon(page) });
      // EZD-2219 (AC-EZD-2219-1 AC-EZD-2219-2 AC-EZD-2219-4 AC-EZD-2219-5): the header is drawn in full before any tap. The lock UI loads on the first pointer move or press
      // (EZD-126, editor/features/lock.tsx) and then adds the project switcher and Stop editing to the header, which
      // moves the icon 64 px left. A tap that meets that move gives its touch to the icon (so the line is not closed as
      // a tap elsewhere) and its click to Upload files (so the icon does not toggle): the line stayed open. A pointer
      // move loads the lock UI here, and the taps wait until Stop editing is in the header.
      await page.mouse.move(1, 1);
      await expect(page.getByTestId('stop-editing')).toBeVisible({ timeout: 20_000 });

      await icon(page).tap();
      await expect(line(page)).toHaveText('Saved on this device for offline use');
      await belowHeader(page, header);
      const box = await icon(page).boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(44);
      expect(box!.height).toBeGreaterThanOrEqual(44);

      // A change that cannot save, then the network goes: the shown line turns to the waiting count (no tap).
      await page.route(SAVE_ROUTE, (r) => r.abort());
      await page.evaluate(() => {
        type Hook = {
          objects(): Array<{ id: string; type: string }>;
          edit(c: unknown[]): string[];
        };
        const hook = (window as unknown as { __ezdraftEditor: Hook }).__ezdraftEditor;
        const floor = hook.objects().find((o) => o.type === 'floor');
        if (!floor) throw new Error('no floor');
        hook.edit([
          {
            id: floor.id,
            value: { type: 'floor', schemaVersion: 1, data: { name: 'Floor A', order: 1 } },
          },
        ]);
      });
      await network.set(page, 'off');
      await expect(icon(page)).toHaveAttribute('data-state', 'queued', { timeout: 20_000 });
      await expect(line(page)).toHaveText('Offline. Changes waiting to sync: 1');
      await icon(page).tap();
      await expect(line(page)).toHaveCount(0);
      await icon(page).tap();
      await expect(line(page)).toHaveText('Offline. Changes waiting to sync: 1');
      await network.set(page, 'on');
      await page.unroute(SAVE_ROUTE);
    },
  );
});
