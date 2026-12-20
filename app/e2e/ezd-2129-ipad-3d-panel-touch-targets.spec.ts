// EZD-2129 (AC-EZD-2129-1, AC-EZD-2129-2; a11y audit 2026-12-11 A12; 11 Non-functional requirements "iPad touch
// targets at least 44 px"): on the iPad profile (1180 x 820, touch) every control of the 3D tab's side panels named
// in the ticket has a tap area of at least 44 x 44 px, measured with the repo's expectTouchTargets over each panel:
// Layers (the opacity and eye buttons, "Show hidden"), Saved views (the rows, the row menu and its items, the rename
// box, the Save view prompt's name box, Cancel and Save), Design options (the group button and its list, the option
// cards, the cost buttons, the cost line boxes and a line's Remove, Duplicate option) and Finish (the tile and
// Remove). A panel taller than the screen is checked region by region, as EZD-2003's spec does. The desktop test
// reads the desktop sizes of a few of the same controls, which this ticket leaves as their CSS gives them: an eye
// button is its bare 18 px icon (Layers3d.module.css .eye: no padding, no border; Layers3d.tsx icon size 18), a row's
// "more" button the same (SavedViews.module.css .more), a saved view's row button 50 px high (.go: 6 px padding top
// and bottom around the 36 px thumbnail with its 1 px border), and the text buttons carry no minimum size and stay
// under 44 px. Each test makes its own company (never tenant 1) with fixture S; the models are copies of
// scene-3d-options.spec.ts and scene-3d-finish.spec.ts. No import.meta or __dirname (lesson L-017).
// AC-EZD-2129-3 (the gate passes): the gate's e2e step (`node scripts/check.mjs`) runs this file on the
// ipad-landscape and desktop projects, after its test step ran src/styles/ezd-2129-touch-css.test.ts.
import {
  CURRENT_SCHEMA_VERSION,
  createWallData,
  newRoomAttributes,
  type Point,
} from '@ezdraft/geometry';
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';
import { en } from '../src/server/messages/catalogs/en';
import { open3dTab } from './helpers/scene-3d';

type Obj = { id: string; type: string; data: Record<string, unknown> };
type Win = {
  __ezdraftEditor: {
    objects(): Obj[];
    edit(changes: Array<{ id: string; value: unknown }>): string[];
  };
  __ezdraft3d?: { ndcOf(p: [number, number, number]): [number, number] };
};
type SignIn = (email: string) => Promise<unknown>;

const tid = (page: Page, id: string): Locator => page.getByTestId(id);
const REGION_ATTR = 'data-ezd2129-region';
// A region is at most this tall, so centred on the iPad screen (820 px) it is whole on the screen.
const REGION_MAX = 440;

// Checks every visible control under `root` with expectTouchTargets, region by region; returns the count checked
// (a copy of ezd-2003-ipad-touch-targets.spec.ts).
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
      // Keep the outermost regions only, so no control is checked twice.
      const outer = [...chosen].filter((r) => ![...chosen].some((o) => o !== r && o.contains(r)));
      document.querySelectorAll(`[${attr}]`).forEach((e) => e.removeAttribute(attr));
      outer.forEach((r, i) => r.setAttribute(attr, String(i)));
      return { total: targets.length, regions: outer.length };
    },
    { selector: TOUCH_TARGET_SELECTOR, attr: REGION_ATTR, max: REGION_MAX },
  );
  expect(total, 'controls on the panel').toBeGreaterThan(0);
  let checked = 0;
  for (let i = 0; i < regions; i++) {
    const region = page.locator(`[${REGION_ATTR}="${i}"]`);
    await region.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
    checked += await expectTouchTargets(page, region);
  }
  expect(checked, 'every control was checked').toBe(total);
  return checked;
}

const sizeOf = (l: Locator) =>
  l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { width: r.width, height: r.height };
  });
const minSizeOf = (l: Locator) =>
  l.evaluate((el) => {
    const cs = getComputedStyle(el);
    return { minWidth: cs.minWidth, minHeight: cs.minHeight };
  });

// With its 44 px rows the panel's list is taller than the panel on the iPad screen, so it scrolls. The test browser
// draws a scrollbar over the list's right edge for a moment after each scroll, and while it is drawn it takes the
// taps on the last 3 px of the eye buttons (measured 41 px wide, on and off). An iPad's own scrollbar takes no taps,
// so the test turns the panel's scrollbar off; nothing else of the page is changed.
async function hidePanelScrollbar(page: Page) {
  await page.addStyleTag({ content: '[data-testid="scene-3d-panel"] { scrollbar-width: none; }' });
}

