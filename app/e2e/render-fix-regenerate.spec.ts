// EZD-1113 (AC-EZD-1113-1 "Fix marked area is disabled until a mask exists"; AC-EZD-1113-2 "Fix, Regenerate and Rerun
// each create a new render with previous_render_id set"; S08b Controls Mark area to fix, Fix marked area, Regenerate,
// Compare to previous; S08 Controls Rerun with tweak; vault/build/assumptions/EZD-1113.md Settled "Fix, Regenerate,
// Rerun"). Untagged, so desktop 1600 x 1000 in Chromium. Each test has its own company with fixture S (P1), the stub
// image model on all three tiers, a saved view, and one finished render of it (K-01, Photoreal) written straight to the
// database and storage. The presses make no live provider call (the stub model, CLAUDE.md rule 5).
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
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

const tid = (page: Page, id: string) => page.getByTestId(id);

function image(width: number, height: number, format: 'png' | 'jpeg'): Promise<Buffer> {
  const s = sharp({ create: { width, height, channels: 3, background: '#2c3e66' } });
  return (format === 'png' ? s.png() : s.jpeg()).toBuffer();
}

async function upload(path: string, body: Buffer, contentType: string) {
  const r = await adminDb().storage.from('renders').upload(path, body, { contentType, upsert: true });
  if (r.error) throw r.error;
}

type Row = {
  id: string;
  code: string | null;
  render_no: number;
  previous_render_id: string | null;
  tier: string;
  instructions: string | null;
  mask: string | null;
  job_id: string | null;
};

