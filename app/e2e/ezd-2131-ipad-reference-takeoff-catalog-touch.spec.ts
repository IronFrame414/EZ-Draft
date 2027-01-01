// EZD-2131 (AC-EZD-2131-1, AC-EZD-2131-2, AC-EZD-2131-3; a11y audit 2026-12-11 A14; 11 Non-functional requirements
// "iPad touch targets at least 44 px"): on the iPad profile (1180 x 820, touch) the controls of the Reference mode
// (the layout select, the left panel's Layers, Files and Markup tabs, the layer action box and its menu, the Upload
// new version dialog, the markup tool bar, a comment pin with its bubble, the comment box with Cancel and Post, and
// Convert's Send), of the Takeoff tab (the left panel part, the table and the inspector) and of the catalog's Add
// product and item detail cards (Close, the star, the mode tabs, the chips, Read, the field boxes, the price-source
// dots, the price check's Accept and Reject and the footer buttons) have a tap area of at least 44 x 44 px, measured
// with the repo's expectTouchTargets over each panel. A panel taller than the screen is checked region by region, as
// EZD-2003's spec does.
// AC-2: a comment pin keeps its drawn 22 x 22 px (Markup.module.css .pin width and height) and a price-source dot
// its 24 x 24 px box (AddProductCard.module.css .dot 8 px + .dotButton padding 8 px each side); both carry the shared
// touch.hitArea class, whose invisible area is what the check above measures.
// AC-3: the desktop test reads the sizes of a few of the same controls, which this ticket leaves as their CSS gives
// them: the pin 22 x 22 (Markup.module.css .pin), the Takeoff source select and a room button 36 px high
// (TakeoffScreen.module.css .select and .rowButton min-height 36px), the card's Close 34 px high (.close min-height
// 34px), a mode tab 32 px (.mode min-height 32px), the Screenshot chip 30 px (.chip min-height 30px), Read 32 px
// (.read min-height 32px) and a dot button 24 x 24.
// Each test makes its own company (never tenant 1); the Reference setup is a copy of reference-markup.spec.ts, the
// Takeoff model of takeoff-screen.spec.ts and the catalog rows of catalog-add-product-confirm.spec.ts and
// catalog-price-refresh.spec.ts. Claude answers with the stub reply (CLAUDE.md rule 5). No import.meta or __dirname
// (lesson L-017).
// AC-EZD-2131-4 (the gate passes): the gate's e2e step (`node scripts/check.mjs`) runs this file on the
// ipad-landscape and desktop projects, after its test step ran src/styles/ezd-2131-touch-css.test.ts.
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  newRoomAttributes,
  type Point,
} from '@ezdraft/geometry';
import type { Locator, Page } from '@playwright/test';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  expectTouchTargets,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { TOUCH_TARGET_SELECTOR } from '../test-harness/touch-targets';
import { seedFixtureS } from '../test-harness/projects-fixture';
import {
  removeSeededReference,
  seedReadyReference,
  type SeededReference,
} from '../test-harness/reference/seed';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';
import { en } from '../src/server/messages/catalogs/en';
import {
  PRODUCT_PAGE_HTML,
  PRODUCT_PAGE_PATH,
} from '../src/server/ai/test-harness/recordings/product-page';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraftEditor: {
    objects(): Obj[];
    edit(changes: Array<{ id: string; value: unknown }>): string[];
  };
  __ezdraftPlan: {
    handle: {
      setView(v: { x: number; y: number; ppi: number }): void;
      modelToScreen(p: { x: number; y: number }): { x: number; y: number };
    };
  };
};
type SignIn = (email: string) => Promise<unknown>;

const tid = (page: Page, id: string): Locator => page.getByTestId(id);
// EZD-3068: Takeoff and Plan are header tabs.
const viewTab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });
const REGION_ATTR = 'data-ezd2131-region';
// A region is at most this tall, so centred on the iPad screen (820 px) it is whole on the screen.
const REGION_MAX = 440;

function repoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) throw new Error('no pnpm-workspace.yaml above ' + process.cwd());
    dir = up;
  }
}

