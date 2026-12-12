// EZD-2141 (Q-0926; AC-EZD-2141-1, AC-EZD-2141-2, AC-EZD-2141-3; audit 2026-12-11 A4): on a screen larger than a
// phone the field pack's plan canvas (Plan, Measure and Photo tabs) fills the height left after the header, the tab
// bar and one row of the sheet, and the drawing fits it; a phone keeps the 420 px canvas.
// Expected boxes come from the decision, not from the page: the canvas starts under the header (on Measure, under the
// Field measure button's row, which this ticket leaves as it was) and ends 80 px above the tab bar (one sheet row: the
// sheet's top and one 44 px control; vault/build/assumptions/EZD-2141.md); the drawing (SVG, aspect kept) fills the
// canvas, so one of its sides spans the canvas. The 1 px canvas border and half-pixel layout give the 2 px allowance.
// A crew member of a company of its own (never tenant 1) opens a pack seeded with the 12' 6" x 10' 6" kitchen of
// field-pack/plan/test-model.ts, as field-pack-plan.spec.ts. No import.meta or __dirname (L-017).
// AC-EZD-2141-4 (the gate passes): the gate's e2e stage (scripts/check.mjs) runs this file in the iPad and phone
// projects, and its unit step runs field-pack/plan/field-plan-tablet-css.test.ts; a wrong canvas height on either
// kind of screen fails the gate here.
import type { Locator, Page } from '@playwright/test';
import {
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
import { F1, seededStored } from '../src/field-pack/plan/test-model';
import { seedFieldPack } from './fixtures/field-pack';

const CREW = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'];

const IPAD = [
  { width: 1180, height: 820 },
  { width: 820, height: 1180 },
  { width: 768, height: 1024 },
];
const PHONE = { width: 390, height: 844 };

// One row of the sheet under the canvas.
const SHEET_ROW = 80;
const NEAR = 2;

const TABS = [
  { name: 'Plan', svg: 'field-plan-svg' },
  { name: 'Measure', svg: 'measure-svg' },
  { name: 'Photo', svg: 'photo-svg' },
] as const;

type Box = { x: number; y: number; width: number; height: number };

async function setup() {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  await seedFieldPack(harnessSql(), {
    tenantId: tenant,
    projectId: project,
    rooms: [],
    floor: F1,
    objects: seededStored().filter((o) => o.id !== F1),
  });
  const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
  await setPermissions(tenant, crew.membershipId, CREW as never);
  return { project, crew };
}

async function box(locator: Locator): Promise<Box> {
  const b = await locator.boundingBox();
  if (b === null) throw new Error('no box');
  return b;
}

// EZD-324: WebKit reports a media-query change in its next rendering update; wait for it.
const nextFrame = (page: Page): Promise<void> =>
  page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => resolve())));

const header = (page: Page) => page.locator('[data-phone-region="header"]');
const main = (page: Page) => page.locator('[data-phone-region="main"]');
const tabBar = (page: Page) => page.getByRole('tablist');
const canvas = (page: Page) => page.getByTestId('field-plan-canvas');

async function hitAtCenter(locator: Locator): Promise<boolean> {
  const b = await box(locator);
  return locator.evaluate(
    (el, p) => {
      const found = document.elementFromPoint(p.x, p.y);
      return found !== null && el.contains(found);
    },
    { x: b.x + b.width / 2, y: b.y + b.height / 2 },
  );
}

// The drawing's own size on screen: its view box at the scale the browser drew it with.
const drawn = (svg: Locator) =>
  svg.evaluate((el) => {
    const s = el as SVGSVGElement;
    const m = s.getScreenCTM();
    if (m === null) throw new Error('no screen matrix');
    const v = s.viewBox.baseVal;
    return { width: v.width * m.a, height: v.height * m.d, left: v.x * m.a + m.e, top: v.y * m.d + m.f };
  });

async function openTab(page: Page, tab: (typeof TABS)[number]) {
  await page.getByRole('tab', { name: tab.name }).click();
  await expect(page.getByTestId(tab.svg)).toBeVisible();
  await main(page).evaluate((el) => el.scrollTo(0, 0));
  await nextFrame(page);
}

