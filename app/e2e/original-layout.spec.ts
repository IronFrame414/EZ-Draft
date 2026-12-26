// EZD-3038b (AC-EZD-3038b-1, -2; decision row 2, Josh 2026-12-19: "We need a clear way to set the original layout ...
// Then any changes can be made"). Desktop 1600 x 1000, untagged. Every test makes its own company (never tenant 1) with
// fixture S and its own member, as phase-view.spec.ts. The canvas is read and driven through the `__ezdraftPlan` and
// `__ezdraftEditor` test hooks. Wording from vault/build/assumptions/EZD-3038b.md. No import.meta or __dirname (L-017).
import { CURRENT_SCHEMA_VERSION, createWallData, type Point } from '@ezdraft/geometry';
import type { Locator, Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

async function fixtureS(permissions: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, permissions as never);
  return { ids, user };
}

type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: { handle: { setView(v: View): void; modelToScreen(p: Point): Point } };
  __ezdraftEditor: {
    objects(): Obj[];
    edit(changes: Array<{ id: string; value: unknown }>): string[];
  };
};

const id = (page: Page, testId: string): Locator => page.getByTestId(testId);
const item = (page: Page) => id(page, 'status-original-layout');
const stateText = (page: Page) => id(page, 'status-original-layout-state');
const saved = (page: Page) =>
  expect(id(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });

async function openReady(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(id(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
  await page.evaluate(() =>
    (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -48, y: 144, ppi: 8 / 3 }),
  );
}

const objects = (page: Page): Promise<Obj[]> =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftEditor.objects());
const walls = async (page: Page) => (await objects(page)).filter((o) => o.type === 'wall');
const statusOf = async (page: Page, oid: string) =>
  ((await objects(page)).find((o) => o.id === oid)?.data as { status?: string } | undefined)?.status;

async function clickAt(page: Page, x: number, y: number) {
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (p) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(p),
    { x, y },
  );
  await page.mouse.click(box.x + s.x, box.y + s.y);
}

// Draws a free wall (0,y)->(96,y) with the Wall tool; returns its id.
async function drawWall(page: Page, y: number): Promise<string> {
  const before = new Set((await walls(page)).map((w) => w.id));
  await page.keyboard.press('w');
  await clickAt(page, 0, y);
  await clickAt(page, 96, y);
  await page.keyboard.press('Escape');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await walls(page)).length).toBe(before.size + 1);
  return (await walls(page)).find((w) => !before.has(w.id))!.id;
}

// One existing wall (0,y)->(144,y), body below the line, through the editor's own edit.
async function seedExistingWall(page: Page, y: number): Promise<string> {
  const level = await page.evaluate(
    () =>
      (window as unknown as Window2).__ezdraftEditor.objects().find((o) => o.type === 'floor')!.id,
  );
  const made = createWallData({
    start: { x: 0, y },
    end: { x: 144, y },
    level,
    thicknessSide: 'right',
    status: 'existing',
  });
  if (!made.ok) throw new Error('wall data');
  const wid = crypto.randomUUID();
  await page.evaluate(
    (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
    [{ id: wid, value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data } }],
  );
  return wid;
}

async function answer(page: Page, button: string, action: 'set' | 'reopen') {
  const res = page.waitForResponse(
    (r) => r.url().includes('/original-layout') && r.request().method() === 'POST',
  );
  await page.getByRole('alertdialog').getByRole('button', { name: button, exact: true }).click();
  const r = await res;
  expect(r.status()).toBe(200);
  expect(r.request().postData()).toBe(JSON.stringify({ action }));
}

test.describe('EZD-3038b Original layout step', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('EZD-3038b E1 set, draw new, delete marks demo, reload keeps it, reopen draws existing', async ({
    page,
    signInAs,
  }) => {
    const { ids, user } = await fixtureS(['view_projects', 'edit_model']);
    await signInAs(user.email);
    await openReady(page, ids.P1);

    // AC-2: before it is set, the item reads Not set with a Set original layout button.
    await expect(item(page)).toHaveAttribute('data-state', 'none');
    await expect(item(page)).toContainText('Original layout');
    await expect(stateText(page)).toHaveText('Not set');
    const setButton = item(page).getByRole('button', { name: 'Set original layout' });
    await expect(setButton).toBeVisible();
    await expect(item(page).getByRole('button')).toHaveCount(1);

    // AC-1: drawn before it is set, a wall is existing.
    const before = await drawWall(page, 96);
    expect(await statusOf(page, before)).toBe('existing');
    const old = await seedExistingWall(page, 0);
    await saved(page);

    // Set: the confirm asks first; Cancel leaves it not set.
    await setButton.click();
    await expect(page.getByRole('alertdialog')).toContainText('Set the original layout?');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(stateText(page)).toHaveText('Not set');
    await setButton.click();
    await answer(page, 'Set original layout', 'set');

    // AC-2: set, with a Reopen button.
    await expect(item(page)).toHaveAttribute('data-state', 'set');
    await expect(stateText(page)).toHaveText('Set');
    await expect(item(page).getByRole('button', { name: 'Reopen' })).toBeVisible();
    await expect(item(page).getByRole('button')).toHaveCount(1);

    // AC-1: after it is set the next wall is new, and deleting an existing wall marks it demo.
    const after = await drawWall(page, 48);
    expect(await statusOf(page, after)).toBe('new');
    await clickAt(page, 72, -2.25);
    await expect(id(page, 'inspector-status')).toHaveValue('existing');
    await page.keyboard.press('Delete');
    await expect.poll(() => statusOf(page, old)).toBe('demo');
    expect((await walls(page)).some((w) => w.id === old)).toBe(true);
    await saved(page);

    // AC-2: the state survives a reload, and so do the statuses.
    await page.reload();
    await openReady(page, ids.P1);
    await expect(item(page)).toHaveAttribute('data-state', 'set');
    await expect(stateText(page)).toHaveText('Set');
    expect(await statusOf(page, old)).toBe('demo');
    expect(await statusOf(page, after)).toBe('new');

    // Reopen: while reopened the next wall is existing again.
    await item(page).getByRole('button', { name: 'Reopen' }).click();
    await expect(page.getByRole('alertdialog')).toContainText('Reopen the original layout?');
    await answer(page, 'Reopen', 'reopen');
    await expect(item(page)).toHaveAttribute('data-state', 'reopened');
    await expect(stateText(page)).toHaveText('Reopened');
    await expect(item(page).getByRole('button', { name: 'Set original layout' })).toBeVisible();
    const fixed = await drawWall(page, -96);
    expect(await statusOf(page, fixed)).toBe('existing');
    await saved(page);

    await page.reload();
    await openReady(page, ids.P1);
    await expect(item(page)).toHaveAttribute('data-state', 'reopened');
  });

  test('EZD-3038b E2 a view-only user sees the state and no button', async ({ page, signInAs }) => {
    const { ids, user } = await fixtureS(['view_projects']);
    await signInAs(user.email);
    await openReady(page, ids.P1);
    await expect(stateText(page)).toHaveText('Not set');
    await expect(item(page).getByRole('button')).toHaveCount(0);
  });
});
