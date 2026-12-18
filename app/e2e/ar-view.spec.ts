// EZD-1019 (AC-EZD-1019-1 "On an iPad the model opens in AR at true scale" is a device field check: AR Quick Look runs
// only on an iPhone or iPad; vault/spikes/EZD-1018.md Decision "Viewing" item 5; vault/build/assumptions/EZD-1019.md
// Settled "Parts that do not wait on the spike"). Tagged @ipad (WebKit, iPad Pro 11 landscape). WebKit here has no AR
// Quick Look, so the feature test (`relList.supports('ar')`) is stubbed true by an init script, and the rel="ar"
// link's click is recorded instead of followed. What is checked: View in AR is on the 3D toolbar only where the
// feature test is true; with the model's USDZ exported for the current version it opens the signed link with
// #allowsContentScaling=0, served as model/vnd.usdz+zip, and a change saved after it makes the stored link null; without Export it opens a USDZ
// built in the browser, with a download name as model-viewer gives one. True
// scale on the device (the placed 120" wall tapes at 10'-0") is Josh's check.
import { CURRENT_SCHEMA_VERSION, createWallData } from '@ezdraft/geometry';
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

const tid = (page: Page, id: string) => page.getByTestId(id);

type Win = {
  __ezdraftEditor: {
    objects(): { id: string; type: string }[];
    edit(changes: { id: string; value: unknown }[]): void;
  };
  __arOpened?: string[];
};

// AR Quick Look stand-in: `relList.supports('ar')` true, and a rel="ar" link's click recorded, not followed.
async function stubQuickLook(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const supports = DOMTokenList.prototype.supports;
    DOMTokenList.prototype.supports = function (token: string) {
      if (token === 'ar') return true;
      return supports.call(this, token);
    };
    const click = HTMLAnchorElement.prototype.click;
    HTMLAnchorElement.prototype.click = function () {
      if (this.rel === 'ar') {
        const w = window as unknown as { __arOpened?: string[] };
        (w.__arOpened ??= []).push(this.href);
        return;
      }
      click.call(this);
    };
  });
}

// One New wall 120" along plan x on the open floor, through the editor's test hook (as model-export.spec.ts does).
async function seedWall(page: Page): Promise<void> {
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Win).__ezdraftEditor.objects().find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const made = createWallData({ start: { x: 0, y: 0 }, end: { x: 120, y: 0 }, level, thicknessSide: 'left', status: 'new' });
  if (!made.ok) throw new Error('wall data');
  const change = { id: crypto.randomUUID(), value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data } };
  await page.evaluate((c) => (window as unknown as Win).__ezdraftEditor.edit([c]), change);
}

async function openEditor(page: Page, signInAs: (email: string) => Promise<unknown>, permissions: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, user.membershipId, permissions as never);
  await signInAs(user.email);
  await page.goto(`/projects/${ids.P1}`);
  await expectEditorReady(page);
  return ids.P1;
}

const opened = (page: Page) => page.evaluate(() => (window as unknown as Win).__arOpened ?? []);

test.describe('EZD-1019 AR viewing', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('View in AR opens the exported USDZ of the current version at fixed scale', { tag: ['@ipad'] }, async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    await stubQuickLook(page);
    const projectId = await openEditor(page, signInAs, ['view_projects', 'edit_model', 'export']);
    await seedWall(page);
    // The model's files for a version made now (EZD-1014's Export entry).
    await tid(page, 'header-export').click();
    await page.getByRole('menuitem', { name: '3D model (GLB, USDZ)' }).click();
    await expect(tid(page, 'export-files')).toBeVisible({ timeout: 60_000 });
    await page.keyboard.press('Escape');

    const answer = await page.request.get(`/api/projects/${projectId}/exports/model`);
    expect(answer.status()).toBe(200);
    const stored = ((await answer.json()) as { url: string | null }).url;
    expect(stored).not.toBeNull();

    await open3dTab(page);
    const entry = tid(page, 'scene-3d-toolbar').getByTestId('view-in-ar');
    await expect(entry).toBeVisible({ timeout: 30_000 });
    await expect(entry).toHaveText('View in AR');
    await expect(tid(page, 'view-in-ar-link').locator(':scope > *')).toHaveCount(1);
    await expect(tid(page, 'view-in-ar-link').locator(':scope > img')).toHaveCount(1);
    await entry.click();
    await expect.poll(() => opened(page), { timeout: 30_000 }).toHaveLength(1);
    const href = new URL((await opened(page))[0]!);
    expect(href.pathname.endsWith('/model.usdz')).toBe(true);
    expect(href.hash).toBe('#allowsContentScaling=0');
    expect(href.searchParams.has('download')).toBe(false);
    const file = await page.request.get(href.toString().replace(/#.*$/, ''));
    expect(file.ok()).toBe(true);
    expect(file.headers()['content-type']).toMatch(/^model\/vnd\.usdz\+zip/);
    expect((await file.body()).subarray(0, 4)).toEqual(Buffer.from([0x50, 0x4b, 0x03, 0x04]));

    // A change saved after the version makes the stored file out of date: the link is null and the browser builds.
    await seedWall(page);
    await expect
      .poll(
        async () =>
          ((await (await page.request.get(`/api/projects/${projectId}/exports/model`)).json()) as { url: string | null })
            .url,
        { timeout: 30_000 },
      )
      .toBeNull();
  });

  // AC-EZD-2192-3: passes 10 runs in a row while another lane's gate runs, still proving EZD-1019's criteria (the app
  // keeps the opened file valid after the wall's save answer, ar-link-hold.ts). AC-EZD-2192-5 ("The gate passes") is
  // the gate itself, `node scripts/check.mjs`: its e2e step runs this file.
  test('without Export, View in AR opens a USDZ built in the browser', { tag: ['@ipad'] }, async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    await stubQuickLook(page);
    await openEditor(page, signInAs, ['view_projects', 'edit_model']);
    await seedWall(page);
    await open3dTab(page);
    const entry = tid(page, 'scene-3d-toolbar').getByTestId('view-in-ar');
    await expect(entry).toBeVisible({ timeout: 30_000 });
    await entry.click();
    await expect.poll(() => opened(page), { timeout: 60_000 }).toHaveLength(1);
    const href = (await opened(page))[0]!;
    expect(href).toMatch(/^blob:/);
    expect(href.endsWith('#allowsContentScaling=0')).toBe(true);
    await expect(tid(page, 'view-in-ar-link')).toHaveAttribute('download', 'model.usdz');
    const file = await page.evaluate(async (u) => {
      const blob = await (await fetch(u.replace(/#.*$/, ''))).blob();
      return { type: blob.type, head: [...new Uint8Array(await blob.slice(0, 4).arrayBuffer())] };
    }, href);
    expect(file.type).toBe('model/vnd.usdz+zip');
    expect(file.head).toEqual([0x50, 0x4b, 0x03, 0x04]);
  });

  test('View in AR is not offered where the browser has no AR Quick Look', { tag: ['@ipad'] }, async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await openEditor(page, signInAs, ['view_projects', 'edit_model', 'export']);
    await open3dTab(page);
    await expect(tid(page, 'scene-3d-toolbar')).toBeVisible();
    await expect(tid(page, 'view-in-ar')).toHaveCount(0);
  });
});