test.describe('EZD-2141 field pack plan on an iPad', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'AC-EZD-2141-1 the Plan, Measure and Photo canvases fill the free height and the drawing fits',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      const { project, crew } = await setup();
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      for (const size of IPAD) {
        await page.setViewportSize(size);
        await nextFrame(page);
        for (const tab of TABS) {
          const at = `${tab.name} at ${size.width}x${size.height}`;
          await openTab(page, tab);
          // On Measure the Field measure button's row (the link's parent) stands between the header and the canvas.
          const entryRow = page.getByTestId('field-measure-entry').locator('xpath=..');
          const above = tab.name === 'Measure' ? await box(entryRow) : null;
          const head = await box(header(page));
          const bar = await box(tabBar(page));
          if (above !== null) {
            expect(Math.abs(above.y - (head.y + head.height)), `${at}: button row under the header`).toBeLessThanOrEqual(NEAR);
          }
          const top = above === null ? head.y + head.height : above.y + above.height;
          const bottom = bar.y - SHEET_ROW;
          await expect
            .poll(async () => Math.abs((await box(canvas(page))).height - (bottom - top)), {
              message: `${at}: canvas height is the free height`,
            })
            .toBeLessThanOrEqual(NEAR);
          const c = await box(canvas(page));
          expect(Math.abs(c.y - top), `${at}: canvas starts under the header`).toBeLessThanOrEqual(NEAR);
          expect(Math.abs(c.y + c.height - bottom), `${at}: canvas ends one sheet row above the tab bar`).toBeLessThanOrEqual(NEAR);
          expect(Math.abs(c.x), `${at}: canvas starts at the left edge`).toBeLessThanOrEqual(NEAR);
          expect(Math.abs(c.width - size.width), `${at}: canvas is as wide as the screen`).toBeLessThanOrEqual(NEAR);
          // Taller than the phone's 420 px strip at every iPad size (the shortest: 820 px high).
          expect(c.height, `${at}: canvas is taller than the phone strip`).toBeGreaterThan(420);

          // The drawing fits the canvas: all of it inside, and one of its sides spans the canvas.
          const d = await drawn(page.getByTestId(tab.svg));
          expect(d.left, `${at}: drawing left`).toBeGreaterThanOrEqual(c.x - NEAR);
          expect(d.top, `${at}: drawing top`).toBeGreaterThanOrEqual(c.y - NEAR);
          expect(d.left + d.width, `${at}: drawing right`).toBeLessThanOrEqual(c.x + c.width + NEAR);
          expect(d.top + d.height, `${at}: drawing bottom`).toBeLessThanOrEqual(c.y + c.height + NEAR);
          const spans =
            Math.abs(d.width - c.width) <= NEAR || Math.abs(d.height - c.height) <= NEAR;
          expect(spans, `${at}: drawing ${d.width}x${d.height} spans canvas ${c.width}x${c.height}`).toBe(true);
        }
      }
    },
  );

  test(
    'AC-EZD-2141-3 the tab bar, the sheets and the controls stay 44 px and uncovered at the iPad sizes',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      const { project, crew } = await setup();
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      for (const size of IPAD) {
        await page.setViewportSize(size);
        await nextFrame(page);
        for (const tab of TABS) {
          const at = `${tab.name} at ${size.width}x${size.height}`;
          await openTab(page, tab);
          // The header (offline icon, revision badge, room chips) and the tab bar.
          expect(await expectTouchTargets(page, header(page)), `${at}: header controls`).toBeGreaterThan(0);
          expect(await expectTouchTargets(page, tabBar(page)), `${at}: tabs`).toBeGreaterThanOrEqual(5);
          // The canvas's own buttons: Layers at its top right, zoom at its bottom right, inside the canvas.
          const c = await box(canvas(page));
          for (const id of ['layers-button', 'plan-zoom-in', 'plan-zoom-out']) {
            const control = page.getByTestId(id);
            const b = await box(control);
            expect(b.width, `${at}: ${id} width`).toBeGreaterThanOrEqual(44);
            expect(b.height, `${at}: ${id} height`).toBeGreaterThanOrEqual(44);
            expect(b.y, `${at}: ${id} inside the canvas`).toBeGreaterThanOrEqual(c.y);
            expect(b.y + b.height, `${at}: ${id} inside the canvas`).toBeLessThanOrEqual(c.y + c.height);
            expect(await hitAtCenter(control), `${at}: ${id} is not covered`).toBe(true);
          }
          // One row of what is under the canvas shows above the tab bar without scrolling.
          const bar = await box(tabBar(page));
          expect(bar.y - (c.y + c.height), `${at}: room under the canvas`).toBeGreaterThanOrEqual(SHEET_ROW - NEAR);
          // The sheet under the canvas, scrolled into view: every control 44 px and none covered.
          const under =
            tab.name === 'Plan'
              ? page.getByTestId('field-plan').locator('section').first()
              : tab.name === 'Measure'
                ? page.getByTestId('measure-sheet')
                : page.getByTestId('photo-panel').locator('section');
          await under.evaluate((el) => el.scrollIntoView({ block: 'end' }));
          await nextFrame(page);
          // The seeded plan has no elevation rows, so the Plan tab's list may hold no control.
          const controls = await expectTouchTargets(page, under);
          if (tab.name !== 'Plan') expect(controls, `${at}: sheet controls`).toBeGreaterThan(0);
          const u = await box(under);
          expect(u.y + u.height, `${at}: the sheet ends above the tab bar`).toBeLessThanOrEqual(bar.y + NEAR);
        }
        // The Layers bottom sheet over the Plan tab: its close button and switches.
        await openTab(page, TABS[0]);
        await page.getByTestId('layers-button').click();
        const sheet = page.getByTestId('layers-sheet');
        await expect(sheet).toBeVisible();
        expect(
          await expectTouchTargets(page, sheet),
          `Layers sheet at ${size.width}x${size.height}`,
        ).toBeGreaterThan(1);
        await page.getByTestId('layers-close').click();
        await expect(sheet).toHaveCount(0);
      }
    },
  );

  test(
    'AC-EZD-2141-2 a phone keeps the 420 px canvas on the Plan, Measure and Photo tabs',
    { tag: ['@phone'] },
    async ({ page, signInAs }) => {
      const { project, crew } = await setup();
      await signInAs(crew.email);
      await page.setViewportSize(PHONE);
      await page.goto(`/projects/${project}/field`);
      for (const tab of TABS) {
        await openTab(page, tab);
        const c = await box(canvas(page));
        // 420 px and its 1 px bottom border (field-pack/plan/FieldPlan.module.css, board S17Field).
        expect(Math.abs(c.height - 421), `${tab.name}: canvas height ${c.height}`).toBeLessThanOrEqual(1);
        expect(Math.abs(c.width - PHONE.width), `${tab.name}: canvas width`).toBeLessThanOrEqual(1);
      }
      // A phone held sideways is still a phone (under 744 px tall).
      await page.setViewportSize({ width: PHONE.height, height: PHONE.width });
      await nextFrame(page);
      await openTab(page, TABS[0]);
      expect(Math.abs((await box(canvas(page))).height - 421), 'sideways phone').toBeLessThanOrEqual(1);
    },
  );
});
