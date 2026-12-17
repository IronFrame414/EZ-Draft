// EZD-2123 (a11y audit 2026-12-11 A2; S17 Field pack (phone); spec 11 Accessibility). AC-EZD-2123-1 "opening one moves
// focus into it, Escape closes it, and closing returns focus to the control that opened it"; AC-EZD-2123-2 "A tap
// outside the Layers, photo pin or stale actions sheet closes it, and the tab bar is then usable; the detail view
// keeps Tab inside it while it is open"; AC-EZD-2123-3 "a new browser test covers focus in, Escape and focus return
// for each of the four"; AC-EZD-2123-4 "the Layers, photo pin and stale actions sheets still open offline (a browser
// test opens each after going offline)". A crew member (the Crew preset's permissions, S17 Decision 5) of a company of
// its own (never tenant 1). The first test's pack is the 12' 6" x 10' 6" kitchen of field-pack-plan.spec.ts (detail
// 3); the second's is the 156" square Kitchen of field-pack-photo.spec.ts with a stored photo pin at
// (60, 90) noted "Outlet behind the fridge" and three tasks, issued as Version 2, then Version 3 while the phone is
// offline (the stale actions sheet, as screen-states-phone-client/field-pack.ts). Each control is opened from the
// keyboard so it holds focus on WebKit too, where a press on a button does not focus it.
import type { Locator, Page } from '@playwright/test';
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

async function planSetup() {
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
  return { project, crew };
}

// The 156" square Kitchen with two stored photo pins, far enough apart that their tap circles do not meet and high
// enough on the plan that the open sheet does not cover them.
async function twoPinSetup() {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  const sql = harnessSql();
  const seeded = await seedFieldPack(sql, { tenantId: tenant, projectId: project, rooms: ['Kitchen'] });
  const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
  await setPermissions(tenant, crew.membershipId, CREW as never);
  for (const [x, note] of [
    [30, 'Outlet behind the fridge'],
    [120, 'Vent above the range'],
  ] as const) {
    await sql`
      insert into public.field_pin (tenant_id, project_id, xy, room_id, kind, note, created_by, created_at)
      values (${tenant}::uuid, ${project}::uuid, ${sql.json({ x, y: 130 })}, ${seeded.rooms[0]!.id}::uuid, 'note',
        ${note}, ${crew.appUserId}::uuid, now())`;
  }
  return { project, crew };
}

async function pinSetup() {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  const sql = harnessSql();
  const seeded = await seedFieldPack(sql, {
    tenantId: tenant,
    projectId: project,
    rooms: ['Kitchen'],
    versionNo: 2,
    taskCount: 3,
  });
  const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
  await setPermissions(tenant, crew.membershipId, CREW as never);
  await sql`
    insert into public.field_pin (tenant_id, project_id, xy, room_id, kind, note, created_by, created_at)
    values (${tenant}::uuid, ${project}::uuid, ${sql.json({ x: 60, y: 90 })}, ${seeded.rooms[0]!.id}::uuid, 'note',
      'Outlet behind the fridge', ${crew.appUserId}::uuid, now())`;
  return { tenant, project, crew };
}

// True once the worker's static cache holds every file the page loaded and every file those name, and so on down
// (the tap-loaded parts and the dialog code they are built on: lib/pwa/sw-rules.mjs warmFieldParts).
const partsCached = (page: Page) =>
  page.evaluate(async () => {
    const cache = await caches.open('ezdraft-static');
    const seen = new Set(
      performance
        .getEntriesByType('resource')
        .map((e) => new URL(e.name))
        .filter((u) => u.origin === location.origin && u.pathname.startsWith('/_next/static/chunks/'))
        .map((u) => u.href),
    );
    if (seen.size === 0) return false;
    let round = [...seen];
    while (round.length > 0) {
      const next: string[] = [];
      for (const href of round) {
        const held = await cache.match(href);
        if (held === undefined) return false;
        if (!href.endsWith('.js')) continue;
        for (const name of (await held.text()).match(/static\/chunks\/[A-Za-z0-9._~-]+\.(?:js|css)/g) ?? []) {
          const part = new URL(`/_next/${name}`, location.origin).href;
          if (!seen.has(part)) {
            seen.add(part);
            next.push(part);
          }
        }
      }
      round = next;
    }
    return true;
  });

