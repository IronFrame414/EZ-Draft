// EZD-2142 (AC-EZD-2142-1, -2, -3; Q-0927, extends Q-0904; audit 2026-12-11 A5): from 744 px wide, in portrait and
// landscape, field measure shows the drawing on the left and the wall field and keypad on the right with nothing
// scrolled off screen, at 744 x 1133 (iPad mini upright), 768 x 1024, 820 x 1180 (iPad upright) and 1180 x 820 (iPad
// sideways). Keypad keys stay at least 44 px. Below 744 px (743 x 1024), and on a phone held sideways (844 x 390,
// the phone layout of lib/device/device-layout.ts), the layout is the phone board's single column. Each test makes
// its own company (never tenant 1). L-shape lengths are the board's Family room (S17bFieldMeasure): wall B 9' 0 1/2".
// AC-EZD-2142-4 (the gate passes): the gate's e2e stage (scripts/check.mjs) runs this file and the changed
// ezd-2026-field-measure-wide.spec.ts with every other browser test; the gate is green only when they all pass.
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

async function setup() {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  await harnessSql()`update public.project set name = 'Kitchen remodel' where id = ${project}::uuid`;
  const a = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, a.membershipId, ['view_projects', 'send_field_measurement']);
  return { project, a };
}

type Box = { x: number; y: number; width: number; height: number };

async function box(l: Locator): Promise<Box> {
  const b = await l.boundingBox();
  if (b === null) throw new Error('not shown');
  return b;
}

const parts = (page: Page) => ({
  drawing: page.getByTestId('shape-canvas').locator('svg'),
  shapes: page.getByRole('button', { name: 'L-shape' }),
  chips: page.getByRole('group', { name: 'Rooms', exact: true }),
  wall: page.locator('[data-field="wall"]'),
  ceiling: page.locator('[data-field="ceiling"]'),
  keypad: page.getByTestId('keypad'),
  hint: page.getByTestId('walls-done'),
});

// How far the page and the phone frame's main region have scrolled, and how far they could scroll.
async function scrollState(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector('[data-phone-region="main"]') as HTMLElement;
    const doc = document.scrollingElement as HTMLElement;
    return {
      mainTop: main.scrollTop,
      mainOver: main.scrollHeight - main.clientHeight,
      docTop: doc.scrollTop,
      docOver: doc.scrollHeight - window.innerHeight,
    };
  });
}

async function openLShape(page: Page, project: string) {
  await page.goto(`/projects/${project}/field-measure`);
  await page.getByRole('button', { name: 'L-shape' }).click();
  await expect(page.getByRole('button', { name: /^Wall A(, |$)/ })).toHaveAttribute('aria-pressed', 'true');
}

// Taps the middle of what is on screen now, so nothing is scrolled into view first (locator.tap would scroll).
async function tapInPlace(page: Page, l: Locator) {
  const b = await box(l);
  await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
}

const IPAD_SIZES = [
  { width: 744, height: 1133 },
  { width: 768, height: 1024 },
  { width: 820, height: 1180 },
  { width: 1180, height: 820 },
];