// Checks every visible control under `root` with expectTouchTargets, region by region; returns the count checked
// (a copy of ezd-2129-ipad-3d-panel-touch-targets.spec.ts).
async function expectAllTouchTargets(
  page: Page,
  root: Locator,
  max: number = REGION_MAX,
): Promise<number> {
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
        // EZD-3099: a control whose container is already taller than a region (a table row in a long table body)
        // is a region by itself, so it is scrolled into view and measured whole, not clipped by its scroll view.
        const parent = t.parentElement ?? rootEl;
        let region: Element = parent.getBoundingClientRect().height > max ? t : parent;
        let up = region.parentElement;
        while (up && rootEl.contains(up) && up.getBoundingClientRect().height <= max) {
          region = up;
          up = up.parentElement;
        }
        chosen.add(region);
      }
      // Keep the outermost regions only, so no control is checked twice.
      const outer = [...chosen].filter((r) => ![...chosen].some((o) => o !== r && o.contains(r)));
      document.querySelectorAll(`[${attr}]`).forEach((e) => e.removeAttribute(attr));
      outer.forEach((r, i) => r.setAttribute(attr, String(i)));
      return { total: targets.length, regions: outer.length };
    },
    { selector: TOUCH_TARGET_SELECTOR, attr: REGION_ATTR, max },
  );
  expect(total, 'controls on the panel').toBeGreaterThan(0);
  let checked = 0;
  for (let i = 0; i < regions; i++) {
    const region = page.locator(`[${REGION_ATTR}="${i}"]`);
    await region.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
    checked += await expectTouchTargets(page, region, { includeRoot: true });
  }
  expect(checked, 'every control was checked').toBe(total);
  return checked;
}

const sizeOf = (l: Locator) =>
  l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { width: r.width, height: r.height };
  });

// The test browser draws a scrollbar over a scrolling panel's right edge, and while it is drawn it takes the taps on
// the last pixels of the controls there (EZD-2129's spec measured the same). An iPad's own scrollbar takes no taps,
// so the test turns the scrollbars off; nothing else of the page is changed.
async function hideScrollbars(page: Page) {
  await page.addStyleTag({ content: '* { scrollbar-width: none !important; }' });
}

// On a touch screen the left panel starts folded (EZD-2029); the control below the rail opens it. On the desktop
// it is open already.
async function openLeftPanel(page: Page) {
  const toggle = page.getByRole('button', {
    name: en['common.shell.left_panel_toggle'],
    exact: true,
  });
  if ((await toggle.count()) > 0 && (await toggle.getAttribute('aria-expanded')) === 'false')
    await toggle.click();
  await expect(page.locator('[data-shell-region="left-panel"]')).toBeVisible();
}

// ---- Reference (reference-markup.spec.ts): fixture S with the fixture architect DXF as a ready reference.
const seededRefs: SeededReference[] = [];
const markupProjects: string[] = [];

async function referenceMode(page: Page, signInAs: SignIn) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, [
    'view_projects',
    'edit_model',
    'add_markup',
    'upload_references',
  ]);
  seededRefs.push(await seedReadyReference(adminDb(), { tenantId: tenant, projectId: ids.P1 }));
  markupProjects.push(ids.P1);
  await signInAs(user.email);
  await page.goto(`/projects/${ids.P1}`);
  await expectEditorReady(page);
  await expect(
    page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
  ).toBeAttached({ timeout: 60_000 });
  // Shift+R (the rail button may sit in the rail's overflow for an editor's longer rail).
  await page.keyboard.press('Shift+R');
  await expect(tid(page, 'markup-layer')).toBeVisible();
  // The middle of the canvas region shows model (120, 80), the middle of the drawing, at 2 px per inch.
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  await page.evaluate((v) => (window as unknown as Win).__ezdraftPlan.handle.setView(v), {
    x: 0,
    y: 0,
    ppi: 2,
  });
  const o = await page.evaluate(() =>
    (window as unknown as Win).__ezdraftPlan.handle.modelToScreen({ x: 120, y: 80 }),
  );
  return { middle: { x: box.x + box.width / 2, y: box.y + box.height / 2 }, at: o, box };
}

// A comment placed with the Comment tool by a press on the canvas; returns the pin.
async function addComment(page: Page, at: { x: number; y: number }, text: string) {
  await expect(tid(page, 'markup-tool-comment')).toBeEnabled({ timeout: 15_000 });
  await tid(page, 'markup-tool-comment').click();
  await page.mouse.move(at.x, at.y);
  await page.mouse.click(at.x, at.y);
  await expect(tid(page, 'markup-form')).toBeVisible();
  await tid(page, 'markup-input').fill(text);
}

async function postComment(page: Page) {
  const saved = page.waitForResponse(
    (r) => r.request().method() === 'POST' && /\/markups$/.test(new URL(r.url()).pathname),
  );
  await tid(page, 'markup-post').click();
  expect((await saved).status()).toBe(201);
  await expect(tid(page, 'markup-layer')).toHaveAttribute('data-busy', 'false');
  const pin = page.locator('[data-testid^="markup-pin-"]');
  await expect(pin).toHaveCount(1);
  return pin;
}

