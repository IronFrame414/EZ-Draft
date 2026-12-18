// EZD-2193 (11 Non-functional requirements "44 px minimum on touch"; flaky-test audit 2026-12-17 T8): the plan's Edit
// menu is fitted to the screen whenever its height changes, for every pointer type, so no row ever falls below the
// bottom edge. The rows are made taller after the menu is first drawn (as when its stylesheet or font arrives late) and
// Set status is opened; every row must stay inside the screen with the menu's 8 px margin.
// AC-EZD-2193-2: the user-visible fault (rows below the bottom edge) is fixed; both tests below fail on the old menu.
// AC-EZD-2193-5 ("The gate passes"): the gate's e2e stage (`node scripts/check.mjs`) runs this file with the rest.
import {
  CURRENT_SCHEMA_VERSION,
  createOpeningData,
  createWallData,
  type Point,
  type WallObject,
} from '@ezdraft/geometry';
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

const EDITOR = ['view_projects', 'edit_model'];
const EDGE = 8;

type View = { x: number; y: number; ppi: number };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Window2 = {
  __ezdraftPlan: { handle: { setView(v: View): void; modelToScreen(p: Point): Point } };
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
};

const tid = (page: Page, testId: string): Locator => page.getByTestId(testId);

async function openWithDoor(page: Page, projectId: string): Promise<Point> {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
  const level = await page.evaluate(() => {
    const f = (window as unknown as Window2).__ezdraftEditor
      .objects()
      .find((o) => o.type === 'floor');
    if (!f) throw new Error('no floor');
    return f.id;
  });
  const made = createWallData({ start: { x: 0, y: 0 }, end: { x: 144, y: 0 }, level });
  if (!made.ok) throw new Error('wall data');
  const wall: WallObject = { id: crypto.randomUUID(), type: 'wall', data: made.data };
  const v = (type: string, data: unknown) => ({
    type,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data,
  });
  const done = await page.evaluate(
    (c) => (window as unknown as Window2).__ezdraftEditor.edit(c),
    [
      { id: wall.id, value: v('wall', wall.data) },
      {
        id: crypto.randomUUID(),
        value: v(
          'opening',
          createOpeningData({ kind: 'door', host: wall, center: { x: 72, y: 0 } }),
        ),
      },
    ],
  );
  expect(done.length).toBeGreaterThan(0);
  await expect(tid(page, 'save-state')).toHaveText('Saved just now', { timeout: 15_000 });
  // The plan view of edit-menu.spec.ts: model (0,0) at region px (128, 384).
  await page.evaluate(() =>
    (window as unknown as Window2).__ezdraftPlan.handle.setView({ x: -48, y: 144, ppi: 8 / 3 }),
  );
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const s = await page.evaluate(
    (p) => (window as unknown as Window2).__ezdraftPlan.handle.modelToScreen(p),
    { x: 72, y: 0 },
  );
  return { x: box.x + s.x, y: box.y + s.y };
}

// Every row of the menu is inside the screen, 8 px clear of the top and bottom edges, with no row scrolled away.
async function expectRowsOnScreen(page: Page, menu: Locator, rows: number) {
  const height = page.viewportSize()!.height;
  await expect(menu.getByRole('menuitem')).toHaveCount(rows);
  const place = () =>
    menu.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const items = Array.from(el.querySelectorAll('[role="menuitem"]'));
      return {
        top: r.top,
        bottom: r.bottom,
        lastBottom: items.at(-1)!.getBoundingClientRect().bottom,
        scrolls: el.scrollHeight > el.clientHeight,
      };
    });
  await expect
    .poll(async () => {
      const p = await place();
      return (
        p.top >= EDGE && p.bottom <= height - EDGE && p.lastBottom <= height - EDGE && !p.scrolls
      );
    })
    .toBe(true);
}

async function growRowsAfterFirstDraw(page: Page, menu: Locator, px: number) {
  await expect(menu).toBeVisible();
  await page.addStyleTag({
    content: `[data-testid="context-menu"] [role="menuitem"] { min-height: ${px}px; }`,
  });
  await expect
    .poll(() =>
      menu
        .getByRole('menuitem')
        .first()
        .evaluate((el) => el.getBoundingClientRect().height),
    )
    .toBe(px);
}

test.describe('EZD-2193 the Edit menu is fitted whenever its height changes', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  async function signedIn(signInAs: (email: string) => Promise<unknown>) {
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, EDITOR as never);
    await signInAs(user.email);
    return ids;
  }

  test(
    'EZD-2193 iPad: rows that grow after the first draw and the open Set status all stay on the screen @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      const ids = await signedIn(signInAs);
      const door = await openWithDoor(page, ids.P1);
      await page.mouse.click(door.x, door.y, { button: 'right' });
      const menu = tid(page, 'context-menu');
      // Copy, Paste, Duplicate, Mirror, Align, Group, Save as group, Set status, Delete.
      await expectRowsOnScreen(page, menu, 9);
      await growRowsAfterFirstDraw(page, menu, 60);
      await expectRowsOnScreen(page, menu, 9);
      await tid(page, 'menu-status').click();
      await expect(tid(page, 'menu-status')).toHaveAttribute('aria-expanded', 'true');
      await expectRowsOnScreen(page, menu, 12);
    },
  );

  test('EZD-2193 desktop: rows that grow after the first draw and the open Set status all stay on the screen', async ({
    page,
    signInAs,
  }) => {
    const ids = await signedIn(signInAs);
    const door = await openWithDoor(page, ids.P1);
    await page.mouse.click(door.x, door.y, { button: 'right' });
    const menu = tid(page, 'context-menu');
    await expectRowsOnScreen(page, menu, 9);
    await growRowsAfterFirstDraw(page, menu, 64);
    await expectRowsOnScreen(page, menu, 9);
    await tid(page, 'menu-status').click();
    await expect(tid(page, 'menu-status')).toHaveAttribute('aria-expanded', 'true');
    await expectRowsOnScreen(page, menu, 12);
  });
});
