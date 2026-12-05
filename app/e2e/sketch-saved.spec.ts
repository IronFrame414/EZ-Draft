// EZD-2037 (Q-0916 "916 A"; S03 Sketch "Freehand pen on a markup layer"; AC-EZD-2037-1 "after a reload, and on another
// member's screen, it is drawn where it was"; AC-EZD-2037-2; AC-EZD-2037-3 "a member who may only view sees saved
// sketches and cannot add or delete them"; vault/build/assumptions/EZD-2037.md).
// Untagged, so desktop 1600 x 1000. Fixture S in its own company.
// - An editor (Edit model, Add markup; takes the free lock at open) draws one Sketch stroke. It is saved as a markup
//   row (target plan, kind sketch, the open floor). After a reload, at the same view, the stroke is drawn with the same
//   path. A tap selects it, Delete removes its row and Ctrl+Z brings it back.
// - A member who may only view opens the project at the same view and sees the stroke where it was; their rail has no
//   Sketch.
// The permission and lock rules themselves are proven against the database in
// app/src/server/markup/plan-sketch.db.test.ts and through the route in sketch-route.test.ts.
import type { Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';

type Win = {
  __ezdraftPlan: {
    handle: {
      setView(v: { x: number; y: number; ppi: number }): void;
      modelToScreen(p: { x: number; y: number }): { x: number; y: number };
    };
  };
};

const id = (page: Page, testId: string) => page.getByTestId(testId);
const tool = (page: Page, which: string) => page.locator(`[data-rail-tool="${which}"]`);

// Model (0, 0) at region px (200, 700), 8/3 px per inch.
const VIEW = { x: -75, y: 262.5, ppi: 8 / 3 };

async function openAtView(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expect(id(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', {
    timeout: 30_000,
  });
  await page.evaluate((v) => (window as unknown as Win).__ezdraftPlan.handle.setView(v), VIEW);
}

async function pageAt(page: Page, x: number, y: number) {
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const p = await page.evaluate(
    (m) => (window as unknown as Win).__ezdraftPlan.handle.modelToScreen(m),
    { x, y },
  );
  return { x: box.x + p.x, y: box.y + p.y };
}

const sketchRows = (projectId: string) =>
  harnessSql()<{ id: string; target: string; target_id: string; kind: string }[]>`
    select id, target, target_id, kind from public.markup
    where project_id = ${projectId}::uuid and kind = 'sketch' order by created_at`;

test.describe('EZD-2037 Sketch strokes are saved with the project', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2037-1 a stroke is drawn where it was after a reload and for a viewer; delete and undo', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const project = ids.P1;
    const editor = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, editor.membershipId, [
      'view_projects',
      'edit_model',
      'add_markup',
    ]);
    const viewer = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, viewer.membershipId, ['view_projects']);
    const [floor] = await harnessSql()<{ object_id: string }[]>`
      select object_id from public.model_object
      where project_id = ${project}::uuid and type = 'floor' and not deleted
      order by (data ->> 'order')::int limit 1`;

    await signInAs(editor.email);
    await openAtView(page, project);
    await expect(tool(page, 'sketch')).toBeEnabled({ timeout: 15_000 });
    await page.keyboard.press('s');
    await expect(tool(page, 'sketch')).toHaveAttribute('aria-pressed', 'true');

    // A freehand stroke from (100, 150) to (196, 174) inches, in the middle of the canvas.
    const saved = page.waitForResponse(
      (r) => r.request().method() === 'POST' && /\/markups$/.test(new URL(r.url()).pathname),
    );
    const start = await pageAt(page, 100, 150);
    await page.mouse.move(start.x, start.y);
    await page.mouse.down();
    for (let i = 1; i <= 32; i++) {
      const p = await pageAt(page, 100 + i * 3, 150 + i * 0.75);
      await page.mouse.move(p.x, p.y);
    }
    await page.mouse.up();
    expect((await saved).status()).toBe(201);
    await expect.poll(async () => (await sketchRows(project)).length).toBe(1);
    // Once saved the stroke is drawn as stored (to 1/100 inch).
    const strokes = id(page, 'sketch-strokes');
    await expect(strokes).toBeVisible();
    const drawn = await strokes.getAttribute('d');
    expect(drawn).toBeTruthy();
    const rows = await sketchRows(project);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ target: 'plan', target_id: floor.object_id, kind: 'sketch' });

    // After a reload, at the same view, it is drawn where it was.
    await openAtView(page, project);
    const mid = await pageAt(page, 300, 50);
    await page.mouse.move(mid.x, mid.y);
    await expect(strokes).toBeVisible({ timeout: 15_000 });
    await expect(strokes).toHaveAttribute('d', drawn!);

    // A tap selects it, Delete removes its row, Ctrl+Z brings it back.
    await expect(tool(page, 'sketch')).toBeEnabled({ timeout: 15_000 });
    await page.keyboard.press('s');
    await expect(tool(page, 'sketch')).toHaveAttribute('aria-pressed', 'true');
    const on = await pageAt(page, 148, 162);
    await page.mouse.click(on.x, on.y);
    await expect(id(page, 'sketch-selected')).toBeVisible();
    const removed = page.waitForResponse((r) => r.request().method() === 'DELETE');
    await page.keyboard.press('Delete');
    expect((await removed).status()).toBe(200);
    await expect(strokes).toBeHidden();
    await expect.poll(async () => (await sketchRows(project)).length).toBe(0);
    const back = page.waitForResponse(
      (r) => r.request().method() === 'POST' && /\/markups$/.test(new URL(r.url()).pathname),
    );
    await page.keyboard.press('Control+z');
    expect((await back).status()).toBe(201);
    await expect(strokes).toBeVisible();
    await expect.poll(async () => (await sketchRows(project)).length).toBe(1);
    await expect(strokes).toHaveAttribute('d', drawn!);

    // A member who may only view sees it where it was.
    await signInAs(viewer.email);
    await openAtView(page, project);
    await page.mouse.move(mid.x, mid.y);
    await expect(strokes).toBeVisible({ timeout: 15_000 });
    await expect(strokes).toHaveAttribute('d', drawn!);
    // Sketch is not on a viewer's rail, so they cannot add or delete one.
    await expect(tool(page, 'sketch')).toHaveCount(0);
  });
});