// ---- Takeoff (takeoff-screen.spec.ts): a closed 144 x 120 Kitchen with its four New walls.
async function takeoffTab(page: Page, signInAs: SignIn) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, [
    'view_projects',
    'edit_model',
    'export',
    'see_company_costs',
  ]);
  await signInAs(user.email);
  await page.goto(`/projects/${ids.P1}`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
    timeout: 30_000,
  });
  const level = await page.evaluate(() => {
    const floor = (window as unknown as Win).__ezdraftEditor
      .objects()
      .find((o) => o.type === 'floor');
    if (!floor) throw new Error('no floor');
    return floor.id;
  });
  const ring: Point[] = [
    { x: 0, y: 0 },
    { x: 144, y: 0 },
    { x: 144, y: 120 },
    { x: 0, y: 120 },
  ];
  const walls = ring.map((start, i) => {
    const made = createWallData({
      start,
      end: ring[(i + 1) % 4]!,
      level,
      thicknessSide: 'right',
      status: 'new',
    });
    if (!made.ok) throw new Error('wall data');
    return {
      id: crypto.randomUUID(),
      value: { type: 'wall', schemaVersion: CURRENT_SCHEMA_VERSION, data: made.data },
    };
  });
  const room = {
    id: crypto.randomUUID(),
    value: {
      type: 'room',
      schemaVersion: CURRENT_SCHEMA_VERSION,
      data: {
        geometry: { boundary: ring },
        status: 'new',
        level,
        attributes: newRoomAttributes('Kitchen'),
        closureOverride: null,
      },
    },
  };
  await page.evaluate((c) => (window as unknown as Win).__ezdraftEditor.edit(c), [...walls, room]);
  await viewTab(page, 'Takeoff').click();
  await openLeftPanel(page);
  await expect(tid(page, 'takeoff-table')).toBeVisible({ timeout: 30_000 });
  await expect(tid(page, 'takeoff-line').first()).toBeVisible({ timeout: 30_000 });
}

// ---- Catalog (catalog-add-product-confirm.spec.ts, catalog-price-refresh.spec.ts).
let server: http.Server;
let base = '';

async function catalogDrawer(page: Page, signInAs: SignIn) {
  const tenant = await createTenant();
  const [project] = await createProjects(tenant, 1);
  const member = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, member.membershipId, [
    'view_projects',
    'edit_catalog',
    'see_company_costs',
    'see_sell_prices',
  ]);
  // One faucet snapshotted to the project, with a finished price check that waits for Accept or Reject.
  const [item] = await harnessSql()<{ id: string }[]>`
    insert into public.catalog_item (tenant_id, category, subcategory, name, brand, finish, unit_cost, markup_pct,
      sell_price, source_url)
    values (${tenant}::uuid, 'plumbing_fixtures', 'faucet', 'Pull-down faucet', 'Shop', 'Matte black', 200, 35, 270,
      'https://shop.example.com/p')
    returning id`;
  await harnessSql()`
    insert into public.project_price_snapshot (tenant_id, project_id, catalog_item_id, unit_cost, sell_price)
    values (${tenant}::uuid, ${project!}::uuid, ${item!.id}::uuid, 200, 270)`;
  const [job] = await harnessSql()<{ id: string }[]>`
    insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, created_by)
    values (${tenant}::uuid, ${project!}::uuid, 'ai_read', '{}'::jsonb, 'done', 3, ${member.appUserId}::uuid)
    returning id`;
  await harnessSql()`
    insert into public.catalog_price_check (tenant_id, project_id, catalog_item_id, job_id, read_unit_cost)
    values (${tenant}::uuid, ${project!}::uuid, ${item!.id}::uuid, ${job!.id}::uuid, 289)`;
  await signInAs(member.email);
  await page.goto(`/dev/catalog?view=drawer&project=${project!}`);
  await expect(tid(page, 'catalog-drawer')).toBeVisible();
}

async function openAddProduct(page: Page) {
  await tid(page, 'catalog-drawer-add-product').click();
  await expect(tid(page, 'add-product-card')).toBeVisible();
}

async function readRecordedPage(page: Page) {
  await tid(page, 'add-product-url').fill(`${base}${PRODUCT_PAGE_PATH}`);
  await tid(page, 'add-product-url').press('Enter');
  await expect(tid(page, 'add-product-status')).toHaveAttribute('data-state', 'done', {
    timeout: 30_000,
  });
}