async function company(keys: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const projectId = ids.P1;
  const sql = harnessSql();
  await sql`insert into public.render_tier_model (tenant_id, tier, provider, model_id, output_size, cost_usd_per_render)
    values (${tenant}::uuid, 'fast', 'stub', 'stub-image', '1k', 0.03),
           (${tenant}::uuid, 'standard', 'stub', 'stub-image', '1k', 0.06),
           (${tenant}::uuid, 'photoreal', 'stub', 'stub-image', '1k', 0.14)`;
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version)
    values (${projectId}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
  const [view] = await sql<{ id: string }[]>`
    insert into public.camera_view (tenant_id, project_id, name, mode, position, target, up, fov)
    values (${tenant}::uuid, ${projectId}::uuid, 'Kitchen from family room', 'orbit', '{60,60,54}', '{60,60,40}',
      '{0,0,1}', 60)
    returning id`;
  const id = randomUUID();
  const dir = `${tenant}/${projectId}/${id}`;
  await sql`
    insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, instructions, render_no,
      status, camera_view_id, code, name, inputs, output_path, preview_path, thumb_path, cost_usd)
    values (${id}::uuid, ${tenant}::uuid, ${projectId}::uuid, ${v!.id}::uuid, 'photoreal', 'Golden', 'Pendants on', 1,
      'needs_review', ${view!.id}::uuid, 'K01', 'Kitchen from family room',
      ${sql.json({ style: 'Golden', direct: { fromModel: true, taps: [], instruction: 'Pendants on', mask: null } } as never)},
      ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`}, 0.14)`;
  await upload(`${dir}/full.png`, await image(600, 400, 'png'), 'image/png');
  await upload(`${dir}/1600.jpg`, await image(600, 400, 'jpeg'), 'image/jpeg');
  await upload(`${dir}/400.jpg`, await image(300, 200, 'jpeg'), 'image/jpeg');
  await upload(`${dir}/guide.png`, await image(600, 400, 'png'), 'image/png');
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, keys as never);
  return { tenant, projectId, email: m.email, renderId: id };
}

const rowsOf = (tenant: string) =>
  harnessSql()<Row[]>`
    select id, code, render_no, previous_render_id, tier, instructions, mask, job_id from public.render
    where tenant_id = ${tenant}::uuid order by render_no`;

async function imageLoaded(page: Page) {
  const img = tid(page, 'render-image');
  await expect(img).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth), { timeout: 15_000 })
    .toBeGreaterThan(0);
  return img;
}

const ALL = ['view_projects', 'run_fast_renders', 'run_standard_renders', 'run_photoreal_renders'];

test.describe('EZD-1113 Fix and regenerate', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1113-1 Fix marked area is disabled until a mask is painted; AC-EZD-1113-2 Fix makes a new version', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const c = await company([...ALL, 'see_company_costs']);
    await signInAs(c.email);
    await page.goto(`/projects/${c.projectId}/renders/${c.renderId}`);
    const img = await imageLoaded(page);
    await expect(tid(page, 'render-fix')).toHaveText('Fix marked area');
    await expect(tid(page, 'render-fix')).toBeDisabled();
    await expect(tid(page, 'render-regenerate')).toBeEnabled();

    // Mark area to fix: paint a stroke over the image.
    await tid(page, 'render-mark-area').click();
    await expect(tid(page, 'render-mark-area')).toHaveAttribute('aria-pressed', 'true');
    const box = (await img.boundingBox())!;
    await page.mouse.move(box.x + box.width * 0.4, box.y + box.height * 0.4);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.6, box.y + box.height * 0.5, { steps: 6 });
    await page.mouse.up();
    await expect(tid(page, 'render-mask')).toBeVisible();
    await expect(tid(page, 'render-fix')).toBeEnabled();
    // The estimate is the tier's price (See company costs).
    await expect(tid(page, 'render-fix-cost')).toHaveText('Est. $0.14');
    // Clear takes the mask away and Fix is disabled again; paint again.
    await tid(page, 'render-mask-clear').click();
    await expect(tid(page, 'render-fix')).toBeDisabled();
    await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.6, { steps: 6 });
    await page.mouse.up();
    await page.keyboard.press('Escape');
    await expect(tid(page, 'render-mark-area')).toHaveAttribute('aria-pressed', 'false');
    await expect(tid(page, 'render-fix')).toBeEnabled();
    await tid(page, 'render-fix-instruction').fill('hood in plaster');
    await tid(page, 'render-fix').click();

    await expect(page).not.toHaveURL(new RegExp(`/renders/${c.renderId}$`), { timeout: 30_000 });
    const rows = await rowsOf(c.tenant);
    expect(rows).toHaveLength(2);
    const fixed = rows[1]!;
    await expect(page).toHaveURL(new RegExp(`/renders/${fixed.id}$`));
    expect(fixed.previous_render_id).toBe(c.renderId);
    expect(fixed.code).toBe('K01');
    expect(fixed.render_no).toBe(2);
    expect(fixed.tier).toBe('photoreal');
    expect(fixed.instructions).toBe('hood in plaster');
    expect(fixed.mask).toMatch(new RegExp(`/${fixed.id}/mask\\.png$`));
    expect(fixed.job_id).not.toBeNull();
  });

  test('AC-EZD-1113-2 Regenerate makes a new version; Compare shows it beside the previous one', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const c = await company(ALL);
    await signInAs(c.email);
    await page.goto(`/projects/${c.projectId}/renders/${c.renderId}`);
    await imageLoaded(page);
    // No previous render: no Compare.
    await expect(tid(page, 'render-mode-compare')).toHaveCount(0);
    // Without See company costs no estimate is sent.
    await tid(page, 'render-regenerate').click();
    await expect(page).not.toHaveURL(new RegExp(`/renders/${c.renderId}$`), { timeout: 30_000 });
    const rows = await rowsOf(c.tenant);
    expect(rows).toHaveLength(2);
    const again = rows[1]!;
    await expect(page).toHaveURL(new RegExp(`/renders/${again.id}$`));
    expect(again.previous_render_id).toBe(c.renderId);
    expect(again.code).toBe('K01');
    expect(again.render_no).toBe(2);
    expect(again.instructions).toBe('Pendants on');
    expect(again.job_id).not.toBeNull();

    // Compare needs the new version's image. It is written here (as the job would) so the check does not wait on the
    // job runner; whatever the job did, the row ends finished with its preview.
    const dir = `${c.tenant}/${c.projectId}/${again.id}`;
    await upload(`${dir}/1600.jpg`, await image(600, 400, 'jpeg'), 'image/jpeg');
    // Along the render status flow (render_touch): failed → pending → running → needs_review.
    const statusOf = async () =>
      (await harnessSql()<{ status: string }[]>`select status from public.render where id = ${again.id}::uuid`)[0]!
        .status;
    // A finished render has its files (render_done_has_files), so the last move writes them too.
    const NEXT: Record<string, string> = { failed: 'pending', pending: 'running', running: 'needs_review' };
    for (let s = await statusOf(); NEXT[s] !== undefined; s = await statusOf()) {
      await harnessSql()`
        update public.render set status = ${NEXT[s]!},
          output_path = ${`${dir}/full.png`}, preview_path = ${`${dir}/1600.jpg`}, thumb_path = ${`${dir}/400.jpg`}
        where id = ${again.id}::uuid and status = ${s}`;
    }
    await harnessSql()`
      update public.render set preview_path = ${`${dir}/1600.jpg`}
      where id = ${again.id}::uuid`;
    const [finishedRow] = await harnessSql()<{ status: string }[]>`
      select status from public.render where id = ${again.id}::uuid`;
    expect(finishedRow?.status).toBe('needs_review');
    await page.reload();
    await expect(tid(page, 'render-mode-compare')).toBeVisible({ timeout: 30_000 });
    await tid(page, 'render-mode-compare').click();
    await expect(tid(page, 'render-compare')).toBeVisible();
    await expect(tid(page, 'render-compare').getByText('Previous')).toBeVisible();
  });

  test('AC-EZD-1113-2 Rerun with tweak copies the settings into the Render setup and Generate makes a new version', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const c = await company(ALL);
    await signInAs(c.email);
    await page.goto(`/projects/${c.projectId}/renders/${c.renderId}`);
    await imageLoaded(page);
    await tid(page, 'render-rerun').click();
    await expect(page).toHaveURL(new RegExp(`/projects/${c.projectId}\\?view=render$`), { timeout: 60_000 });
    // Step 2 with the render's instruction; the saved view is the angle.
    await expect(tid(page, 'render-instruction')).toHaveValue('Pendants on', { timeout: 60_000 });
    await tid(page, 'render-instruction').fill('Pendants on, brass pulls');
    await expect(tid(page, 'render-generate')).toBeEnabled();
    await tid(page, 'render-generate').click();
    await expect(tid(page, 'render-generate-queued')).toBeVisible({ timeout: 30_000 });
    const rows = await rowsOf(c.tenant);
    expect(rows).toHaveLength(2);
    const rerun = rows[1]!;
    expect(rerun.previous_render_id).toBe(c.renderId);
    expect(rerun.code).toBe('K01');
    expect(rerun.render_no).toBe(2);
    expect(rerun.tier).toBe('photoreal');
    expect(rerun.instructions).toBe('Pendants on, brass pulls');
  });

  test('without the tier render permission Mark area, Fix and Regenerate are hidden', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    const c = await company(['view_projects', 'run_fast_renders']);
    await signInAs(c.email);
    await page.goto(`/projects/${c.projectId}/renders/${c.renderId}`);
    await imageLoaded(page);
    await expect(tid(page, 'render-mark-area')).toHaveCount(0);
    await expect(tid(page, 'render-fix')).toHaveCount(0);
    await expect(tid(page, 'render-regenerate')).toHaveCount(0);
  });
});
