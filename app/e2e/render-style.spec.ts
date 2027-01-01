// EZD-1108 (AC-EZD-1108-1 "Each of the four directions stores its inputs on the render setup"; AC-EZD-1108-2 "clicking
// the style tiles makes no network request"; S08 Controls "Style preset tiles", "Direct: From model", "Direct: Tap
// surface", "Direct: Type instruction", "Direct: Paint mask"; board S08Render; vault/build/assumptions/EZD-1108.md).
// Untagged, so desktop 1600 x 1000 in Chromium. Its own company with fixture S (P1) and one paint catalog item; a member
// with View projects and Run fast renders. A site photo is uploaded (EZD-1106's HEIC fixture) as the angle; the Step 2
// inspector's tiles are pressed with no request, then each of the four ways to direct the render is used and the
// setup's render inputs (the preview's data-inputs, what Generate sends, EZD-1109) hold every one of them together.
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const HEIC = 'e2e/fixtures/assistant/photo.heic';
const FINISH = 'Agreeable Gray';

const tid = (page: Page, id: string) => page.getByTestId(id);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });

type Inputs = {
  style?: string;
  instructions?: string | null;
  direct?: {
    fromModel: boolean;
    taps: {
      at: number[];
      frame: { width: number; height: number };
      finish: { catalogItemId: string; name: string };
    }[];
    instruction: string;
    mask: {
      frame: { width: number; height: number };
      strokes: { mode: string; size: number; points: number[][] }[];
    } | null;
  };
};

const inputsOf = async (page: Page): Promise<Inputs> =>
  JSON.parse((await tid(page, 'render-preview').getAttribute('data-inputs')) ?? '{}') as Inputs;

async function openPhoto(
  page: Page,
  signInAs: (email: string) => Promise<unknown>,
): Promise<string> {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, ['view_projects', 'run_fast_renders'] as never);
  const [paint] = await harnessSql()<{ id: string }[]>`
    insert into public.catalog_item (tenant_id, category, name)
    values (${tenant}::uuid, 'paint', ${FINISH}) returning id`;
  await signInAs(m.email);
  // EZD-3147: the AI path (Angle, Style, site photos), kept for its tests behind render=ai.
  await page.goto(`/projects/${ids.P1}?render=ai`);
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
  await expect(tid(page, 'render-style-panel')).toBeVisible({ timeout: 15_000 });
  return paint!.id;
}

/** Where the photo is drawn (object-fit: contain), and its own size. */
async function photoBox(page: Page) {
  const shown = await tid(page, 'render-before').evaluate((img: HTMLImageElement) => {
    const r = img.getBoundingClientRect();
    return {
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
      nw: img.naturalWidth,
      nh: img.naturalHeight,
    };
  });
  const s = Math.min(shown.width / shown.nw, shown.height / shown.nh);
  const ox = shown.left + (shown.width - shown.nw * s) / 2;
  const oy = shown.top + (shown.height - shown.nh * s) / 2;
  /** The screen point of a share of the photo. */
  const at = (fx: number, fy: number) => ({ x: ox + fx * shown.nw * s, y: oy + fy * shown.nh * s });
  return { s, nw: shown.nw, nh: shown.nh, at };
}