// On a touch screen the left panel starts folded (EZD-2029); the control below the rail opens it.
async function openLeftPanel(page: Page) {
  await hidePanelScrollbar(page);
  const toggle = page.getByRole('button', {
    name: en['common.shell.left_panel_toggle'],
    exact: true,
  });
  if ((await toggle.getAttribute('aria-expanded')) === 'false') await toggle.click();
  await expect(page.locator('[data-shell-region="left-panel"]')).toBeVisible();
}

async function member(permissions: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, user.membershipId, permissions as never);
  return { tenant, projectId: ids.P1, email: user.email };
}

async function openEditor(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
    timeout: 30_000,
  });
}

// ---- The options model (scene-3d-options.spec.ts): a vaulted room with one beam set and two options, and a second
// option group so the group name is a button with a list.
const ROOM = '40000000-0000-4000-8000-000000002129';
const BEAM = '50000000-0000-4000-8000-000000002129';
const GROUP = '70000000-0000-4000-8000-000000002129';
const GROUP_2 = '70000000-0000-4000-8000-000000002130';

function ringWalls(ring: Point[], status?: 'existing') {
  return ring.map((start, i) => {
    const made = createWallData({
      start,
      end: ring[(i + 1) % 4]!,
      level: crypto.randomUUID(),
      thicknessSide: 'right',
      ...(status ? { status } : {}),
    });
    if (!made.ok) throw new Error('wall data');
    return { data: made.data as unknown as Record<string, unknown> };
  });
}

const beamData = (heightAff: number) => ({
  geometry: { roomId: ROOM, shift: { x: 0, y: 0 } },
  status: 'existing',
  attributes: {
    placement: 'level_in_vault',
    heightAff,
    match: 'custom',
    matchRoomId: null,
    width: 6,
    height: 8,
    layout: { by: 'count', count: 1 },
    length: null,
    direction: 'across_ridge',
    endDetail: 'square',
  },
});

async function optionsScene(page: Page, signInAs: SignIn) {
  const m = await member(['view_projects', 'edit_model', 'see_company_costs']);
  await signInAs(m.email);
  await openEditor(page, m.projectId);
  const ring: Point[] = [
    { x: 0, y: 0 },
    { x: 0, y: 96 },
    { x: 120, y: 96 },
    { x: 120, y: 0 },
  ];
  await page.evaluate(
    ({ version, wallData, room, beamA, beamB, ROOM, BEAM, GROUP, GROUP_2 }) => {
      const w = window as unknown as Win;
      const floor = w.__ezdraftEditor.objects().find((o) => o.type === 'floor');
      if (!floor) throw new Error('no floor');
      const v = (type: string, data: Record<string, unknown>) => ({
        type,
        schemaVersion: version,
        data,
      });
      const option = (
        groupId: string,
        groupName: string,
        label: string,
        name: string,
        modelDelta: unknown[],
      ) =>
        v('design_option', { groupId, groupName, label, name, status: 'draft', modelDelta });
      w.__ezdraftEditor.edit([
        ...wallData.map((d) => ({
          id: crypto.randomUUID(),
          value: v('wall', { ...d.data, level: floor.id }),
        })),
        { id: ROOM, value: v('room', { ...room, level: floor.id }) },
        { id: BEAM, value: v('beam', { ...beamA, level: floor.id }) },
        {
          id: crypto.randomUUID(),
          value: option(GROUP, 'Family room · faux beams', 'A', 'Ridge only', []),
        },
        {
          id: crypto.randomUUID(),
          value: option(GROUP, 'Family room · faux beams', 'B', 'Lower beams', [
            {
              op: 'replace',
              object: { id: BEAM, type: 'beam', data: { ...beamB, level: floor.id } },
            },
          ]),
        },
        { id: crypto.randomUUID(), value: option(GROUP_2, 'Kitchen · island', 'A', 'Long', []) },
        { id: crypto.randomUUID(), value: option(GROUP_2, 'Kitchen · island', 'B', 'Short', []) },
      ]);
    },
    {
      version: CURRENT_SCHEMA_VERSION,
      wallData: ringWalls(ring),
      room: {
        geometry: { boundary: ring },
        status: 'existing',
        attributes: {
          ...newRoomAttributes('Family room'),
          ceilingType: 'vaulted',
          ceiling: {
            heightsBy: 'pitch',
            wallHeights: [],
            pointHeights: [],
            pitch: 4,
            ridge: { start: { x: 0, y: 48 }, end: { x: 120, y: 48 }, height: 112 },
          },
        },
        closureOverride: null,
      },
      beamA: beamData(100),
      beamB: beamData(90),
      ROOM,
      BEAM,
      GROUP,
      GROUP_2,
    },
  );
  await expect(tid(page, 'save-state')).toHaveText('Saved just now', { timeout: 30_000 });
  await open3dTab(page);
  await expect(tid(page, 'scene-3d-options')).toBeVisible();
  await expect(tid(page, 'scene-3d-views')).not.toHaveAttribute('aria-busy', 'true');
}

