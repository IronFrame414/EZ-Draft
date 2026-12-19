// EZD-2185 (AC-EZD-2185-2 "Browser tests make markup offline and see it saved after reconnecting"; AC-EZD-2185-1;
// S11 States "Offline: edits saved on device and synced"; audit 2026-12-17 N14 "comments stay online"). Untagged, so
// desktop 1600 x 1000. Fixture S in its own company; P1 gets the fixture architect DXF as a ready reference
// (test-harness/reference/seed.ts). An editor (Edit model, Add markup; takes the free lock at open) goes offline in
// reference mode: Comment is off and the offline note says markup is kept; a cloud (two-corner drag) and an arrow
// (two clicks) are drawn at once as queued, and no markup row exists. Back online, both are saved, the cloud before
// the arrow, nothing stays queued, and both are there after a reload.
// AC-EZD-2185-3 (the gate passes): the gate's e2e step (scripts/check.mjs) runs this spec, and its unit step runs
// the EZD-2185 unit tests (markup-queue, markup-drain, outbox-sync-markup, markup-store-offline).
// No import.meta or __dirname (L-017).
import type { Page } from '@playwright/test';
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
import { seedFixtureS } from '../test-harness/projects-fixture';
import {
  removeSeededReference,
  seedReadyReference,
  type SeededReference,
} from '../test-harness/reference/seed';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type Win = {
  __ezdraftPlan: {
    handle: {
      setView(v: { x: number; y: number; ppi: number }): void;
      modelToScreen(p: { x: number; y: number }): { x: number; y: number };
    };
  };
};

const id = (page: Page, testId: string) => page.getByTestId(testId);
const idle = (page: Page) => expect(id(page, 'markup-layer')).toHaveAttribute('data-busy', 'false');

async function openReferenceMode(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(
    page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
  ).toBeAttached({ timeout: 60_000 });
  // Model (0, 0) at region px (200, 700), 8/3 px per inch: the drawing (x -24 to 240, y -24 to 180) is in view.
  await page.evaluate(() =>
    (window as unknown as Win).__ezdraftPlan.handle.setView({ x: -75, y: 262.5, ppi: 8 / 3 }),
  );
  await page.keyboard.press('Shift+R');
  await expect(id(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');
  await expect(id(page, 'markup-layer')).toBeVisible();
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

async function clickAt(page: Page, x: number, y: number) {
  const p = await pageAt(page, x, y);
  await page.mouse.move(p.x, p.y);
  await page.mouse.click(p.x, p.y);
}

const shapes = (page: Page) => page.locator('[data-testid^="markup-shape-"]');
const queuedShapes = (page: Page) =>
  page.locator('[data-testid^="markup-shape-"][data-queued="true"]');

const markupRows = async (projectId: string) =>
  harnessSql()<{ kind: string }[]>`
    select kind from public.markup where project_id = ${projectId}::uuid order by created_at, id`;

test.describe('EZD-2185 markup offline', () => {
  let seeded: SeededReference | null = null;
  let project = '';

  test.afterAll(async () => {
    try {
      if (project)
        await harnessSql()`delete from public.markup where project_id = ${project}::uuid`;
      if (seeded) await removeSeededReference(adminDb(), seeded);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-2185-2 markup made offline is saved after reconnecting', async ({
    page,
    signInAs,
    network,
  }) => {
    test.setTimeout(180_000);
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    project = ids.P1;
    const editor = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, editor.membershipId, [
      'view_projects',
      'edit_model',
      'add_markup',
    ]);
    seeded = await seedReadyReference(adminDb(), { tenantId: tenant, projectId: ids.P1 });

    await signInAs(editor.email);
    await openReferenceMode(page, ids.P1);
    for (const k of ['cloud', 'comment', 'arrow'])
      await expect(id(page, `markup-tool-${k}`)).toBeEnabled({ timeout: 15_000 });

    await network.set(page, 'off');
    await expect(id(page, 'markup-offline')).toHaveText(
      'Offline. Markup is saved on this device and sent when you reconnect. Comments need connection.',
    );
    await expect(id(page, 'markup-tool-comment')).toBeDisabled();
    await expect(id(page, 'markup-tool-cloud')).toBeEnabled();

    // Cloud: a two-corner drag.
    await id(page, 'markup-tool-cloud').click();
    const a = await pageAt(page, 40, 40);
    const b = await pageAt(page, 120, 100);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 8 });
    await page.mouse.up();
    await idle(page);
    await expect(queuedShapes(page)).toHaveCount(1);

    // Arrow: tail, then head.
    await id(page, 'markup-tool-arrow').click();
    await clickAt(page, 20, 140);
    await clickAt(page, 70, 120);
    await idle(page);
    await expect(queuedShapes(page)).toHaveCount(2);
    await expect(id(page, 'reference-markup-count')).toHaveText('1 cloud · 0 pins');
    expect(await markupRows(ids.P1)).toEqual([]);

    await network.set(page, 'on');
    await expect
      .poll(async () => (await markupRows(ids.P1)).map((r) => r.kind), { timeout: 30_000 })
      .toEqual(['cloud', 'arrow']);
    await expect(queuedShapes(page)).toHaveCount(0, { timeout: 15_000 });
    await expect(shapes(page)).toHaveCount(2);

    await openReferenceMode(page, ids.P1);
    await expect(shapes(page)).toHaveCount(2, { timeout: 15_000 });
    await expect(queuedShapes(page)).toHaveCount(0);
    expect((await markupRows(ids.P1)).map((r) => r.kind)).toEqual(['cloud', 'arrow']);
  });
});