test.describe('EZD-2131 Reference, Takeoff and catalog card touch targets of at least 44 px on iPad', () => {
  test.beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url === PRODUCT_PAGE_PATH) {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end(PRODUCT_PAGE_HTML);
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  test.afterAll(async () => {
    try {
      await new Promise<void>((done) => server.close(() => done()));
      for (const p of markupProjects)
        await harnessSql()`delete from public.markup where project_id = ${p}::uuid`;
      for (const s of seededRefs) await removeSeededReference(adminDb(), s);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'AC-EZD-2131-1 AC-EZD-2131-2 the Reference panel, dialog, markup pins and markup controls are at least 44 px @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(240_000);
      const { middle } = await referenceMode(page, signInAs);
      await hideScrollbars(page);

      // The layout select at the top of the canvas (the fixture has Model and two layouts). On the iPad the open
      // left panel lies over the canvas's left edge, so the select is measured before the panel is opened.
      const layout = tid(page, 'reference-layout');
      await expect(layout).toBeVisible();
      expect(await expectTouchTargets(page, layout.locator('xpath=..'))).toBe(1);
      await openLeftPanel(page);
      await expect(tid(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');

      // Layers tab: every row's eye, colour and name buttons, and the opacity slider.
      const layers = tid(page, 'reference-layers');
      await expect(layers).toBeVisible();
      const rows = await tid(page, 'reference-layer-list').getByRole('listitem').count();
      expect(rows).toBeGreaterThan(0);
      // The tab's list scrolls in less than half the screen, so it is measured row by row.
      expect(await expectAllTouchTargets(page, layers, 200)).toBeGreaterThanOrEqual(rows * 3 + 1);

      // A chosen layer: the action box (the options button, the role select and Convert, the slider), then its menu.
      await tid(page, 'reference-layer-list')
        .locator('[data-testid^="reference-select-"]')
        .first()
        .click();
      const action = tid(page, 'reference-action-box');
      await expect(action).toBeVisible();
      await expect(tid(page, 'reference-convert-role')).toBeVisible();
      expect(await expectAllTouchTargets(page, action)).toBeGreaterThanOrEqual(3);
      await tid(page, 'reference-options').click();
      const menu = tid(page, 'reference-options-menu');
      await expect(menu).toBeVisible();
      expect(await expectTouchTargets(page, menu)).toBeGreaterThanOrEqual(4);
      await page.keyboard.press('Escape');
      await expect(menu).toHaveCount(0);
      // On a touch screen Escape also folds the left panel.
      await openLeftPanel(page);

      // Files tab: the alignment's method buttons, boxes and floor select, Convert and Upload new version.
      await tid(page, 'reference-tab-files').click();
      const files = tid(page, 'reference-files');
      await expect(files).toBeVisible();
      await expect(tid(page, 'reference-upload-version')).toBeVisible();
      expect(await expectAllTouchTargets(page, files, 200)).toBeGreaterThanOrEqual(2);

      // Upload new version: the dialog's two boxes, Cancel and the upload button.
      await tid(page, 'reference-upload-input').setInputFiles(
        path.join(repoRoot(), 'fixtures/synthetic/architect-plan.dxf'),
      );
      const dialog = tid(page, 'reference-upload-dialog');
      await expect(dialog).toBeVisible();
      expect(await expectTouchTargets(page, dialog)).toBe(4);
      await tid(page, 'reference-upload-cancel').click();
      await expect(dialog).toHaveCount(0);

      // The comment box with Cancel and Post, then the pin with its bubble's Edit and Delete.
      await addComment(page, middle, 'Hold 42" aisle to range run');
      expect(await expectTouchTargets(page, tid(page, 'markup-form'))).toBe(3);
      const pin = await postComment(page);
      await tid(page, 'markup-tool-pick').click();
      const anchor = pin.locator('xpath=..');
      expect(await expectTouchTargets(page, anchor)).toBe(1);
      await pin.click();
      await expect(tid(page, 'markup-bubble')).toBeVisible();
      await expect(tid(page, 'markup-edit')).toBeVisible();
      await expect(tid(page, 'markup-delete')).toBeVisible();
      expect(await expectTouchTargets(page, anchor)).toBe(3);
      // AC-2: the pin is drawn 22 x 22 as before; its tap area is the invisible touch.hitArea.
      expect(await sizeOf(pin)).toEqual({ width: 22, height: 22 });
      expect(
        await pin.evaluate((el) => {
          const after = getComputedStyle(el, '::after');
          return {
            position: getComputedStyle(el).position,
            content: after.content,
            background: after.backgroundColor,
            width: after.width,
            height: after.height,
          };
        }),
      ).toEqual({
        position: 'absolute',
        content: '""',
        background: 'rgba(0, 0, 0, 0)',
        width: '44px',
        height: '44px',
      });
      await pin.click();
      await expect(tid(page, 'markup-bubble')).toHaveCount(0);

      // Markup tab: the comment's row.
      await tid(page, 'reference-tab-markup').click();
      const group = tid(page, 'reference-markup-group-comment');
      await expect(group.locator('[data-kind]')).toHaveCount(1);
      expect(await expectAllTouchTargets(page, group)).toBe(1);

      // The markup tool bar (six tools and Convert), then Convert's bar with Send to Import review.
      const bar = tid(page, 'markup-layer').getByRole('toolbar');
      expect(await expectTouchTargets(page, bar)).toBe(7);
      await tid(page, 'markup-tool-convert').click();
      const convert = tid(page, 'convert-bar');
      await expect(convert).toBeVisible();
      expect(await expectTouchTargets(page, convert)).toBe(1);
    },
  );

  test(
    'AC-EZD-2131-1 the Takeoff panel, table and inspector controls are at least 44 px @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(240_000);
      await takeoffTab(page, signInAs);
      await hideScrollbars(page);

      // The table: Export CSV and every line.
      const lines = await tid(page, 'takeoff-line').count();
      expect(await expectAllTouchTargets(page, tid(page, 'takeoff-table'))).toBeGreaterThanOrEqual(
        lines,
      );

      // A line's inspector: Show on plan and the waste box.
      await tid(page, 'takeoff-line').first().click();
      await expect(tid(page, 'takeoff-inspector-line')).toBeVisible();
      await expect(tid(page, 'takeoff-show-on-plan')).toBeVisible();
      expect(
        await expectAllTouchTargets(page, tid(page, 'takeoff-inspector')),
      ).toBeGreaterThanOrEqual(1);

      // EZD-3068: Show on plan chooses the Plan tab; the Takeoff tab brings the screen back.
      await tid(page, 'takeoff-show-on-plan').click();
      await expect(tid(page, 'takeoff-table')).toHaveCount(0);
      await expect(viewTab(page, 'Plan')).toHaveAttribute('aria-current', 'page');
      await viewTab(page, 'Takeoff').click();
      await openLeftPanel(page);

      // The left panel part: the source select, All rooms and the room, All trades, a tick box per trade and the
      // note's link (EZD-3068: the Takeoff screen's own left panel).
      const panel = tid(page, 'takeoff-panel');
      await expect(panel).toBeVisible();
      const rooms = await tid(page, 'takeoff-room').count();
      const trades = await tid(page, 'takeoff-trade').count();
      expect(rooms).toBeGreaterThan(0);
      expect(trades).toBeGreaterThan(0);
      // No material has a waste factor yet, so the note with its link to Defaults shows too.
      await expect(tid(page, 'takeoff-no-waste').getByRole('link')).toBeVisible();
      expect(await expectAllTouchTargets(page, panel)).toBe(4 + rooms + trades);
    },
  );

  test(
    'AC-EZD-2131-1 AC-EZD-2131-2 the Add product and item detail card controls and the price-source dots are at least 44 px @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(240_000);
      await catalogDrawer(page, signInAs);
      await hideScrollbars(page);
      await openAddProduct(page);
      const card = tid(page, 'add-product-card');

      // Link mode before a read: Close, the three mode tabs and the link box.
      expect(await expectAllTouchTargets(page, card)).toBeGreaterThanOrEqual(5);
      // Paste text: the text box and Read.
      await tid(page, 'add-product-mode-text').click();
      await expect(tid(page, 'add-product-read-text')).toBeVisible();
      expect(await expectAllTouchTargets(page, card)).toBeGreaterThanOrEqual(6);
      // Screenshot: the Choose chip.
      await tid(page, 'add-product-mode-screenshot').click();
      await expect(tid(page, 'add-product-screenshot-choose')).toBeVisible();
      expect(await expectAllTouchTargets(page, card)).toBeGreaterThanOrEqual(5);

      // A read page: the field boxes, the amber and red dots, the file chips and the footer's buttons.
      await tid(page, 'add-product-mode-link').click();
      await readRecordedPage(page);
      const dot = tid(page, 'add-product-dot-size');
      await expect(dot).toHaveAttribute('data-level', 'check');
      await expect(tid(page, 'add-product-dot-leadTime')).toHaveAttribute('data-level', 'guess');
      await expect(tid(page, 'add-product-add')).toBeVisible();
      await expect(tid(page, 'add-product-add-place')).toBeVisible();
      expect(await expectAllTouchTargets(page, card)).toBeGreaterThanOrEqual(16);
      // AC-2: a dot is drawn in its 24 x 24 box as before; its tap area is the invisible touch.hitArea.
      expect(await sizeOf(dot)).toEqual({ width: 24, height: 24 });
      expect(
        await dot.evaluate((el) => {
          const after = getComputedStyle(el, '::after');
          return {
            content: after.content,
            background: after.backgroundColor,
            width: after.width,
            height: after.height,
          };
        }),
      ).toEqual({ content: '""', background: 'rgba(0, 0, 0, 0)', width: '44px', height: '44px' });
      await tid(page, 'add-product-close').click();
      await expect(card).toHaveCount(0);

      // The item detail: the star and Close, the boxes, Refresh prices, Reject and Accept, Delete and Save changes.
      await tid(page, 'catalog-drawer-category-plumbing_fixtures').click();
      await tid(page, 'catalog-drawer-card').filter({ hasText: 'Pull-down faucet' }).click();
      const detail = tid(page, 'item-detail-card');
      await expect(tid(page, 'item-detail-name')).toHaveText('Pull-down faucet');
      await expect(detail.getByTestId('price-check-accept')).toBeVisible();
      await expect(detail.getByTestId('price-check-reject')).toBeVisible();
      await expect(tid(page, 'item-detail-star')).toBeVisible();
      await expect(tid(page, 'item-detail-save')).toBeVisible();
      expect(await expectAllTouchTargets(page, detail)).toBeGreaterThanOrEqual(8);
      // Delete asks in the footer: Cancel and Delete.
      await tid(page, 'item-detail-delete').click();
      await expect(tid(page, 'item-detail-delete-yes')).toBeVisible();
      expect(
        await expectTouchTargets(page, tid(page, 'item-detail-footer')),
      ).toBeGreaterThanOrEqual(2);
    },
  );

  test('AC-EZD-2131-3 with a mouse the same controls keep the sizes their CSS gives', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(300_000);
    // Reference: the pin is 22 x 22 with no tap area around it, and Post has no minimum size.
    const { middle } = await referenceMode(page, signInAs);
    await addComment(page, middle, 'Check the header size');
    // Post: 12 px text with 4 px padding above and below (Markup.module.css .post), no 44 px minimum.
    expect(
      await tid(page, 'markup-post').evaluate((el) => getComputedStyle(el).minHeight),
    ).not.toBe('44px');
    expect((await sizeOf(tid(page, 'markup-post'))).height).toBeLessThan(44);
    const pin = await postComment(page);
    expect(await sizeOf(pin)).toEqual({ width: 22, height: 22 });
    expect(await pin.evaluate((el) => getComputedStyle(el, '::after').content)).toBe('none');

    // Takeoff: the source select and a room button are 36 px high.
    await takeoffTab(page, signInAs);
    expect((await sizeOf(tid(page, 'takeoff-source'))).height).toBe(36);
    expect((await sizeOf(tid(page, 'takeoff-room').first())).height).toBe(36);

    // The Add product card: Close 34 px, a mode tab 32 px, the Screenshot chip 30 px, Read 32 px, a dot 24 x 24.
    await catalogDrawer(page, signInAs);
    await openAddProduct(page);
    expect((await sizeOf(tid(page, 'add-product-close'))).height).toBe(34);
    expect((await sizeOf(tid(page, 'add-product-mode-link'))).height).toBe(32);
    await tid(page, 'add-product-mode-text').click();
    expect((await sizeOf(tid(page, 'add-product-read-text'))).height).toBe(32);
    await tid(page, 'add-product-mode-screenshot').click();
    expect((await sizeOf(tid(page, 'add-product-screenshot-choose'))).height).toBe(30);
    await tid(page, 'add-product-mode-link').click();
    await readRecordedPage(page);
    const dot = tid(page, 'add-product-dot-size');
    expect(await sizeOf(dot)).toEqual({ width: 24, height: 24 });
    expect(await dot.evaluate((el) => getComputedStyle(el, '::after').content)).toBe('none');
  });
});