test.describe('EZD-1108 Step 2: style and direction', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1108-2 the style tiles select one preset each and make no network request', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    await openPhoto(page, signInAs);
    await expect(tid(page, 'render-style-step')).toHaveText('Step 2 of 3 · photo.heic');
    await expect(tid(page, 'render-style-Daylight')).toHaveAttribute('aria-pressed', 'true');

    const requests: string[] = [];
    page.on('request', (r) => requests.push(r.url()));
    for (const preset of ['Golden', 'Airy', 'Evening', 'Daylight', 'Golden'] as const) {
      await tid(page, `render-style-${preset}`).click();
      await expect(tid(page, `render-style-${preset}`)).toHaveAttribute('aria-pressed', 'true');
      await expect(page.locator('[data-testid^="render-style-"][aria-pressed="true"]')).toHaveCount(
        1,
      );
      await expect(tid(page, 'render-tint')).toHaveAttribute('data-preset', preset);
      await expect(tid(page, 'render-status-style')).toContainText(preset);
      await expect.poll(async () => (await inputsOf(page)).style).toBe(preset);
    }
    expect(requests.filter((u) => !u.startsWith('data:') && !u.startsWith('blob:'))).toEqual([]);
  });

  test('AC-EZD-1108-1 each of the four directions stores its inputs on the render setup', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(150_000);
    const paintId = await openPhoto(page, signInAs);
    const photo = await photoBox(page);

    // From model: the default, always in the inputs.
    await expect(tid(page, 'render-direct-model-tool')).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(async () => (await inputsOf(page)).direct?.fromModel).toBe(true);

    // Tap a surface: a tap on the photo, then a finish from the catalog picker.
    await tid(page, 'render-direct-tap-tool').click();
    const tap = photo.at(0.25, 0.4);
    await page.mouse.click(tap.x, tap.y);
    await expect(tid(page, 'render-finish-picker')).toBeVisible();
    await tid(page, 'render-finish-picker').getByTestId('catalog-category-paint').click();
    await tid(page, 'render-finish-picker')
      .getByTestId('catalog-item')
      .filter({ hasText: FINISH })
      .click();
    await expect(tid(page, 'render-finish-picker')).toHaveCount(0);
    await expect(tid(page, 'render-tap-finish')).toHaveText(FINISH);
    await expect.poll(async () => (await inputsOf(page)).direct?.taps.length).toBe(1);
    const [stored] = (await inputsOf(page)).direct!.taps;
    expect(stored!.finish).toEqual({ catalogItemId: paintId, name: FINISH });
    expect(stored!.frame).toEqual({ width: photo.nw, height: photo.nh });
    // In the photo's own pixels, within a screen pixel.
    expect(Math.abs(stored!.at[0]! - 0.25 * photo.nw)).toBeLessThanOrEqual(1 / photo.s);
    expect(Math.abs(stored!.at[1]! - 0.4 * photo.nh)).toBeLessThanOrEqual(1 / photo.s);

    // Type an instruction.
    await tid(page, 'render-direct-type-tool').click();
    await tid(page, 'render-instruction').fill('warm afternoon light');
    await expect
      .poll(async () => (await inputsOf(page)).direct?.instruction)
      .toBe('warm afternoon light');
    expect((await inputsOf(page)).instructions).toBe('warm afternoon light');

    // Paint a mask: one painted stroke, then one erased.
    await tid(page, 'render-direct-mask-tool').click();
    const a = photo.at(0.6, 0.3);
    const b = photo.at(0.8, 0.35);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(b.x, b.y, { steps: 8 });
    await page.mouse.up();
    await expect(tid(page, 'render-mask')).toHaveAttribute('data-strokes', '1');
    await tid(page, 'render-brush-erase').click();
    const c = photo.at(0.7, 0.32);
    await page.mouse.move(c.x, c.y);
    await page.mouse.down();
    await page.mouse.move(c.x + 10, c.y, { steps: 3 });
    await page.mouse.up();
    await expect
      .poll(async () => (await inputsOf(page)).direct?.mask?.strokes.map((k) => k.mode))
      .toEqual(['paint', 'erase']);
    const mask = (await inputsOf(page)).direct!.mask!;
    expect(mask.frame).toEqual({ width: photo.nw, height: photo.nh });
    expect(Math.abs(mask.strokes[0]!.points[0]![0]! - 0.6 * photo.nw)).toBeLessThanOrEqual(
      1 / photo.s,
    );
    expect(mask.strokes[0]!.points.length).toBeGreaterThan(1);

    // Back to From model: all four are kept together.
    await tid(page, 'render-direct-model-tool').click();
    const all = (await inputsOf(page)).direct!;
    expect(all.fromModel).toBe(true);
    expect(all.taps).toHaveLength(1);
    expect(all.instruction).toBe('warm afternoon light');
    expect(all.mask?.strokes).toHaveLength(2);
  });
});
