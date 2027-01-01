// EZD-1109 (AC-EZD-1109-1 "Without Run photoreal renders the Photoreal card is absent"; AC-EZD-1109-2 "Generate is
// disabled until an angle is chosen and, when pressed, queues one render whose inputs hold all four directions' data";
// S08 Controls "Quality", "Generate · [$ estimate]"; board S08Render; vault/build/assumptions/EZD-1109.md). Untagged,
// so desktop 1600 x 1000 in Chromium. Each test has its own company with fixture S (P1) and the stub image model on all
// three tiers (Standard at the board's $0.06). A site photo (EZD-1106's HEIC fixture) is the angle; the press makes no
// live provider call (the stub model, CLAUDE.md rule 5).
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const HEIC = 'e2e/fixtures/assistant/photo.heic';
const FINISH = 'Agreeable Gray';

const tid = (page: Page, id: string) => page.getByTestId(id);
const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });

async function company(keys: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const sql = harnessSql();
  await sql`insert into public.render_tier_model (tenant_id, tier, provider, model_id, output_size, cost_usd_per_render)
    values (${tenant}::uuid, 'fast', 'stub', 'stub-image', '1k', 0.03),
           (${tenant}::uuid, 'standard', 'stub', 'stub-image', '1k', 0.06),
           (${tenant}::uuid, 'photoreal', 'stub', 'stub-image', '1k', 0.14)`;
  const [paint] = await sql<{ id: string }[]>`
    insert into public.catalog_item (tenant_id, category, name)
    values (${tenant}::uuid, 'paint', ${FINISH}) returning id`;
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, keys as never);
  return { tenant, projectId: ids.P1, email: m.email, paintId: paint!.id };
}

async function openRender(page: Page, projectId: string) {
  // EZD-3147: the AI path (Angle, Style, site photos), kept for its tests behind render=ai.
  await page.goto(`/projects/${projectId}?render=ai`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
  await tab(page, 'Render').click();
  await expect(tid(page, 'render-angle-panel')).toBeVisible({ timeout: 30_000 });
}

async function choosePhoto(page: Page) {
  await tid(page, 'render-photo-input').setInputFiles(HEIC);
  const before = tid(page, 'render-before');
  await expect(before).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(() => before.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth), {
      timeout: 15_000,
    })
    .toBeGreaterThan(0);
  await expect(tid(page, 'render-style-panel')).toBeVisible({ timeout: 15_000 });
}

/** The screen point of a share of the photo (drawn with object-fit: contain). */
async function photoAt(page: Page, fx: number, fy: number) {
  const b = await tid(page, 'render-before').evaluate((img: HTMLImageElement) => {
    const r = img.getBoundingClientRect();
    return {
      l: r.left,
      t: r.top,
      w: r.width,
      h: r.height,
      nw: img.naturalWidth,
      nh: img.naturalHeight,
    };
  });
  const s = Math.min(b.w / b.nw, b.h / b.nh);
  return {
    x: b.l + (b.w - b.nw * s) / 2 + fx * b.nw * s,
    y: b.t + (b.h - b.nh * s) / 2 + fy * b.nh * s,
  };
}

test.describe('EZD-1109 Tiers and Generate', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1109-1 without Run photoreal renders the Photoreal card is absent', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const c = await company(['view_projects', 'run_fast_renders', 'run_standard_renders']);
    await signInAs(c.email);
    await openRender(page, c.projectId);
    await choosePhoto(page);
    await expect(tid(page, 'render-quality')).toBeVisible();
    await expect(tid(page, 'render-tier-fast')).toContainText('Quick check · ~30 s');
    await expect(tid(page, 'render-tier-standard')).toHaveAttribute('aria-checked', 'true');
    await expect(tid(page, 'render-tier-photoreal')).toHaveCount(0);
    // No See company costs: no dollars, and Generate still works.
    await expect(tid(page, 'render-tier-cost')).toHaveCount(0);
    await expect(tid(page, 'render-generate')).toHaveText('Generate');
    await expect(tid(page, 'render-generate')).toBeEnabled();
    await expect(tid(page, 'render-status-tier')).toContainText('Standard · 1K');
  });

  test('AC-EZD-1109-2 Generate queues one render whose inputs hold all four directions', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const c = await company([
      'view_projects',
      'run_fast_renders',
      'run_standard_renders',
      'run_photoreal_renders',
      'see_company_costs',
    ]);
    await signInAs(c.email);
    await openRender(page, c.projectId);
    // No angle: Steps 2 and 3 are locked and the inspector with Generate is not shown yet.
    await expect(tid(page, 'render-step-generate')).toHaveAttribute('aria-disabled', 'true');
    await expect(tid(page, 'render-generate')).toHaveCount(0);
    await choosePhoto(page);
    await expect(tid(page, 'render-tier-photoreal')).toBeVisible();
    await expect(tid(page, 'render-generate')).toHaveText('Generate · $0.06');

    // Tap a surface and pick a finish.
    await tid(page, 'render-direct-tap-tool').click();
    const tap = await photoAt(page, 0.25, 0.4);
    await page.mouse.click(tap.x, tap.y);
    await tid(page, 'render-finish-picker').getByTestId('catalog-category-paint').click();
    await tid(page, 'render-finish-picker')
      .getByTestId('catalog-item')
      .filter({ hasText: FINISH })
      .click();
    await expect(tid(page, 'render-tap-finish')).toHaveText(FINISH);
    // Type an instruction.
    await tid(page, 'render-direct-type-tool').click();
    await tid(page, 'render-instruction').fill('warm afternoon light');
    // Paint a mask.
    await tid(page, 'render-direct-mask-tool').click();
    const a = await photoAt(page, 0.6, 0.3);
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await page.mouse.move(a.x + 80, a.y + 20, { steps: 6 });
    await page.mouse.up();
    await expect(tid(page, 'render-mask')).toHaveAttribute('data-strokes', '1');
    await tid(page, 'render-direct-model-tool').click();

    await tid(page, 'render-generate').click();
    await expect(tid(page, 'render-generate-queued')).toBeVisible({ timeout: 30_000 });

    const rows = await harnessSql()<
      {
        tier: string;
        style: string;
        instructions: string;
        inputs: Record<string, unknown>;
        mask: string | null;
        job_id: string | null;
      }[]
    >`select tier, style, instructions, inputs, mask, job_id from public.render
      where tenant_id = ${c.tenant}::uuid and project_id = ${c.projectId}::uuid`;
    expect(rows).toHaveLength(1);
    const r = rows[0]!;
    expect(r.tier).toBe('standard');
    expect(r.instructions).toBe('warm afternoon light');
    expect(r.job_id).not.toBeNull();
    expect(r.mask).toMatch(/\/mask\.png$/);
    const direct = r.inputs.direct as {
      fromModel: boolean;
      taps: { finish: { catalogItemId: string; name: string } }[];
      instruction: string;
      mask: { strokes: { mode: string }[] } | null;
    };
    expect(direct.fromModel).toBe(true);
    expect(direct.taps.map((t) => t.finish)).toEqual([{ catalogItemId: c.paintId, name: FINISH }]);
    expect(direct.instruction).toBe('warm afternoon light');
    expect(direct.mask?.strokes.map((k) => k.mode)).toEqual(['paint']);
    expect(r.inputs.style).toBe(r.style);
  });
});

