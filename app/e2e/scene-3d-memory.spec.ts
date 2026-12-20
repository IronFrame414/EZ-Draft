// EZD-1015 (AC-EZD-1015-1 "Calling the test hook, or firing a WebGL context-lost event, shows the warning and switches
// to the lighter mode"; S07 States "Error: WebGL unavailable or out of memory (iPad Safari limits); show message and a
// lighter display mode"; vault/build/assumptions/EZD-1015.md Settled "Context loss on the shared renderer also stops
// Plan", "What 'lighter mode' is": "Generic materials (textures released), pixel ratio 1, Scan mesh off, X-ray and
// Lines kept; a control switches back"). Untagged, so desktop 1600 x 1000 at a device pixel ratio of 2 (set here, so
// pixel ratio 1 is a change). The 3D test kitchen (packages/geometry/src/scene3d/fixtures/kitchen-3d.md) put into a
// fixture project through the editor's store, the catalog answered by a stub (CLAUDE.md rule 5), as in
// e2e/scene-3d.spec.ts: two objects wear a catalog texture before the warning.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import type { Page } from '@playwright/test';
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
import { open3dTab } from './helpers/scene-3d';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const REPO = existsSync(path.join(process.cwd(), 'packages')) ? process.cwd() : path.join(process.cwd(), '..');
const KITCHEN = JSON.parse(
  readFileSync(path.join(REPO, 'packages/geometry/src/scene3d/fixtures/kitchen-3d.model.json'), 'utf8'),
) as { objects: { id: string; type: string; schema_version: number; data: Record<string, unknown> }[] };
const CATALOG_ID = /c0000000-0000-4000-8000-00000000000([123])$/;
// A 1 x 1 PNG.
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
const KITCHEN_ITEMS: Record<string, { height: number | null; textureUrl: string | null; thumbUrl: string | null }> = {
  '1': { height: null, textureUrl: PIXEL, thumbUrl: PIXEL },
  '2': { height: null, textureUrl: null, thumbUrl: PIXEL },
  '3': { height: 40, textureUrl: null, thumbUrl: null },
};
// The warning's wording (vault/build/assumptions/EZD-1015.md, wording for Josh).
const WARNING = 'Low memory. 3D is in a lighter mode: plain colors, no scan mesh.';
// EZD-207a's canvas-failed message (office.plan.canvas_failed).
const CANVAS_FAILED = "Couldn't show the plan.";

type Stats = { textured: number; frames: number; lighter: boolean; contexts: number };
type Memory = { lighter: boolean; pixelRatio: number; contextLost: boolean };
type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraft3d?: { stats(): Stats; memory(): Memory; lowMemory(): void; displayMode(): string };
  __ezdraftEditor: { objects(): Obj[]; edit(changes: unknown[]): string[] };
};

const tid = (page: Page, id: string) => page.getByTestId(id);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const stats3d = (page: Page) => page.evaluate(() => (window as unknown as Win).__ezdraft3d?.stats() ?? null);
const memory = (page: Page) => page.evaluate(() => (window as unknown as Win).__ezdraft3d!.memory());
// The shared canvas's WEBGL_lose_context, as the browser uses it when memory runs out. A lost context gives no
// extension, so the one taken for the loss is kept for the restore.
const loseContext = (page: Page, how: 'loseContext' | 'restoreContext') =>
  page.evaluate((call) => {
    const w = window as unknown as { __ezdLoseContext?: WEBGL_lose_context };
    if (w.__ezdLoseContext === undefined) {
      const canvas = document.querySelector('[data-testid="plan-canvas"] canvas') as HTMLCanvasElement;
      const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl'))!;
      w.__ezdLoseContext = gl.getExtension('WEBGL_lose_context')!;
    }
    w.__ezdLoseContext[call]();
  }, how);

test.use({ deviceScaleFactor: 2 });

