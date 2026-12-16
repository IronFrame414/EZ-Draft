// EZD-2122 (audit 2026-12-11 A1; Q-0907; AC-EZD-2122-1, AC-EZD-2122-3): the page's viewport meta tag carries
// viewport-fit=cover, and with the insets at 0 (every test browser) the field pack lays out as before on a phone
// (390 x 844): the phone header starts at the screen's top left with its 12 px and 16 px padding
// (PhoneHeader.module.css), the tab bar ends at the screen's bottom and is its 1 px border and 56 px tabs high
// (FieldPack.module.css; the 57 px of EZD-2028), and the Layers sheet ends at the screen's bottom with its last
// row 24 px above it (LayersSheet.module.css). The inset terms themselves are checked in
// src/field-pack/safe-area-insets-css.test.ts: a test browser reports no inset.
import type { Locator } from '@playwright/test';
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
import { F1, seededStored } from '../src/field-pack/plan/test-model';
import { seedFieldPack } from './fixtures/field-pack';

const CREW = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'];
const WIDTH = 390;
const HEIGHT = 844;

async function boxOf(l: Locator) {
  const b = await l.boundingBox();
  if (!b) throw new Error('no bounding box');
  return b;
}

test.describe('EZD-2122 safe-area insets', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'AC-EZD-2122-1, AC-EZD-2122-3 viewport-fit=cover is on the page, and with no inset the phone header, tab bar and Layers sheet keep their boxes',
    { tag: ['@phone'] },
    async ({ page, signInAs }) => {
      const tenant = await createTenant();
      const [project] = (await createProjects(tenant, 1)) as [string];
      await seedFieldPack(harnessSql(), {
        tenantId: tenant,
        projectId: project,
        rooms: [],
        floor: F1,
        objects: seededStored().filter((o) => o.id !== F1),
      });
      const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
      await setPermissions(tenant, crew.membershipId, CREW as never);
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await expect(page.getByTestId('field-pack')).toHaveAttribute('data-state', 'ready');
      expect(page.viewportSize()).toEqual({ width: WIDTH, height: HEIGHT });

      // AC-EZD-2122-1: the rendered meta tag.
      const viewport = page.locator('meta[name="viewport"]');
      await expect(viewport).toHaveCount(1);
      await expect(viewport).toHaveAttribute('content', /(?:^|,\s*)viewport-fit=cover(?:,|$)/);
      // The insets are 0 here, as on desktop.
      const insets = await page.evaluate(() => {
        const probe = document.createElement('div');
        probe.style.padding =
          'env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px)';
        document.body.appendChild(probe);
        const s = getComputedStyle(probe);
        const out = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft];
        probe.remove();
        return out;
      });
      expect(insets).toEqual(['0px', '0px', '0px', '0px']);

      // The phone header: at the top left, full width; its content 12 px down and 16 px in.
      const header = page.locator('[data-phone-region="header"]');
      const h = await boxOf(header);
      expect(h.x).toBe(0);
      expect(h.y).toBe(0);
      expect(h.width).toBe(WIDTH);
      const first = await boxOf(header.locator('> *').first());
      expect(first.y).toBe(12);
      expect(first.x).toBe(16);
      expect(first.width).toBe(WIDTH - 2 * 16);
      const title = await boxOf(header.locator('[data-phone-title]'));
      expect(title.x).toBe(16);

      // The tab bar: at the bottom, full width, 1 px border + 56 px tabs.
      const tabBar = page.getByRole('tablist', { name: 'Field pack tabs' });
      const bar = await boxOf(tabBar);
      expect(bar.x).toBe(0);
      expect(bar.width).toBe(WIDTH);
      expect(bar.height).toBe(57);
      expect(bar.y + bar.height).toBe(HEIGHT);
      for (const tab of await tabBar.getByRole('tab').all()) {
        const t = await boxOf(tab);
        expect(t.height).toBe(56);
        expect(t.y + t.height).toBe(HEIGHT);
      }

      // The Layers sheet: at the bottom, full width, its last row 24 px above the screen's bottom edge.
      await page
        .getByRole('group', { name: 'Rooms' })
        .getByRole('button', { name: 'Kitchen', exact: true })
        .click();
      await page.getByTestId('layers-button').click();
      const sheet = page.getByTestId('layers-sheet');
      await expect(sheet).toBeVisible();
      const s = await boxOf(sheet);
      expect(s.x).toBe(0);
      expect(s.width).toBe(WIDTH);
      expect(s.y + s.height).toBe(HEIGHT);
      const last = await boxOf(sheet.getByRole('switch').last());
      expect(last.y + last.height).toBe(HEIGHT - 24);
      expect(last.x).toBe(16);
      expect(last.width).toBe(WIDTH - 2 * 16);
    },
  );
});
