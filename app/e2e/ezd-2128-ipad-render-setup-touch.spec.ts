// EZD-2128 (AC-EZD-2128-1..3; a11y audit 2026-12-11 A11; 11 Non-functional requirements "44 px minimum on touch"): on
// the iPad profile (1180 x 820, touch) every control of Render setup's three steps (the angle panel, the step bar, the
// preview with its split handle, Align to model and the four alignment handles, the Model view bar with Use this angle
// and Save angle, the style panel with the four ways to direct the render, Quality, Count and Generate, and the
// Renders list with Retry) has a tap area of at least 44 x 44 px, measured with the repo's expectTouchTargets. The
// alignment handles keep their drawn 28 px circle and a finger drag that starts in the invisible area around it
// moves the handle. With a mouse the same controls keep the sizes their CSS gave before this ticket (32 px small
// buttons, step buttons, Count and Retry; 36 px Use this angle; 28 px handles with no area around
// them). The finish picker's catalog list is the catalog's own screen and not a control of this ticket. Every test
// makes its own company (never tenant 1) with fixture S and its own member; the image model is the stub (CLAUDE.md
// rule 5). Seeds are copies of render-preview.spec.ts and render-generate.spec.ts. No import.meta or __dirname
// (lesson L-017).
import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import {
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  expectTouchTargets,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { TOUCH_TARGET_SELECTOR } from '../test-harness/touch-targets';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { baseObjects, roomValue } from '../src/editor/tools/test-utils/fixtures';
import { en } from '../src/server/messages/catalogs/en';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';
import { SCENE_3D_FRAME_TIMEOUT_MS } from './helpers/scene-3d';
import { readScene3dOver } from './helpers/scene-3d-read';

const HEIC = 'e2e/fixtures/assistant/photo.heic';
const FINISH = 'Agreeable Gray';
const ROOM_ID = '44444444-4444-4444-8444-444444444444';
const KEYS = [
  'view_projects',
  'edit_model',
  'run_fast_renders',
  'run_standard_renders',
  'run_photoreal_renders',
  'see_company_costs',
];
const REGION_ATTR = 'data-ezd2128-region';
// A region is at most this tall, so centred on the iPad screen (820 px) it clears the headers and footers.
const REGION_MAX = 440;
const TOUCH = 44;

const tid = (page: Page, id: string): Locator => page.getByTestId(id);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const panelToggle = (page: Page) =>
  page.getByRole('button', { name: en['common.shell.left_panel_toggle'], exact: true });

// Checks every visible control under `root` with expectTouchTargets, region by region (a root taller than the
// screen cannot be measured in one piece); returns the count checked. As EZD-2003's spec does.
async function expectAllTouchTargets(page: Page, root: Locator): Promise<number> {
  const { total, regions } = await root.evaluate(
    (rootEl, { selector, attr, max }) => {
      const visible = (el: Element) => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return !(
          cs.display === 'none' ||
          cs.visibility === 'hidden' ||
          r.width <= 0 ||
          r.height <= 0
        );
      };
      const targets = Array.from(rootEl.querySelectorAll(selector)).filter(visible);
      const chosen = new Set<Element>();
      for (const t of targets) {
        let region: Element = t.parentElement ?? rootEl;
        let up = region.parentElement;
        while (up && rootEl.contains(up) && up.getBoundingClientRect().height <= max) {
          region = up;
          up = up.parentElement;
        }
        chosen.add(region);
      }
      const outer = [...chosen].filter((r) => ![...chosen].some((o) => o !== r && o.contains(r)));
      document.querySelectorAll(`[${attr}]`).forEach((e) => e.removeAttribute(attr));
      outer.forEach((r, i) => r.setAttribute(attr, String(i)));
      return { total: targets.length, regions: outer.length };
    },
    { selector: TOUCH_TARGET_SELECTOR, attr: REGION_ATTR, max: REGION_MAX },
  );
  expect(total, 'controls in the panel').toBeGreaterThan(0);
  let checked = 0;
  for (let i = 0; i < regions; i++) {
    const region = page.locator(`[${REGION_ATTR}="${i}"]`);
    await region.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
    checked += await expectTouchTargets(page, region);
  }
  expect(checked, 'every control was checked').toBe(total);
  return checked;
}