// ---- The finish model (scene-3d-finish.spec.ts): a 144" x 120" box of four Existing walls, no room, and one paint
// item whose picture a stub answers (CLAUDE.md rule 5).
const PIXEL =
  'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
// A point on the north wall's inside face, high on the wall.
const NORTH_INSIDE: [number, number, number] = [72, 115.5, 80];

async function finishScene(page: Page, signInAs: SignIn) {
  const m = await member(['view_projects', 'edit_model']);
  const [paint] = await harnessSql()<{ id: string }[]>`
    insert into public.catalog_item (tenant_id, category, name)
    values (${m.tenant}::uuid, 'paint', 'Agreeable Gray') returning id`;
  await signInAs(m.email);
  await page.route(`**/api/catalog/${paint!.id}`, (route) =>
    route.fulfill({
      status: 200,
      json: {
        item: {
          id: paint!.id,
          name: 'Agreeable Gray',
          height: null,
          textureUrl: PIXEL,
          thumbUrl: null,
        },
      },
    }),
  );
  await openEditor(page, m.projectId);
  await page.evaluate(
    ({ version, wallData }) => {
      const w = window as unknown as Win;
      const floor = w.__ezdraftEditor.objects().find((o) => o.type === 'floor');
      if (!floor) throw new Error('no floor');
      w.__ezdraftEditor.edit(
        wallData.map((d) => ({
          id: crypto.randomUUID(),
          value: { type: 'wall', schemaVersion: version, data: { ...d.data, level: floor.id } },
        })),
      );
    },
    {
      version: CURRENT_SCHEMA_VERSION,
      wallData: ringWalls(
        [
          { x: 0, y: 120 },
          { x: 144, y: 120 },
          { x: 144, y: 0 },
          { x: 0, y: 0 },
        ],
        'existing',
      ),
    },
  );
  await open3dTab(page);
}

async function pagePoint(page: Page, p: [number, number, number]) {
  const rect = await tid(page, 'scene-3d-surface').boundingBox();
  if (!rect) throw new Error('no 3D surface');
  const [x, y] = await page.evaluate((q) => (window as unknown as Win).__ezdraft3d!.ndcOf(q), p);
  return { x: rect.x + ((x + 1) / 2) * rect.width, y: rect.y + ((1 - y) / 2) * rect.height };
}

