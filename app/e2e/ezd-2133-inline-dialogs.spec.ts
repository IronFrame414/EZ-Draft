// EZD-2133 (AC-EZD-2133-1, -2, -3; a11y audit 2026-12-11 A16; spec 11 Accessibility): the render finish picker, the
// extra-cost confirm, Save view, Place preview and New detail, in a real browser. Opening each moves focus into it,
// Escape closes it, and focus goes back to the control that opened it: the tapped preview layer for the finish
// picker, Generate for the confirm (Escape is its Cancel: no render request follows), Save view, Place on sheet and
// + New detail. Tab and Shift+Tab stay inside the confirm, Place preview and New detail. Untagged, so desktop
// 1600 x 1000 in Chromium. Every test makes its own company (never tenant 1). The render seeds are copies of
// render-generate.spec.ts, the 3D ones of saved-views.spec.ts and the detail ones of detail-place-on-sheet.spec.ts.
// The confirm is reached as the server reaches it for an extra render (409 render_extra_confirm, EZD-1714), answered
// by a route stub so no company billing has to be seeded; nothing live is called (CLAUDE.md rule 5).
// AC-EZD-2133-4 (the gate passes): the gate's e2e step runs this file, and with it the Render setup, 3D and detail
// specs that AC-EZD-2133-3 says pass unchanged; its test step runs src/a11y/ezd-2133.test.tsx.
import type { Locator, Page } from '@playwright/test';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { appOriginHeaders } from '../test-harness/e2e/same-origin';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';
import { open3dTab } from './helpers/scene-3d';

const HEIC = 'e2e/fixtures/assistant/photo.heic';

const tid = (page: Page, id: string): Locator => page.getByTestId(id);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });

// True when the page's focus is inside `loc` (or on it).
const focusInside = (loc: Locator) => loc.evaluate((el) => el.contains(document.activeElement));
const expectFocusInside = (loc: Locator) => expect.poll(() => focusInside(loc)).toBe(true);

// Tab and Shift+Tab, more times than the dialog has stops: focus is inside after every press.
async function expectTabStaysInside(page: Page, dialog: Locator, presses: number) {
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let i = 0; i < presses; i++) {
      await page.keyboard.press(key);
      expect(await focusInside(dialog), `${key} press ${i + 1}`).toBe(true);
    }
  }
}

async function renderCompany() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const sql = harnessSql();
  await sql`insert into public.render_tier_model (tenant_id, tier, provider, model_id, output_size, cost_usd_per_render)
    values (${tenant}::uuid, 'fast', 'stub', 'stub-image', '1k', 0.03),
           (${tenant}::uuid, 'standard', 'stub', 'stub-image', '1k', 0.06),
           (${tenant}::uuid, 'photoreal', 'stub', 'stub-image', '1k', 0.14)`;
  await sql`insert into public.catalog_item (tenant_id, category, name)
    values (${tenant}::uuid, 'paint', 'Agreeable Gray')`;
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, [
    'view_projects',
    'run_fast_renders',
    'run_standard_renders',
    'run_photoreal_renders',
  ] as never);
  return { projectId: ids.P1, email: m.email };
}

async function openRenderWithPhoto(page: Page, projectId: string) {
  // EZD-3147: the AI path (Angle, Style, site photos), kept for its tests behind render=ai.
  await page.goto(`/projects/${projectId}?render=ai`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
  await tab(page, 'Render').click();
  await expect(tid(page, 'render-angle-panel')).toBeVisible({ timeout: 30_000 });
  await tid(page, 'render-photo-input').setInputFiles(HEIC);
  const before = tid(page, 'render-before');
  await expect(before).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(() => before.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth), {
      timeout: 15_000,
    })
    .toBeGreaterThan(0);
  await expect(tid(page, 'render-style-panel')).toBeVisible({ timeout: 15_000 });
}

type SavedDetail = { data: { shapes: unknown[]; placement: unknown } };
async function savedDetail(projectId: string): Promise<SavedDetail['data'] | null> {
  const { data, error } = await adminDb()
    .from('model_object')
    .select('data')
    .eq('project_id', projectId)
    .eq('type', 'detail')
    .eq('deleted', false);
  if (error) throw new Error(`model_object read failed: ${error.code}`);
  return (data as SavedDetail[])[0]?.data ?? null;
}