async function company() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const projectId = ids.P1!;
  const sql = harnessSql();
  await sql`insert into public.render_tier_model (tenant_id, tier, provider, model_id, output_size, cost_usd_per_render)
    values (${tenant}::uuid, 'fast', 'stub', 'stub-image', '1k', 0.03),
           (${tenant}::uuid, 'standard', 'stub', 'stub-image', '1k', 0.06),
           (${tenant}::uuid, 'photoreal', 'stub', 'stub-image', '1k', 0.14)`;
  await sql`insert into public.catalog_item (tenant_id, category, name)
    values (${tenant}::uuid, 'paint', ${FINISH})`;
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, KEYS as never);
  // A 12'-0" x 10'-0" kitchen on Floor 1: the room Align to model's handles stand for (render-preview.spec.ts).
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
    await sql`
      insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
        updated_by, deleted)
      values (${projectId}::uuid, ${id}::uuid, ${tenant}::uuid, ${v.type}, ${sql.json(v.data as never)},
        ${v.schemaVersion}, 1, ${m.appUserId}::uuid, false)`;
  }
  return { tenant, projectId, email: m.email };
}

// A failed render of the photo, so the Renders list shows a row with Retry.
async function seedFailedRender(tenant: string, projectId: string, sitePhotoId: string) {
  const sql = harnessSql();
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version)
    values (${projectId}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
  await sql`
    insert into public.render (id, tenant_id, project_id, model_version_id, site_photo_id, tier, style, render_no,
      status)
    values (${randomUUID()}::uuid, ${tenant}::uuid, ${projectId}::uuid, ${v!.id}::uuid, ${sitePhotoId}::uuid,
      'standard', 'Daylight', 1, 'failed')`;
}