// Clicks the north wall's inside face until the Finish section shows it. Under a loaded gate the first click can
// land before the walls are in the drawn scene and pick nothing; a click on empty space changes nothing, so the click
// is made again (never once the wall is picked).
async function pickNorthWall(page: Page) {
  const finish = tid(page, 'scene-3d-finish');
  let at = await pagePoint(page, NORTH_INSIDE);
  await expect(async () => {
    if ((await finish.count()) === 0) {
      at = await pagePoint(page, NORTH_INSIDE);
      await page.mouse.click(at.x, at.y);
    }
    await expect(finish).toHaveAttribute('data-surface', 'right', { timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
  return at;
}

async function saveView(page: Page, name: string) {
  await tid(page, 'scene-3d-save-view').click();
  const field = tid(page, 'scene-3d-save-view-name');
  await expect(field).toBeVisible();
  await field.fill(name);
  await tid(page, 'scene-3d-save-view-submit').click();
  await expect(tid(page, 'scene-3d-save-view-prompt')).toHaveCount(0);
}

test.describe('EZD-2129 3D side panel touch targets of at least 44 px on iPad', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'AC-EZD-2129-1 Layers, Saved views and Design options controls are at least 44 px @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(240_000);
      await optionsScene(page, signInAs);

      // Save view: the prompt's name box, Cancel and Save.
      await tid(page, 'scene-3d-save-view').click();
      const prompt = tid(page, 'scene-3d-save-view-prompt');
      await expect(prompt).toBeVisible();
      await tid(page, 'scene-3d-save-view-name').fill('Kitchen wall');
      expect(await expectTouchTargets(page, prompt)).toBe(3);
      await tid(page, 'scene-3d-save-view-submit').click();
      await expect(prompt).toHaveCount(0);

      // Saved views: the row and its "more" button, the menu's three items, then the rename box.
      await openLeftPanel(page);
      const views = tid(page, 'scene-3d-views');
      const row = views.getByRole('listitem').filter({ hasText: 'Kitchen wall' });
      await expect(row).toBeVisible();
      expect(await expectAllTouchTargets(page, views)).toBe(2);
      await row.getByRole('button', { name: 'Options for Kitchen wall' }).click();
      const menu = page.locator('[data-testid^="scene-3d-view-menu-content-"]');
      await expect(menu.getByRole('menuitem')).toHaveText([
        'Rename',
        'Update to current view',
        'Delete',
      ]);
      expect(await expectTouchTargets(page, menu)).toBe(3);
      await page.getByRole('menuitem', { name: 'Rename' }).click();
      await expect(tid(page, 'scene-3d-view-rename-input')).toBeVisible();
      expect(await expectAllTouchTargets(page, views)).toBe(1);
      await tid(page, 'scene-3d-view-rename-input').press('Enter');
      await expect(tid(page, 'scene-3d-view-rename-input')).toHaveCount(0);

      // Layers: an opacity button and an eye on every row.
      const layers = tid(page, 'scene-3d-layers');
      const rows = await layers.getByRole('listitem').count();
      expect(rows).toBeGreaterThan(0);
      expect(await expectAllTouchTargets(page, layers)).toBe(rows * 2);

      // Design options: the group button and its list, the two cards with their cost buttons, the actions.
      const options = tid(page, 'scene-3d-options');
      const group = tid(page, 'scene-3d-options-group');
      await expect(group).toHaveAttribute('aria-expanded', 'false');
      await expect(tid(page, 'scene-3d-option-cost-A')).toBeVisible();
      await expect(tid(page, 'scene-3d-option-cost-B')).toBeVisible();
      await expect(tid(page, 'scene-3d-option-duplicate')).toBeVisible();
      // The group button, two cards, two cost buttons and Duplicate option (this member may not send to the client).
      expect(await expectAllTouchTargets(page, options)).toBe(6);
      await group.click();
      const list = options.getByRole('list', { name: 'Option groups' });
      await expect(list.getByRole('button')).toHaveCount(2);
      expect(await expectTouchTargets(page, list)).toBe(2);
      await group.click();
      await expect(list).toHaveCount(0);

      // The cost detail: the three boxes and Add, then a line's Remove.
      await tid(page, 'scene-3d-option-cost-A').click();
      const detail = tid(page, 'scene-3d-option-cost-detail');
      await expect(tid(page, 'scene-3d-option-cost-add')).toBeVisible();
      expect(await expectAllTouchTargets(page, detail)).toBe(4);
      await tid(page, 'scene-3d-option-cost-item').fill('Beam wrap');
      await tid(page, 'scene-3d-option-cost-qty').fill('2');
      await tid(page, 'scene-3d-option-cost-unit').fill('10');
      await tid(page, 'scene-3d-option-cost-add').click();
      await expect(tid(page, 'scene-3d-option-cost-line')).toHaveCount(1, { timeout: 30_000 });
      await expect(detail.getByRole('button', { name: 'Remove' })).toBeVisible();
      expect(await expectAllTouchTargets(page, detail)).toBe(5);
      await expectAllTouchTargets(page, options);
      await page.goto('about:blank');
    },
  );

  test(
    'AC-EZD-2129-1 the Finish tile and Remove, and Show hidden, are at least 44 px @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(240_000);
      await finishScene(page, signInAs);
      const at = await pickNorthWall(page);
      const finish = tid(page, 'scene-3d-finish');
      await tid(page, 'scene-3d-finish-tile').click();
      await tid(page, 'catalog-category-paint').click({ timeout: 30_000 });
      await page.getByTestId('catalog-item').filter({ hasText: 'Agreeable Gray' }).click();
      await expect(tid(page, 'scene-3d-finish-name')).toHaveText('Agreeable Gray');
      await expect(tid(page, 'scene-3d-finish-remove')).toBeVisible();
      await expect(tid(page, 'catalog-picker')).toHaveCount(0);
      // The tile and Remove.
      expect(await expectAllTouchTargets(page, finish)).toBe(2);

      // Hide the wall: "Show hidden (1)" under the Layers rows.
      await page.mouse.click(at.x, at.y, { button: 'right' });
      await tid(page, 'scene-3d-menu-hide').click();
      await openLeftPanel(page);
      const show = tid(page, 'scene-3d-show-hidden');
      await expect(show).toHaveText('Show hidden (1)');
      // EZD-3042: the ten model layers make the rows longer than the iPad panel, which scrolls; each row is checked
      // once scrolled into view, as a user reaches it, then Show hidden.
      const layers = tid(page, 'scene-3d-layers');
      const items = layers.getByRole('listitem');
      const rows = await items.count();
      let checked = 0;
      for (let i = 0; i < rows; i++) {
        await items.nth(i).scrollIntoViewIfNeeded();
        checked += await expectAllTouchTargets(page, items.nth(i));
      }
      expect(checked).toBe(rows * 2);
      expect(await expectAllTouchTargets(page, tid(page, 'scene-3d-layers-foot'))).toBe(1);
      await page.goto('about:blank');
    },
  );

  // AC-EZD-2129-2: with a mouse the controls keep the sizes their CSS gives them (see the header), and none of the
  // text buttons has a minimum size.
  test('AC-EZD-2129-2 desktop: the eye, the saved view row and the text buttons keep their desktop sizes', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    await optionsScene(page, signInAs);
    const none = { minWidth: /^(auto|0px)$/, minHeight: /^(auto|0px)$/ };
    const expectNoMinimum = async (l: Locator, name: string) => {
      const min = await minSizeOf(l);
      expect(min.minWidth, `${name} min-width`).toMatch(none.minWidth);
      expect(min.minHeight, `${name} min-height`).toMatch(none.minHeight);
      expect((await sizeOf(l)).height, `${name} height`).toBeLessThan(44);
    };

    // Layers: the eye is its 18 px icon.
    const eye = tid(page, 'scene-3d-layers').locator('[data-testid^="scene-3d-layer-eye-"]').first();
    expect(await sizeOf(eye)).toEqual({ width: 18, height: 18 });

    // Save view: the name box, Cancel and Save.
    await tid(page, 'scene-3d-save-view').click();
    const prompt = tid(page, 'scene-3d-save-view-prompt');
    await expect(prompt).toBeVisible();
    await expectNoMinimum(tid(page, 'scene-3d-save-view-name'), 'name box');
    await expectNoMinimum(prompt.getByRole('button', { name: 'Cancel' }), 'Cancel');
    await expectNoMinimum(tid(page, 'scene-3d-save-view-submit'), 'Save');
    await prompt.getByRole('button', { name: 'Cancel' }).click();
    await saveView(page, 'Kitchen wall');

    // Saved views: the row button is 50 px high; its "more" button is the 18 px icon.
    const row = tid(page, 'scene-3d-views').getByRole('listitem').filter({ hasText: 'Kitchen wall' });
    expect((await sizeOf(row.locator('[data-testid^="scene-3d-view-go-"]'))).height).toBe(50);
    expect(await sizeOf(row.getByRole('button', { name: 'Options for Kitchen wall' }))).toEqual({
      width: 18,
      height: 18,
    });

    // Design options: the group button, a cost button and a link of the group list.
    const options = tid(page, 'scene-3d-options');
    await expectNoMinimum(tid(page, 'scene-3d-options-group'), 'group button');
    await expectNoMinimum(tid(page, 'scene-3d-option-cost-A'), 'cost button');
    expect((await minSizeOf(tid(page, 'scene-3d-option-select-A'))).minHeight).toMatch(
      none.minHeight,
    );
    await tid(page, 'scene-3d-options-group').click();
    const link = options.getByRole('list', { name: 'Option groups' }).getByRole('button').first();
    await expectNoMinimum(link, 'group link');
    await page.goto('about:blank');
  });

  test('AC-EZD-2129-2 desktop: the Finish Remove keeps its desktop size', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    await finishScene(page, signInAs);
    await pickNorthWall(page);
    await tid(page, 'scene-3d-finish-tile').click();
    await tid(page, 'catalog-category-paint').click({ timeout: 30_000 });
    await page.getByTestId('catalog-item').filter({ hasText: 'Agreeable Gray' }).click();
    const remove = tid(page, 'scene-3d-finish-remove');
    await expect(remove).toBeVisible();
    const min = await minSizeOf(remove);
    expect(min.minWidth).toMatch(/^(auto|0px)$/);
    expect(min.minHeight).toMatch(/^(auto|0px)$/);
    expect((await sizeOf(remove)).height).toBeLessThan(44);
    // The tile is 44 px high with a mouse too (Finish3d.module.css .selection min-height: 44px, as before).
    expect((await sizeOf(tid(page, 'scene-3d-finish-tile'))).height).toBeGreaterThanOrEqual(44);
    await page.goto('about:blank');
  });
});
