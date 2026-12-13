// EZD-1107 (AC-EZD-1107-1 "An unaligned photo + text render runs with no alignment step"; AC-EZD-1107-2 "Dragging the
// 4 corners stores them on the render inputs"; S08 Controls "Split handle", "Align to model"; S08 Layout labels;
// phase-11 EZD-1107 "no AI call and no cost"; vault/build/assumptions/EZD-1107.md). Untagged, so desktop 1600 x 1000
// in Chromium. Its own company with fixture S (P1) and one room seeded; a member with View projects and Run fast renders.
// A site photo is uploaded (EZD-1106's HEIC fixture); the preview shows Before and the tinted After with the split
// handle, then Align to model's four handles are dragged onto picked points and the render inputs hold those points in
// the photo's own pixels. The photo + text render itself running with no alignment is the database test
// server/jobs/handlers/render-photo-guide.db.test.ts.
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
import { baseObjects, roomValue } from '../src/editor/tools/test-utils/fixtures';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

// A 12'-0" x 10'-0" kitchen on Floor 1: the room Align to model's handles stand for.
const ROOM_ID = '44444444-4444-4444-8444-444444444444';

async function seedRoom(tenant: string, project: string, appUserId: string): Promise<void> {
  const model = baseObjects();
  model.set(
    ROOM_ID,
    roomValue(
      [
        { x: 0, y: 0 },
        { x: 144, y: 0 },
        { x: 144, y: 120 },
        { x: 0, y: 120 },
      ],
      'Kitchen',
      null,
    ),
  );
  for (const [id, v] of model) {
    await harnessSql()`
      insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
        updated_by, deleted)
      values (${project}::uuid, ${id}::uuid, ${tenant}::uuid, ${v.type}, ${harnessSql().json(v.data as never)},
        ${v.schemaVersion}, 1, ${appUserId}::uuid, false)`;
  }
}

const HEIC = 'e2e/fixtures/assistant/photo.heic';

const tid = (page: Page, id: string) => page.getByTestId(id);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });

type Inputs = { alignment?: { image: { width: number; height: number }; corners: { model: number[]; photo: number[] }[] } };

async function openPhoto(page: Page, signInAs: (email: string) => Promise<unknown>) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, ['view_projects', 'run_fast_renders'] as never);
  await seedRoom(tenant, ids.P1!, m.appUserId);
  await signInAs(m.email);
  await page.goto(`/projects/${ids.P1}`);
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
}

const inputsOf = async (page: Page): Promise<Inputs> =>
  JSON.parse((await tid(page, 'render-preview').getAttribute('data-inputs')) ?? '{}') as Inputs;