async function detailMember() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model'] as never);
  return { projectId: ids.P1, email: user.email };
}

test.describe('EZD-2133 dialogs on the shared inline dialog', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2133-1 the render finish picker takes focus, closes on Escape and gives focus back to the preview', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const c = await renderCompany();
    await signInAs(c.email);
    await openRenderWithPhoto(page, c.projectId);

    await tid(page, 'render-direct-tap-tool').click();
    const layer = tid(page, 'render-direct-layer');
    // A quarter across the photo and two fifths down, where render-generate.spec.ts taps.
    const at = await tid(page, 'render-before').evaluate((img: HTMLImageElement) => {
      const r = img.getBoundingClientRect();
      const s = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
      return {
        x: r.left + (r.width - img.naturalWidth * s) / 2 + 0.25 * img.naturalWidth * s,
        y: r.top + (r.height - img.naturalHeight * s) / 2 + 0.4 * img.naturalHeight * s,
      };
    });
    await page.mouse.click(at.x, at.y);
    const picker = tid(page, 'render-finish-picker');
    await expect(picker).toBeVisible();
    await expect(picker).toHaveAttribute('data-inline-dialog', '');
    await expect(picker).toHaveAccessibleName('Finish for surface 1');
    await expectFocusInside(picker);
    await expect(tid(page, 'render-tap-mark')).toHaveCount(1);

    // Escape is the picker's Cancel: the tap with no finish is removed.
    await page.keyboard.press('Escape');
    await expect(picker).toHaveCount(0);
    await expect(tid(page, 'render-tap-mark')).toHaveCount(0);
    await expect(layer).toBeFocused();
    // Only the picker closed: the Render screen and its tool are as they were.
    await expect(layer).toHaveAttribute('data-tool', 'tap');
  });

  test('AC-EZD-2133-1, -2 the extra-cost confirm takes focus, keeps Tab inside, and Escape cancels, spends nothing and gives focus back to Generate', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const c = await renderCompany();
    await signInAs(c.email);
    await openRenderWithPhoto(page, c.projectId);

    // An extra render: the server refuses the press until it is confirmed (EZD-1714).
    const posts: { confirmExtra?: boolean }[] = [];
    await page.route('**/api/projects/*/renders', async (route) => {
      if (route.request().method() !== 'POST') return route.continue();
      posts.push(route.request().postDataJSON() as { confirmExtra?: boolean });
      await route.fulfill({
        status: 409,
        contentType: 'application/json',
        body: JSON.stringify({ error: { code: 'render_extra_confirm' }, extraUsd: 5 }),
      });
    });

    const generate = tid(page, 'render-generate');
    await expect(generate).toBeEnabled();
    await generate.focus();
    await page.keyboard.press('Enter');
    const confirm = tid(page, 'render-extra');
    await expect(confirm).toBeVisible();
    await expect(confirm).toHaveAttribute('role', 'alertdialog');
    await expect(confirm).toHaveAttribute('data-inline-dialog', '');
    await expect(tid(page, 'render-extra-text')).toHaveText(
      'This render is extra: $5.00 on your next bill',
    );
    await expectFocusInside(confirm);
    // Two stops (Generate, Cancel): five presses each way go round more than twice.
    await expectTabStaysInside(page, confirm, 5);

    const sent = posts.length;
    await page.keyboard.press('Escape');
    await expect(confirm).toHaveCount(0);
    await expect(generate).toBeVisible();
    await expect(generate).toBeFocused();
    // Escape is Cancel: no request followed it, and none was ever sent as confirmed.
    await expect(tid(page, 'render-generate-queued')).toHaveCount(0);
    expect(posts.length).toBe(sent);
    expect(posts.some((p) => p.confirmExtra === true)).toBe(false);
    const rows = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from public.render where project_id = ${c.projectId}::uuid`;
    expect(rows[0]!.n).toBe(0);
  });

  test('AC-EZD-2133-1 Save view takes focus, closes on Escape and gives focus back to Save view', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [
      'view_projects',
      'edit_model',
      'settings_system_status',
    ]);
    await signInAs(m.email);
    const made = await page.request.post('/api/benchmark/project', { headers: appOriginHeaders() });
    expect([200, 201]).toContain(made.status());
    const projectId = ((await made.json()) as { project: { id: string } }).project.id;
    await page.goto(`/projects/${projectId}`);
    await expectEditorReady(page);
    await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
      timeout: 30_000,
    });
    await open3dTab(page);
    await expect(tid(page, 'scene-3d-surface')).toBeVisible();
    await expect(tid(page, 'scene-3d-views')).not.toHaveAttribute('aria-busy', 'true');

    const save = tid(page, 'scene-3d-save-view');
    await save.focus();
    await page.keyboard.press('Enter');
    const prompt = tid(page, 'scene-3d-save-view-prompt');
    await expect(prompt).toBeVisible();
    await expect(prompt).toHaveAttribute('data-inline-dialog', '');
    await expect(prompt).toHaveAccessibleName('Save view');
    await expect(tid(page, 'scene-3d-save-view-name')).toBeFocused();

    await page.keyboard.press('Escape');
    await expect(prompt).toHaveCount(0);
    await expect(save).toBeFocused();
    // Only the prompt closed: the 3D view is still shown and nothing was saved.
    await expect(tid(page, 'scene-3d-surface')).toBeVisible();
    await expect(tid(page, 'scene-3d-views-empty')).toHaveText('No saved views yet');

    // Cancel gives focus back the same way.
    await save.click();
    await expect(prompt).toBeVisible();
    await prompt.getByRole('button', { name: 'Cancel' }).click();
    await expect(prompt).toHaveCount(0);
    await expect(save).toBeFocused();
  });

  test('AC-EZD-2133-1, -2 New detail and Place preview take focus, keep Tab inside, close on Escape and give focus back', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const c = await detailMember();
    await signInAs(c.email);
    await page.goto(`/projects/${c.projectId}/details/new`);

    // New detail, from + New detail.
    const opener = tid(page, 'detail-empty').getByRole('button', { name: '+ New detail' });
    await opener.click();
    const create = page.getByRole('dialog', { name: 'New detail' });
    await expect(create).toBeVisible();
    await expect(create).toHaveAttribute('data-inline-dialog', '');
    await expect(tid(page, 'new-detail-title')).toBeFocused();
    await expectTabStaysInside(page, create, 14);
    await page.keyboard.press('Escape');
    await expect(create).toHaveCount(0);
    await expect(opener).toBeFocused();

    // A detail with one rectangle, as detail-place-on-sheet.spec.ts makes it.
    await opener.click();
    await tid(page, 'new-detail-title').fill('Floating shelf profile');
    await create.getByRole('button', { name: 'Create' }).click();
    const drawing = tid(page, 'detail-drawing');
    await expect(drawing).toBeVisible();
    await page
      .getByRole('toolbar', { name: 'Detail tools' })
      .getByRole('button', { name: 'Rectangle', exact: true })
      .click();
    await drawing.click({ position: { x: 200, y: 150 } });
    await page.keyboard.type('10');
    await page.keyboard.press('Tab');
    await page.keyboard.type('1 3/4');
    await page.keyboard.press('Enter');
    await expect
      .poll(async () => (await savedDetail(c.projectId))?.shapes.length ?? 0, { timeout: 15_000 })
      .toBe(1);
    await page.keyboard.press('Escape');

    // Place preview, from Place on sheet.
    const place = tid(page, 'detail-place-on-sheet');
    await place.focus();
    await page.keyboard.press('Enter');
    const preview = tid(page, 'place-preview');
    await expect(preview).toBeVisible();
    await expect(preview).toHaveAttribute('data-inline-dialog', '');
    await expect(preview).toHaveAccessibleName('Print preview');
    await expect(tid(page, 'place-preview-place')).toBeFocused();
    await expectTabStaysInside(page, preview, 12);
    await page.keyboard.press('Escape');
    await expect(preview).toHaveCount(0);
    await expect(place).toBeFocused();
    // Only the preview closed: the detail is still open and nothing was placed.
    await expect(drawing).toBeVisible();
    expect((await savedDetail(c.projectId))?.placement).toBeNull();
  });
});