test.describe('EZD-2142 Field measure side by side on any iPad, either way up', () => {
  test.afterAll(async () => {
    await cleanup();
    await closeHarness();
  });

  for (const size of IPAD_SIZES) {
    test(
      `EZD-2142 at ${size.width}x${size.height} the drawing is on the left, the wall field and keypad on the right, nothing off screen (AC-EZD-2142-1)`,
      { tag: ['@ipad'] },
      async ({ page, signInAs }) => {
        const { project, a } = await setup();
        await page.setViewportSize(size);
        await signInAs(a.email);
        await openLShape(page, project);

        const p = parts(page);
        const drawing = await box(p.drawing);
        const right = {
          chips: await box(p.chips),
          wall: await box(p.wall),
          ceiling: await box(p.ceiling),
          hint: await box(p.hint),
          keypad: await box(p.keypad),
        };
        const all = { drawing, shapes: await box(p.shapes), ...right };
        for (const [name, b] of Object.entries(all)) {
          expect(b.x, `${name} left edge`).toBeGreaterThanOrEqual(0);
          expect(b.y, `${name} top edge`).toBeGreaterThanOrEqual(0);
          expect(b.x + b.width, `${name} right edge`).toBeLessThanOrEqual(size.width);
          expect(b.y + b.height, `${name} bottom edge`).toBeLessThanOrEqual(size.height);
        }
        // Drawing on the left: every right-hand part starts right of the drawing's right edge.
        for (const [name, b] of Object.entries(right)) {
          expect(b.x, `${name} is right of the drawing`).toBeGreaterThanOrEqual(drawing.x + drawing.width);
        }
        // The right column keeps the board's order: chips, the fields side by side, the hint line, the keypad.
        expect(right.wall.y).toBeGreaterThanOrEqual(right.chips.y + right.chips.height);
        expect(right.ceiling.y).toBe(right.wall.y);
        expect(right.hint.y).toBeGreaterThanOrEqual(right.wall.y + right.wall.height);
        expect(right.keypad.y).toBeGreaterThanOrEqual(right.hint.y + right.hint.height);
        const s = await scrollState(page);
        expect(s.mainOver, 'the screen region does not scroll').toBeLessThanOrEqual(0);
        expect(s.docOver, 'the page does not scroll').toBeLessThanOrEqual(0);

        // Tapping a wall letter, then typing on the keypad, needs no scrolling.
        await tapInPlace(page, page.getByRole('button', { name: /^Wall B(, |$)/ }));
        await expect(page.getByRole('button', { name: /^Wall B(, |$)/ })).toHaveAttribute(
          'aria-pressed',
          'true',
        );
        for (const k of ['9', "'", '0', '1/2']) {
          await tapInPlace(page, p.keypad.locator(`[data-key=${JSON.stringify(k)}]`));
        }
        await expect(p.wall).toContainText('Wall B');
        await expect(p.wall).toContainText(`9' 0 1/2`);
        expect(await scrollState(page)).toEqual({ mainTop: 0, mainOver: s.mainOver, docTop: 0, docOver: s.docOver });
      },
    );

    test(
      `EZD-2142 at ${size.width}x${size.height} every keypad key and control is at least 44 px (AC-EZD-2142-3)`,
      { tag: ['@ipad'] },
      async ({ page, signInAs }) => {
        const { project, a } = await setup();
        await page.setViewportSize(size);
        await signInAs(a.email);
        await openLShape(page, project);

        const keys = page.getByTestId('keypad').locator('[data-key]');
        const count = await keys.count();
        // S17b Controls: ten digits, ', ", 1/2, 1/4, 1/8, 1/16, space, backspace and Next wall.
        expect(count).toBeGreaterThanOrEqual(19);
        for (let i = 0; i < count; i += 1) {
          const key = keys.nth(i);
          const b = await box(key);
          const name = (await key.getAttribute('data-key')) ?? String(i);
          expect(b.width, `key ${name} width`).toBeGreaterThanOrEqual(44);
          expect(b.height, `key ${name} height`).toBeGreaterThanOrEqual(44);
        }
        // All of it is on screen (AC-EZD-2142-1), so one check covers every other control too.
        const checked = await expectTouchTargets(page, page.getByTestId('field-measure'));
        expect(checked).toBeGreaterThan(0);
      },
    );
  }

  // Not side by side: the phone board's single column, canvas across the screen and everything else below it.
  for (const size of [
    { width: 743, height: 1024 },
    { width: 844, height: 390 },
  ]) {
    test(
      `EZD-2142 at ${size.width}x${size.height} the layout is the phone's single column (AC-EZD-2142-2)`,
      { tag: ['@ipad'] },
      async ({ page, signInAs }) => {
        const { project, a } = await setup();
        await page.setViewportSize(size);
        await signInAs(a.email);
        await openLShape(page, project);

        const p = parts(page);
        const drawing = await box(p.drawing);
        const wall = await box(p.wall);
        const ceiling = await box(p.ceiling);
        const hint = await box(p.hint);
        const keypad = await box(p.keypad);
        // Body padding 14 px each side, canvas card padding 8 px and border 1 px: the drawing is width - 46 px wide.
        expect(drawing.width).toBeCloseTo(size.width - 46, 0);
        expect(wall.y).toBeGreaterThanOrEqual(drawing.y + drawing.height);
        expect(ceiling.y).toBe(wall.y);
        expect(hint.y).toBeGreaterThanOrEqual(wall.y + wall.height);
        expect(keypad.y).toBeGreaterThanOrEqual(hint.y + hint.height);
        // The keypad runs edge to edge (margin -14 px across the body padding).
        expect(keypad.x).toBeCloseTo(0, 0);
        expect(keypad.width).toBeCloseTo(size.width, 0);
      },
    );
  }
});