test.describe('EZD-1107 Preview and optional alignment', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1107-1 a photo shows Before and the tinted After with the split handle, unaligned, with no request', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await openPhoto(page, signInAs);
    const requests: string[] = [];
    page.on('request', (r) => requests.push(r.url()));

    await expect(tid(page, 'render-before-label')).toContainText('Before · site photo,');
    await expect(tid(page, 'render-after-label')).toHaveText('After · style preview');
    await expect(tid(page, 'render-tint')).toHaveAttribute('data-preset', 'Daylight');
    await expect(tid(page, 'render-after').locator('img')).toHaveAttribute(
      'src',
      (await tid(page, 'render-before').getAttribute('src'))!,
    );
    // Optional: the photo is not aligned, the setup is on Style and its inputs carry no alignment.
    await expect(tid(page, 'render-align-state')).toHaveText('Not aligned · placement is approximate');
    await expect(tid(page, 'render-step-style')).toHaveAttribute('aria-current', 'step');
    expect((await inputsOf(page)).alignment).toBeUndefined();

    // The split handle: dragged to a quarter of the width, then the keyboard.
    const handle = tid(page, 'render-split-handle');
    await expect(handle).toHaveAttribute('aria-valuenow', '50');
    const box = (await tid(page, 'render-split').boundingBox())!;
    const h = (await handle.boundingBox())!;
    await page.mouse.move(h.x + h.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 4, box.y + box.height / 2, { steps: 5 });
    await page.mouse.up();
    await expect(handle).toHaveAttribute('aria-valuenow', '25');
    await expect(tid(page, 'render-after')).toHaveCSS('clip-path', 'inset(0px 0px 0px 25%)');
    await handle.press('ArrowRight');
    await expect(handle).toHaveAttribute('aria-valuenow', '30');

    // Nothing above asked the server or a provider for anything (no AI call and no cost).
    expect(requests.filter((u) => !u.startsWith('data:') && !u.startsWith('blob:'))).toEqual([]);
  });

  test('AC-EZD-1107-2 dragging the 4 corners stores them on the render inputs in the photo’s pixels', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await openPhoto(page, signInAs);
    await tid(page, 'render-align').click();
    await expect(tid(page, 'render-align-hint')).toHaveText(
      'Drag each corner to the matching corner in the photo',
    );
    const handles = tid(page, 'render-align-handle');
    await expect(handles).toHaveCount(4);
    await expect(tid(page, 'render-split-handle')).toHaveCount(0);

    // Where the photo is drawn (object-fit: contain) and its own size, read from the page.
    const shown = await tid(page, 'render-before').evaluate((img: HTMLImageElement) => {
      const r = img.getBoundingClientRect();
      return { left: r.left, top: r.top, width: r.width, height: r.height, nw: img.naturalWidth, nh: img.naturalHeight };
    });
    const s = Math.min(shown.width / shown.nw, shown.height / shown.nh);
    const ox = shown.left + (shown.width - shown.nw * s) / 2;
    const oy = shown.top + (shown.height - shown.nh * s) / 2;
    // A floor seen from a doorway, as shares of the photo.
    const targets = [
      [0.1, 0.92],
      [0.88, 0.9],
      [0.68, 0.58],
      [0.28, 0.6],
    ] as const;
    for (let i = 0; i < 4; i += 1) {
      const hb = (await handles.nth(i).boundingBox())!;
      await page.mouse.move(hb.x + hb.width / 2, hb.y + hb.height / 2);
      await page.mouse.down();
      const [fx, fy] = targets[i]!;
      await page.mouse.move(ox + fx * shown.nw * s, oy + fy * shown.nh * s, { steps: 6 });
      await page.mouse.up();
      // Not stored until all four have been dragged.
      if (i < 3) expect((await inputsOf(page)).alignment).toBeUndefined();
    }
    await expect.poll(async () => (await inputsOf(page)).alignment?.corners.length).toBe(4);
    const { alignment } = await inputsOf(page);
    expect(alignment!.image).toEqual({ width: shown.nw, height: shown.nh });
    alignment!.corners.forEach((k, i) => {
      const [fx, fy] = targets[i]!;
      // Within a pixel of the screen: one screen pixel is 1/s photo pixels.
      expect(Math.abs(k.photo[0]! - fx * shown.nw)).toBeLessThanOrEqual(1 / s);
      expect(Math.abs(k.photo[1]! - fy * shown.nh)).toBeLessThanOrEqual(1 / s);
      expect(k.model).toHaveLength(3);
    });
    // The kitchen's four floor corners, in its boundary order, at Floor 1's level.
    const models = alignment!.corners.map((k) => k.model.join(','));
    expect(models).toEqual(['0,0,0', '144,0,0', '144,120,0', '0,120,0']);

    await tid(page, 'render-align').click();
    await expect(tid(page, 'render-align-state')).toHaveText('Aligned to model');
    await tid(page, 'render-align-clear').click();
    await expect(tid(page, 'render-align-state')).toHaveText('Not aligned · placement is approximate');
    expect((await inputsOf(page)).alignment).toBeUndefined();
  });
});