const plan = (page: Page) => page.getByTestId('field-plan-svg');
const pack = (page: Page) => page.getByTestId('field-pack');
const focusInside = (dialog: Locator) => dialog.evaluate((el) => el.contains(document.activeElement));
// A tap on the plan's top left corner: above every sheet, away from the Layers button (top right).
const tapOutside = (page: Page) => page.getByTestId('field-plan-canvas').tap({ position: { x: 8, y: 8 } });

// Opened with Enter from `opener`: focus is on the dialog's Close; Escape closes it; focus is back on `opener`.
async function focusInEscapeBack(page: Page, opener: Locator, dialog: Locator, close: Locator) {
  await opener.focus();
  await expect(opener).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(dialog).toBeVisible();
  await expect(dialog).toHaveAttribute('role', 'dialog');
  await expect(close).toBeFocused();
  expect(await focusInside(dialog)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(opener).toBeFocused();
}

// AC-EZD-2123-5 ("The gate passes.") is the gate itself, `node scripts/check.mjs`: its e2e step runs this file with the
// unchanged field pack browser tests of AC-EZD-2123-3 and the field pack download budget of AC-EZD-2123-4
// (perf-check.spec.ts), and its test step runs src/field-pack/ezd-2123-dialogs.test.tsx.
// AC-EZD-2162-5 ("The gate passes.") is the same gate: its e2e step runs this file, with the EZD-2162 test at the end,
// and its test step runs src/field-pack/ezd-2162-tap-outside.test.ts and ezd-2162-acs.test.ts.
test.describe('EZD-2123 field pack dialogs', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'AC-EZD-2123-1, -2 Layers sheet and detail view: focus in, Escape, focus back; a tap outside closes Layers',
    { tag: ['@phone'] },
    async ({ page, signInAs }) => {
      const { project, crew } = await planSetup();
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await expect(plan(page)).toBeVisible();

      // The Layers sheet.
      const layersButton = page.getByTestId('layers-button');
      const layers = page.getByTestId('layers-sheet');
      await focusInEscapeBack(page, layersButton, layers, page.getByTestId('layers-close'));
      // It is not modal: the page behind it does not go quiet.
      await layersButton.click();
      await expect(layers).toBeVisible();
      await expect(layers).not.toHaveAttribute('aria-modal');
      // The Layers button still closes its own sheet.
      await layersButton.click();
      await expect(layers).toHaveCount(0);
      // A tap outside closes it, and the tab bar it covered is usable.
      await layersButton.click();
      await expect(layers).toBeVisible();
      await tapOutside(page);
      await expect(layers).toHaveCount(0);
      await page.getByRole('tab', { name: /Tasks/ }).click();
      await expect(pack(page)).toHaveAttribute('data-tab', 'tasks');
      await page.getByRole('tab', { name: 'Plan' }).click();
      await expect(plan(page)).toBeVisible();

      // The detail view: modal, Tab and Shift+Tab stay inside it.
      const bubble = page.getByRole('button', { name: 'Detail 3' });
      const detail = page.getByTestId('detail-view');
      await bubble.focus();
      await page.keyboard.press('Enter');
      await expect(detail).toBeVisible();
      await expect(detail).toHaveAttribute('aria-modal', 'true');
      await expect(page.getByTestId('detail-view-close')).toBeFocused();
      for (let i = 0; i < 8; i += 1) {
        await page.keyboard.press('Tab');
        expect(await focusInside(detail), `Tab ${i + 1}`).toBe(true);
      }
      for (let i = 0; i < 3; i += 1) {
        await page.keyboard.press('Shift+Tab');
        expect(await focusInside(detail), `Shift+Tab ${i + 1}`).toBe(true);
      }
      await page.keyboard.press('Escape');
      await expect(detail).toHaveCount(0);
      await expect(bubble).toBeFocused();
      // Its Close button gives focus back as well.
      await page.keyboard.press('Enter');
      await expect(detail).toBeVisible();
      await page.getByTestId('detail-view-close').click();
      await expect(detail).toHaveCount(0);
      await expect(bubble).toBeFocused();
      // The elevation view is this same view (plan/PlanViews.tsx PlanView): the seeded plan has no elevation, so
      // its dialog is checked as drawn in src/field-pack/ezd-2123-dialogs.test.tsx.
    },
  );

  // Review finding: a press on another pin, or on the Layers button, is that control's own and not "a tap outside".
  // Run on the phone (WebKit, a real finger tap) and on the desktop (Chromium, where a press also moves focus).
  test(
    'AC-EZD-2123-2 with a photo pin sheet open a tap on another pin shows that pin; the Layers button closes its own sheet',
    { tag: ['@phone', '@desktop'] },
    async ({ page, signInAs }, info) => {
      const { project, crew } = await twoPinSetup();
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await expect(plan(page)).toBeVisible();
      const press = (at: Locator) => (info.project.name === 'phone' ? at.tap() : at.click());
      const pinA = page.locator('[data-testid="photo-pin"][data-x="30"]');
      const pinB = page.locator('[data-testid="photo-pin"][data-x="120"]');
      const sheet = page.getByTestId('photo-pin-sheet');
      const note = page.getByTestId('photo-pin-note');
      await press(pinA);
      await expect(sheet).toBeVisible();
      await expect(note).toHaveText('Outlet behind the fridge');
      await press(pinB);
      await expect(note).toHaveText('Vent above the range');
      await expect(sheet).toBeVisible();
      await press(pinA);
      await expect(note).toHaveText('Outlet behind the fridge');
      await expect(sheet).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(sheet).toHaveCount(0);

      const layersButton = page.getByTestId('layers-button');
      const layers = page.getByTestId('layers-sheet');
      await press(layersButton);
      await expect(layers).toBeVisible();
      await press(layersButton);
      await expect(layers).toHaveCount(0);
      await expect(layersButton).toHaveAttribute('aria-expanded', 'false');
    },
  );

  test(
    'AC-EZD-2123-1, -2, -4 offline: the Layers, photo pin and stale actions sheets open, take focus, close on Escape and on a tap outside',
    { tag: ['@phone'] },
    async ({ page, signInAs, network }) => {
      test.setTimeout(150_000);
      const { tenant, project, crew } = await pinSetup();
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await expect(plan(page)).toBeVisible();
      // The first load stores the pack, its page and, behind it, the page's tap-loaded parts with the dialog code.
      await expect(page.getByTestId('offline-icon')).toHaveAttribute('data-state', 'cached', { timeout: 30_000 });
      await expect.poll(() => partsCached(page), { timeout: 30_000 }).toBe(true);

      await network.set(page, 'off');
      await page.reload();
      await expect(plan(page)).toBeVisible();

      // Neither sheet was opened while the phone was online.
      const layersButton = page.getByTestId('layers-button');
      await focusInEscapeBack(page, layersButton, page.getByTestId('layers-sheet'), page.getByTestId('layers-close'));

      const pin = page.getByTestId('photo-pin');
      await expect(pin).toHaveCount(1);
      const pinSheet = page.getByTestId('photo-pin-sheet');
      await focusInEscapeBack(page, pin, pinSheet, page.getByTestId('photo-pin-close'));
      await pin.focus();
      await page.keyboard.press('Enter');
      await expect(pinSheet).toBeVisible();
      await expect(page.getByTestId('photo-pin-note')).toHaveText('Outlet behind the fridge');
      await expect(pinSheet).not.toHaveAttribute('aria-modal');
      await tapOutside(page);
      await expect(pinSheet).toHaveCount(0);
      await expect(page.getByTestId('lazy-part-failed')).toHaveCount(0);

      // A task checked offline on Version 2; the office issues Version 3; on reconnect the sheet comes up.
      await page.getByRole('tab', { name: /Tasks/ }).click();
      await expect(pack(page)).toHaveAttribute('data-tab', 'tasks');
      const box = page.getByRole('checkbox', { name: 'Mark done: Task 1' });
      await box.click();
      await expect(box).toBeChecked();
      // The new version replaces the task rows, so focus waits on the Tasks tab, which stays.
      const tasksTab = page.getByRole('tab', { name: /Tasks/ });
      await tasksTab.focus();
      await seedFieldPack(harnessSql(), {
        tenantId: tenant,
        projectId: project,
        rooms: ['Kitchen'],
        versionNo: 3,
      });
      await network.set(page, 'on');
      const stale = page.getByTestId('stale-actions-sheet');
      await expect(stale).toBeVisible({ timeout: 30_000 });
      await expect(stale.getByRole('heading')).toHaveText('Made on an older version');
      await expect(page.getByTestId('stale-actions-close')).toBeFocused();
      await expect(stale).not.toHaveAttribute('aria-modal');
      await page.keyboard.press('Escape');
      await expect(stale).toHaveCount(0);
      // Focus is back where it was when the sheet came up.
      await expect(tasksTab).toBeFocused();

      // With no signal the phone still holds the flagged action, and its sheet opens from the stored copy.
      await network.set(page, 'off');
      await page.reload();
      await expect(stale).toBeVisible({ timeout: 30_000 });
      await expect(page.getByTestId('stale-action')).toHaveCount(1);
      await expect(page.getByTestId('stale-actions-close')).toBeFocused();
      await expect(page.getByTestId('lazy-part-failed')).toHaveCount(0);
      // A tap outside closes it, and the tab bar it covered is usable.
      await tapOutside(page);
      await expect(stale).toHaveCount(0);
      await page.getByRole('tab', { name: /Tasks/ }).click();
      await expect(pack(page)).toHaveAttribute('data-tab', 'tasks');
      await network.set(page, 'on');
    },
  );

  // EZD-2162 (AC-EZD-2162-2 "a tap anywhere outside the sheet closes it; a browser test on the phone project covers a
  // tap outside near the screen edge"). iOS Safari (and the Linux WebKit of the GitHub runner) sends no click after a
  // tap on something that is not a control, so each tap here lands on plain page: the plan's left edge, the plan's
  // right edge under the Layers button, and the Elevations heading. Each point is read from the app's own layout.
  test(
    'AC-EZD-2162-2 a tap outside near the screen edge, on plain page, closes the Layers and photo pin sheets',
    { tag: ['@phone'] },
    async ({ page, signInAs }) => {
      const { project, crew } = await twoPinSetup();
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await expect(plan(page)).toBeVisible();
      const width = page.viewportSize()!.width;
      const canvas = (await page.getByTestId('field-plan-canvas').boundingBox())!;
      const layersButton = page.getByTestId('layers-button');
      const button = (await layersButton.boundingBox())!;
      // 2 px in from each screen edge, on the plan and clear of the Layers button above.
      const leftEdge = { x: 2, y: button.y + button.height + 40 };
      const rightEdge = { x: width - 2, y: button.y + button.height + 40 };
      for (const at of [leftEdge, rightEdge]) {
        expect(at.y).toBeLessThan(canvas.y + canvas.height);
        expect(canvas.x).toBeLessThanOrEqual(at.x);
        expect(at.x).toBeLessThan(canvas.x + canvas.width);
      }

      const layers = page.getByTestId('layers-sheet');
      for (const at of [leftEdge, rightEdge]) {
        await layersButton.tap();
        await expect(layers).toBeVisible();
        await page.touchscreen.tap(at.x, at.y);
        await expect(layers).toHaveCount(0);
        await expect(layersButton).toHaveAttribute('aria-expanded', 'false');
      }

      const pin = page.locator('[data-testid="photo-pin"][data-x="30"]');
      const sheet = page.getByTestId('photo-pin-sheet');
      for (const at of [leftEdge, rightEdge]) {
        await pin.tap();
        await expect(sheet).toBeVisible();
        await page.touchscreen.tap(at.x, at.y);
        await expect(sheet).toHaveCount(0);
      }
      // A heading is not a control either.
      await pin.tap();
      await expect(sheet).toBeVisible();
      await page.getByRole('heading', { name: 'Elevations' }).tap();
      await expect(sheet).toHaveCount(0);
      // The tab bar the sheet covered is usable.
      await page.getByRole('tab', { name: /Tasks/ }).tap();
      await expect(pack(page)).toHaveAttribute('data-tab', 'tasks');
    },
  );
});