// EZD-3145 (2.5D build spec "Image rules": "Quality levels: Preview (low samples, small size) and Final (full samples,
// 1920 wide or larger)"; AC-EZD-3145-1, -2): a saved view's press is a bundle render, whose quality is exactly Preview or
// Final with no tier name, dollar amount or credit count (even with See company costs); the level chosen is stored in
// render.quality, scene.json is at its size and samples, and the Renders list row shows it.
test.describe('EZD-3145 Preview and Final', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3145-2 a saved view offers Preview and Final; Preview is stored and listed', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const c = await company([
      'view_projects',
      'run_fast_renders',
      'run_standard_renders',
      'run_photoreal_renders',
      'see_company_costs',
    ]);
    await harnessSql()`
      insert into public.camera_view (tenant_id, project_id, name, mode, position, target, up, fov)
      values (${c.tenant}::uuid, ${c.projectId}::uuid, 'Kitchen, fam rm', 'orbit', '{0,-240,96}', '{0,0,48}',
        '{0,0,1}', 60)`;
    await signInAs(c.email);
    await openRender(page, c.projectId);
    const tile = tid(page, 'render-view-tile').filter({ hasText: 'Kitchen, fam rm' });
    await tile.click();
    await expect(tile).toHaveAttribute('aria-pressed', 'true');

    const quality = tid(page, 'render-quality');
    await expect(quality.getByRole('radio')).toHaveText(['Preview', 'Final'], { timeout: 30_000 });
    await expect(tid(page, 'render-quality-final')).toHaveAttribute('aria-checked', 'true');
    await expect(quality.locator('[data-testid^="render-tier-"]')).toHaveCount(0);
    for (const text of ['Fast', 'Standard', 'Photoreal', '$', 'credit']) {
      await expect(quality).not.toContainText(text);
      await expect(tid(page, 'render-generate')).not.toContainText(text);
    }
    await expect(tid(page, 'render-generate')).toHaveText('Generate');
    await expect(tid(page, 'render-status-quality')).toHaveText('QualityFinal');

    await tid(page, 'render-quality-preview').click();
    await expect(tid(page, 'render-quality-preview')).toHaveAttribute('aria-checked', 'true');
    await expect(tid(page, 'render-status-quality')).toHaveText('QualityPreview');
    await tid(page, 'render-generate').click();
    await expect(tid(page, 'render-generate-queued')).toBeVisible({ timeout: 60_000 });

    const rows = await harnessSql()<{ id: string; quality: string | null; kind: string | null }[]>`
      select id, quality, inputs ->> 'renderKind' as kind from public.render
      where tenant_id = ${c.tenant}::uuid and project_id = ${c.projectId}::uuid`;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ quality: 'preview', kind: 'bundle' });
    // scene.json is at Preview's size and samples: under 1920 wide.
    const [file] = await harnessSql()<{ name: string }[]>`select name from storage.objects
      where bucket_id = 'renders' and name like ${`%/${rows[0]!.id}/bundle/scene.json`}`;
    const blob = (await adminDb().storage.from('renders').download(file!.name)).data;
    const scene = JSON.parse(await blob!.text()) as { output: { width: number; samples: number } };
    expect(scene.output.width).toBeLessThan(1920);
    expect(scene.output.samples).toBeGreaterThan(0);
    await expect(page.locator('[data-testid="render-row"][data-render-no="1"]')).toContainText('Preview ·', {
      timeout: 30_000,
    });
  });
});