async function openKitchen(page: Page, signInAs: (email: string) => Promise<unknown>) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model'] as never);
  await signInAs(m.email);
  await page.route('**/api/catalog/c0000000-*', async (route) => {
    const n = CATALOG_ID.exec(new URL(route.request().url()).pathname)?.[1];
    if (n === undefined) await route.fulfill({ status: 404, json: { error: 'not_found' } });
    else await route.fulfill({ status: 200, json: { item: KITCHEN_ITEMS[n] } });
  });
  await page.goto(`/projects/${ids.P1}`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', { timeout: 30_000 });
  await page.evaluate((kitchen) => {
    const w = window as unknown as Win;
    const floor = w.__ezdraftEditor.objects().find((o) => o.type === 'floor');
    const fresh = new Map(kitchen.objects.map((o) => [o.id, crypto.randomUUID()]));
    const kitchenFloor = kitchen.objects.find((o) => o.type === 'floor')!.id;
    if (floor !== undefined) fresh.set(kitchenFloor, floor.id);
    let text = JSON.stringify(kitchen.objects.filter((o) => floor === undefined || o.type !== 'floor'));
    for (const [from, to] of fresh) text = text.split(from).join(to);
    // The editor opens on the Existing view, which hides New objects: here the kitchen is existing work.
    text = text.split('"status":"new"').join('"status":"existing"');
    const objects = JSON.parse(text) as typeof kitchen.objects;
    w.__ezdraftEditor.edit(
      objects.map((o) => ({ id: o.id, value: { type: o.type, schemaVersion: o.schema_version, data: o.data } })),
    );
  }, KITCHEN);
  await open3dTab(page);
  // EZD-3072: selections show only with finishes on.
  await tid(page, 'scene-3d-finishes').click();
  // Full detail first: the two catalog textures, at the device's pixel ratio, no warning.
  await expect.poll(async () => (await stats3d(page))!.textured).toBe(2);
  const before = await memory(page);
  expect(before).toEqual({ lighter: false, pixelRatio: 2, contextLost: false });
  await expect(tid(page, 'scene-3d-memory')).toHaveCount(0);
}

test.describe('EZD-1015 iPad memory guard', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1015-1 the test hook shows the warning and switches to the lighter mode; Full detail switches back', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await openKitchen(page, signInAs);

    await page.evaluate(() => (window as unknown as Win).__ezdraft3d!.lowMemory());

    const warning = tid(page, 'scene-3d-memory');
    await expect(warning).toBeVisible();
    await expect(warning).toHaveAttribute('role', 'alert');
    await expect(warning).toContainText(WARNING);
    await expect.poll(async () => (await stats3d(page))!.textured).toBe(0);
    // The hook takes the context-loss path (Settled "the test hook fires the same path").
    await expect.poll(() => memory(page)).toEqual({ lighter: true, pixelRatio: 1, contextLost: true });
    // Lines and X-ray are kept.
    await page.getByRole('button', { name: 'X-ray', exact: true }).click();
    await expect.poll(() => page.evaluate(() => (window as unknown as Win).__ezdraft3d!.displayMode())).toBe('xray');
    // Plan shows EZD-207a's inline error; its Retry starts the canvas again, which ends the loss.
    await tab(page, 'Plan').click();
    const failed = page.getByRole('alert').filter({ hasText: CANVAS_FAILED });
    await expect(failed).toBeVisible();
    await failed.getByRole('button', { name: 'Retry' }).click();
    await expect(failed).toHaveCount(0);
    await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', { timeout: 30_000 });
    await expect.poll(async () => (await memory(page)).contextLost).toBe(false);
    await tab(page, '3D').click();
    // Kept for the session: still lighter on the way back.
    await expect(warning).toBeVisible();

    await warning.getByRole('button', { name: 'Full detail' }).click();
    await expect(warning).toHaveCount(0);
    await expect.poll(async () => (await stats3d(page))!.textured).toBe(2);
    await expect.poll(() => memory(page)).toEqual({ lighter: false, pixelRatio: 2, contextLost: false });
    await page.goto('about:blank');
  });

  test('AC-EZD-1015-1 a WebGL context loss shows the warning and switches to the lighter mode; Plan waits for the restore', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await openKitchen(page, signInAs);

    await loseContext(page, 'loseContext');

    await expect(tid(page, 'scene-3d-memory')).toContainText(WARNING);
    await expect.poll(async () => (await stats3d(page))!.textured).toBe(0);
    await expect.poll(async () => (await memory(page)).contextLost).toBe(true);
    expect((await memory(page)).lighter).toBe(true);
    // Plan shows EZD-207a's inline error with Retry until the context is back.
    await tab(page, 'Plan').click();
    const failed = page.getByRole('alert').filter({ hasText: CANVAS_FAILED });
    await expect(failed).toBeVisible();
    await expect(failed.getByRole('button', { name: 'Retry' })).toBeVisible();

    await loseContext(page, 'restoreContext');

    await expect(failed).toHaveCount(0);
    await expect.poll(async () => (await memory(page)).contextLost).toBe(false);
    // Back on 3D the scene draws again, still lighter, in the same one context.
    const mark = (await stats3d(page))!.frames;
    await tab(page, '3D').click();
    await expect.poll(async () => (await stats3d(page))!.frames).toBeGreaterThan(mark);
    await expect.poll(() => memory(page)).toEqual({ lighter: true, pixelRatio: 1, contextLost: false });
    expect((await stats3d(page))!.contexts).toBe(1);
    await expect(tid(page, 'scene-3d-memory')).toBeVisible();
    await page.goto('about:blank');
  });
});