// EZD-2029: on a touch screen the left panel starts folded and lies over the canvas when open; one control opens
// and folds it. With a mouse there is no control and the panel stays open.
async function setPanel(page: Page, open: boolean) {
  const toggle = panelToggle(page);
  if ((await toggle.count()) === 0) return;
  // EZD-2167 (full gate 2026-12-19): a click right after the Render tab opens can land before the toggle answers
  // and be lost, so the click is repeated until the panel is in the wanted state.
  await expect(async () => {
    if ((await toggle.getAttribute('aria-expanded')) !== String(open)) await toggle.click();
    await expect(toggle).toHaveAttribute('aria-expanded', String(open), { timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
}

async function openRender(page: Page, projectId: string) {
  // EZD-3147: the AI path (Angle, Style, site photos), kept for its tests behind render=ai.
  await page.goto(`/projects/${projectId}?render=ai`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
  await tab(page, 'Render').click();
  await setPanel(page, true);
  await expect(tid(page, 'render-angle-panel')).toBeVisible({ timeout: 30_000 });
}

async function photoShown(page: Page) {
  const before = tid(page, 'render-before');
  await expect(before).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(() => before.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth), {
      timeout: 15_000,
    })
    .toBeGreaterThan(0);
  await expect(tid(page, 'render-style-panel')).toBeVisible({ timeout: 15_000 });
}

/** Uploads the site photo and returns its id, read from the Renders list request the choice makes. */
async function uploadPhoto(page: Page): Promise<string> {
  const listed = page.waitForRequest((r) => r.url().includes('sitePhotoId='), { timeout: 60_000 });
  await tid(page, 'render-photo-input').setInputFiles(HEIC);
  await photoShown(page);
  const id = new URL((await listed).url()).searchParams.get('sitePhotoId');
  expect(id, 'the uploaded photo id').toBeTruthy();
  return id!;
}

/** Opens Render again on the stored photo, with a failed render of it in the list. */
async function openPhotoWithFailedRender(
  page: Page,
  c: { tenant: string; projectId: string },
) {
  await openRender(page, c.projectId);
  const photoId = await uploadPhoto(page);
  await seedFailedRender(c.tenant, c.projectId, photoId);
  await openRender(page, c.projectId);
  await tid(page, 'render-photo-row').click();
  await photoShown(page);
  await expect(tid(page, 'render-retry')).toBeVisible({ timeout: 30_000 });
}

/** The screen point of a share of the photo (drawn with object-fit: contain). */
async function photoAt(page: Page, fx: number, fy: number) {
  const b = await tid(page, 'render-before').evaluate((img: HTMLImageElement) => {
    const r = img.getBoundingClientRect();
    return { l: r.left, t: r.top, w: r.width, h: r.height, nw: img.naturalWidth, nh: img.naturalHeight };
  });
  const s = Math.min(b.w / b.nw, b.h / b.nh);
  return {
    x: b.l + (b.w - b.nw * s) / 2 + fx * b.nw * s,
    y: b.t + (b.h - b.nh * s) / 2 + fy * b.nh * s,
  };
}

const boxOf = (l: Locator) =>
  l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  });

async function modelViewReady(page: Page) {
  await tid(page, 'render-model-view').click();
  await expect(tid(page, 'render-use-angle')).toBeEnabled({ timeout: 30_000 });
  const frames = await page.evaluate(readScene3dOver, {
    reading: { what: 'frames' as const },
    over: 0,
    limitMs: SCENE_3D_FRAME_TIMEOUT_MS,
  });
  expect(frames, 'frames drawn of the Model view').toBeGreaterThan(0);
}

test.describe('EZD-2128 Render setup touch targets of at least 44 px on iPad', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'AC-EZD-2128-1 Step 1: the angle panel, the step bar and the Model view bar are at least 44 px @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(180_000);
      const c = await company();
      await signInAs(c.email);
      await openRender(page, c.projectId);

      // Step 1 with nothing chosen: the photo box's browse link, Model view and Current 3D camera's Use.
      await expect(tid(page, 'render-photo-drop')).toBeVisible();
      await expect(tid(page, 'render-current-camera-use')).toBeVisible();
      expect(await expectAllTouchTargets(page, tid(page, 'render-angle-panel'))).toBeGreaterThanOrEqual(3);
      expect(await expectTouchTargets(page, tid(page, 'render-steps'))).toBe(3);

      // Model view: Use this angle and Save angle; then the name box, Save angle and Cancel.
      await modelViewReady(page);
      const bar = tid(page, 'render-use-angle').locator('..');
      await expect(tid(page, 'render-save-angle')).toBeVisible();
      expect(await expectTouchTargets(page, bar)).toBe(2);
      await tid(page, 'render-save-angle').click();
      await expect(tid(page, 'render-save-angle-name')).toBeVisible();
      // Use this angle, the name box, Save angle, Cancel.
      expect(await expectTouchTargets(page, bar)).toBe(4);
    },
  );

  test(
    'AC-EZD-2128-1 Steps 2 and 3: the style panel, the four ways to direct, Quality, Generate, the preview and the Renders list are at least 44 px @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(240_000);
      const c = await company();
      await signInAs(c.email);
      await openPhotoWithFailedRender(page, c);

      // The step bar with all three steps open, and the angle panel with a photo row.
      expect(await expectTouchTargets(page, tid(page, 'render-steps'))).toBe(3);
      expect(await expectAllTouchTargets(page, tid(page, 'render-angle-panel'))).toBeGreaterThanOrEqual(4);

      // The preview: the split handle, Align to model, and the Renders list with the row's name and Retry.
      await setPanel(page, false);
      await expect(tid(page, 'render-split-handle')).toBeVisible();
      await expect(tid(page, 'render-align')).toBeVisible();
      await expect(tid(page, 'render-row-open')).toBeVisible();
      expect(await expectAllTouchTargets(page, tid(page, 'render-canvas'))).toBeGreaterThanOrEqual(7);

      // The style panel: presets, the four tools, selections, Quality cards, Count and Generate.
      const panel = tid(page, 'render-style-panel');
      await expect(tid(page, 'render-count')).toBeVisible();
      await expect(tid(page, 'render-generate')).toBeVisible();
      await expectAllTouchTargets(page, panel);

      // Tap a surface: the picker's Cancel, then a picked finish gives a row with Remove.
      await tid(page, 'render-direct-tap-tool').click();
      const tap = await photoAt(page, 0.25, 0.4);
      await page.mouse.click(tap.x, tap.y);
      const picker = tid(page, 'render-finish-picker');
      await expect(picker).toBeVisible();
      expect(await expectTouchTargets(page, tid(page, 'render-finish-cancel').locator('..'))).toBe(1);
      await picker.getByTestId('catalog-category-paint').click();
      await picker.getByTestId('catalog-item').filter({ hasText: FINISH }).click();
      await expect(tid(page, 'render-tap-remove')).toBeVisible();
      await expectAllTouchTargets(page, panel);

      // Type an instruction.
      await tid(page, 'render-direct-type-tool').click();
      await expect(tid(page, 'render-instruction')).toBeVisible();
      await expectAllTouchTargets(page, panel);

      // Paint a mask: the brush slider, Paint, Erase and Clear.
      await tid(page, 'render-direct-mask-tool').click();
      await expect(tid(page, 'render-brush')).toBeVisible();
      await expect(tid(page, 'render-mask-clear')).toBeVisible();
      await expectAllTouchTargets(page, panel);
      await tid(page, 'render-direct-model-tool').click();

      // Align to model: the bar and the four handles.
      await tid(page, 'render-align').click();
      await expect(tid(page, 'render-align-handle')).toHaveCount(4);
      expect(await expectTouchTargets(page, tid(page, 'render-split'))).toBe(4);
      await expectTouchTargets(page, tid(page, 'render-align').locator('..'));
    },
  );

  test(
    'AC-EZD-2128-2 an alignment handle is drawn 28 px, has an invisible 44 px area, and a finger drag that starts in the area moves it @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(180_000);
      const c = await company();
      await signInAs(c.email);
      await openRender(page, c.projectId);
      await uploadPhoto(page);
      await setPanel(page, false);
      await tid(page, 'render-align').click();
      // The third handle starts in the open middle of the photo, clear of the bar at the bottom left.
      const handle = tid(page, 'render-align-handle').nth(2);
      await expect(tid(page, 'render-align-handle')).toHaveCount(4);

      // Drawn 28 x 28 px, as with a mouse.
      const drawn = await boxOf(handle);
      expect(drawn.width).toBe(28);
      expect(drawn.height).toBe(28);
      const cx = drawn.x + drawn.width / 2;
      const cy = drawn.y + drawn.height / 2;
      // The area around it: 44 px across, centred on the handle, with nothing drawn in it.
      const area = await handle.evaluate((el) => {
        const cs = getComputedStyle(el, '::after');
        return {
          width: parseFloat(cs.width),
          height: parseFloat(cs.height),
          background: cs.backgroundColor,
          border: cs.borderTopWidth,
        };
      });
      expect(area).toEqual({ width: TOUCH, height: TOUCH, background: 'rgba(0, 0, 0, 0)', border: '0px' });

      // A point 18 px right of and below the center is outside the drawn circle (radius 14 px; the point is 25 px
      // from the center) and inside the 44 px area (22 px each way).
      const start = { x: cx + 18, y: cy + 18 };
      const hit = await handle.evaluate(
        (el, p) => el === document.elementFromPoint(p.x, p.y),
        start,
      );
      expect(hit, 'the area takes the finger').toBe(true);
      await expect(handle).not.toHaveAttribute('data-moved', 'true');

      // The pointer goes down there, moves 120 px left and 90 px up, and lifts: the handle is under it. (The iPad
      // project is WebKit, where a test can tap but not drag a finger; the press is hit-tested by the browser at
      // the same point a finger would land on. vault/build/assumptions/EZD-2128.md.)
      const end = { x: start.x - 120, y: start.y - 90 };
      await page.mouse.move(start.x, start.y);
      await page.mouse.down();
      await page.mouse.move(end.x, end.y, { steps: 6 });
      await page.mouse.up();
      await expect(handle).toHaveAttribute('data-moved', 'true');
      const moved = await boxOf(handle);
      expect(Math.abs(moved.x + moved.width / 2 - end.x)).toBeLessThanOrEqual(1);
      expect(Math.abs(moved.y + moved.height / 2 - end.y)).toBeLessThanOrEqual(1);
      expect(moved.width).toBe(28);
      expect(moved.height).toBe(28);
    },
  );

  // AC-EZD-2128-4 ("The gate passes.") is the gate itself, `node scripts/check.mjs`: its e2e step runs this file on
  // the ipad-landscape and desktop projects, with the Render setup browser tests (render-*.spec.ts), unchanged.
  // AC-EZD-2128-3: with a mouse the controls keep the sizes of their desktop CSS rules (RenderSetup.module.css:
  // .small, .stepButton, .countSelect and .renderRetry min-height 32 px; .primary min-height 36 px;
  // .alignHandle 28 x 28 px), the text links stay bare text (no 44 px box) and the handles have no area around them.
  test('AC-EZD-2128-3 desktop: Render setup controls keep their desktop sizes', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(240_000);
    const height = async (l: Locator) => (await boxOf(l)).height;
    const c = await company();
    await signInAs(c.email);
    await openPhotoWithFailedRender(page, c);

    expect(await height(tid(page, 'render-step-angle'))).toBe(32);
    expect(await height(tid(page, 'render-align'))).toBe(32);
    expect(await height(tid(page, 'render-count'))).toBe(32);
    expect(await height(tid(page, 'render-retry'))).toBe(32);
    expect(await height(tid(page, 'render-row-open'))).toBeLessThan(TOUCH);
    expect(await height(tid(page, 'render-photo-drop').getByRole('button'))).toBeLessThan(TOUCH);
    // The file box is still on the page, 1 x 1 px and clipped, as before.
    expect(await boxOf(tid(page, 'render-photo-input'))).toMatchObject({ width: 1, height: 1 });

    await tid(page, 'render-align').click();
    const handle = tid(page, 'render-align-handle').first();
    await expect(tid(page, 'render-align-handle')).toHaveCount(4);
    expect(await boxOf(handle)).toMatchObject({ width: 28, height: 28 });
    expect(await handle.evaluate((el) => getComputedStyle(el, '::after').content)).toBe('none');
    await tid(page, 'render-align').click();

    await tid(page, 'render-step-angle').click();
    await modelViewReady(page);
    expect(await height(tid(page, 'render-use-angle'))).toBe(36);
    expect(await height(tid(page, 'render-save-angle'))).toBe(32);
  });
});
