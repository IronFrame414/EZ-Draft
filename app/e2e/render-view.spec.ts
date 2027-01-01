// EZD-1111 (AC-EZD-1111-1 "Before and Split are disabled for a render with no site photo"; AC-EZD-1111-2 "opening a
// render requests the preview, not the full file"; S08b Controls segment, Zoom, Filmstrip thumbnail, New render, Metadata
// rows; S08b Data shown; phase-11 EZD-1111 "the 1600 px preview shows first and the full file loads only above 100%
// zoom"; vault/build/assumptions/EZD-1111.md). Untagged, so desktop 1600 x 1000 in Chromium. Each test has its own
// company with fixture S (P1) and two finished renders written straight to the database and storage (no render job, no
// provider: CLAUDE.md rule 5): K-01 of an unsaved camera with no site photo, and a site photo render with its display
// copy.
import { randomUUID } from 'node:crypto';
import type { Page, Request } from '@playwright/test';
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

function image(width: number, height: number, background: string, format: 'png' | 'jpeg'): Promise<Buffer> {
  const s = sharp({ create: { width, height, channels: 3, background } });
  return (format === 'png' ? s.png() : s.jpeg()).toBuffer();
}

async function upload(bucket: string, path: string, body: Buffer, contentType: string) {
  const r = await adminDb().storage.from(bucket).upload(path, body, { contentType, upsert: true });
  if (r.error) throw r.error;
}

async function company(keys: string[], createdAt?: string) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const projectId = ids.P1;
  const sql = harnessSql();
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version)
    values (${projectId}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
  const full = await image(2400, 1600, '#2c3e66', 'png');
  const preview = await image(1600, 1067, '#2c3e66', 'jpeg');
  const thumb = await image(400, 267, '#2c3e66', 'jpeg');
  const photo = await image(1200, 800, '#c8a27a', 'jpeg');

  async function render(no: number, sitePhotoId: string | null, code: string): Promise<string> {
    const id = randomUUID();
    const dir = `${tenant}/${projectId}/${id}`;
    await sql`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, instructions, render_no,
        status, site_photo_id, code, name, output_path, preview_path, thumb_path, cost_usd, created_at)
      values (${id}::uuid, ${tenant}::uuid, ${projectId}::uuid, ${v!.id}::uuid, 'photoreal', 'Bright transitional',
        'Pendants on', ${no}, 'needs_review', ${sitePhotoId}::uuid, ${code}, 'Kitchen from family room',
        ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`}, 0.14,
        coalesce(${createdAt ?? null}::timestamptz, now()))`;
    await upload('renders', `${dir}/full.png`, full, 'image/png');
    await upload('renders', `${dir}/1600.jpg`, preview, 'image/jpeg');
    await upload('renders', `${dir}/400.jpg`, thumb, 'image/jpeg');
    return id;
  }

  const photoId = randomUUID();
  await upload('media', `${tenant}/${projectId}/photo/${photoId}.jpg`, photo, 'image/jpeg');
  const noPhoto = await render(1, null, 'K01');
  const withPhoto = await render(2, photoId, 'R01');
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, keys as never);
  return { tenant, projectId, email: m.email, noPhoto, withPhoto };
}

/**
 * EZD-2217: where the render cost shows up in the page HTML, if anywhere. A page-wide search for '0.14' also matched
 * the created time's fraction of a second ('2026-12-22T15:19:30.149492'), so this looks only at money: the cost as the
 * page shows it ('$0.14'), the money fields the page receives in its data (costUsd, fixCostUsd, allowanceLeftUsd,
 * spentUsd, cloudUsd as keys, whatever their value; money-fields.ts responseKeys), and the value 0.14 as a whole number
 * under any key (no digit or dot just before it, no digit just after). A time ('30.149') or an id (no dots) cannot match.
 */
function costSent(html: string): string[] {
  const shown = html.includes('$0.14') ? ['$0.14'] : [];
  const keys = [...html.matchAll(/(?:[cC]ostUsd|allowanceLeftUsd|spentUsd|cloudUsd)\\*"\s*:/g)].map((m) => m[0]);
  const values = [...html.matchAll(/(?<![\d.])0\.14(?!\d)/g)].map(() => 'value 0.14');
  return [...shown, ...keys, ...values];
}

/** Every request the page makes from now on. */
function recordRequests(page: Page): string[] {
  const urls: string[] = [];
  page.on('request', (r: Request) => urls.push(r.url()));
  return urls;
}

async function imageLoaded(page: Page) {
  const img = tid(page, 'render-image');
  await expect(img).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth), { timeout: 15_000 })
    .toBeGreaterThan(0);
  return img;
}

test.describe('EZD-1111 Render view', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1111-1 Before and Split are disabled for a render with no site photo', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    const c = await company(['view_projects', 'run_photoreal_renders']);
    await signInAs(c.email);
    await page.goto(`/projects/${c.projectId}/renders/${c.noPhoto}`);
    await imageLoaded(page);
    await expect(tid(page, 'render-mode-render')).toHaveAttribute('aria-checked', 'true');
    await expect(tid(page, 'render-mode-before')).toBeDisabled();
    await expect(tid(page, 'render-mode-split')).toBeDisabled();
    await expect(tid(page, 'render-mode-render')).toBeEnabled();

    // The site photo render, opened from the filmstrip: Before shows the photo, Split the slider.
    await tid(page, 'render-filmstrip').getByText('R-01 · 1').click();
    await expect(page).toHaveURL(new RegExp(`/renders/${c.withPhoto}$`));
    await imageLoaded(page);
    await expect(tid(page, 'render-mode-before')).toBeEnabled();
    // The tile is a plain link (full page load), and Before is already enabled in the server HTML,
    // so a click can land before the page is interactive. Click again until the photo shows.
    await expect(async () => {
      await tid(page, 'render-mode-before').click();
      await expect(tid(page, 'render-image')).toHaveAttribute('src', /\/sign\/media\/.+\/photo\/.+\.jpg/, {
        timeout: 2_000,
      });
    }).toPass({ timeout: 30_000 });
    await tid(page, 'render-mode-split').click();
    await expect(tid(page, 'render-split')).toBeVisible();
    await expect(tid(page, 'render-split-handle')).toBeAttached();
  });

  test('AC-EZD-1111-2 opening a render requests the preview, not the full file; above 100% the full file loads', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const c = await company(['view_projects', 'run_photoreal_renders', 'see_company_costs']);
    await signInAs(c.email);
    const urls = recordRequests(page);
    await page.goto(`/projects/${c.projectId}/renders/${c.noPhoto}`);
    const img = await imageLoaded(page);
    await expect(img).toHaveAttribute('src', /\/sign\/renders\/.+\/1600\.jpg/);
    expect(urls.some((u) => /\/1600\.jpg/.test(u))).toBe(true);
    expect(urls.filter((u) => /\/full\.png|file=full/.test(u))).toEqual([]);
    await expect(tid(page, 'render-zoom-value')).toHaveText('100%');

    // Zoom out stays on the preview; zoom in above 100% asks for the full file once.
    await tid(page, 'render-zoom-out').click();
    await expect(tid(page, 'render-zoom-value')).toHaveText('75%');
    expect(urls.filter((u) => /\/full\.png|file=full/.test(u))).toEqual([]);
    await tid(page, 'render-zoom-value').click();
    await expect(tid(page, 'render-zoom-value')).toHaveText('100%');
    const asked = page.waitForResponse((r) => r.url().includes('file=full') && r.status() === 200);
    await tid(page, 'render-zoom-in').click();
    await expect(tid(page, 'render-zoom-value')).toHaveText('125%');
    await asked;
    await expect(tid(page, 'render-image')).toHaveAttribute('src', /\/sign\/renders\/.+\/full\.png/);
    await expect(tid(page, 'render-caption')).toContainText('2400 × 1600');

    // S08b Data shown and Decision 5: the inspector rows, the cost for See company costs, the label on the image.
    await expect(tid(page, 'render-subtitle')).toHaveText('K-01 · Render 1 of 1 · Photoreal');
    await expect(tid(page, 'render-meta-style')).toContainText('Bright transitional');
    await expect(tid(page, 'render-meta-instruction')).toContainText('Pendants on');
    await expect(tid(page, 'render-meta-cost')).toContainText('$0.14');
    await expect(tid(page, 'render-label')).toHaveText('AI rendering · For illustration; drawings govern');
    await expect(tid(page, 'render-status')).toHaveText('Needs review');
  });

  test('S08b Decision 5 and Permissions: no cost, no code edit and no New render without the switches', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    // EZD-2217: a created time whose fraction holds 014, so a page-wide '0.14' search cannot pass by luck of the clock.
    const c = await company(['view_projects'], '2026-12-22T15:19:30.149492Z');
    await signInAs(c.email);
    await page.goto(`/projects/${c.projectId}/renders/${c.noPhoto}`);
    await imageLoaded(page);
    await expect(tid(page, 'render-meta-generated')).toBeVisible();
    await expect(tid(page, 'render-meta-cost')).toHaveCount(0);
    await expect(tid(page, 'render-edit-label')).toHaveCount(0);
    await expect(tid(page, 'render-new')).toHaveCount(0);
    // EZD-1116 (S08b Controls Download "Export; hidden without it").
    await expect(tid(page, 'render-download')).toHaveCount(0);
    const html = await page.content();
    // The old check, not.toContain('0.14'), fails on this page with no cost on it: the created time matches.
    expect(html).toContain('15:19:30.149');
    expect(html).toContain('0.14');
    expect(costSent(html)).toEqual([]);
    // EZD-136 (Q-0208): the disclaimer line closes the page (no status bar here).
    await expect(tid(page, 'disclaimer')).toHaveAttribute('data-placement', 'page');
  });

  // EZD-2217 (AC-EZD-2217-3): the no-cost check finds the cost when it is sent, with the same created time.
  test('S08b Decision 5: the cost check finds the cost for a member with See company costs', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const c = await company(['view_projects', 'see_company_costs'], '2026-12-22T15:19:30.149492Z');
    await signInAs(c.email);
    await page.goto(`/projects/${c.projectId}/renders/${c.noPhoto}`);
    await imageLoaded(page);
    await expect(tid(page, 'render-meta-cost')).toContainText('$0.14');
    const found = costSent(await page.content());
    expect(found).toContain('$0.14');
    expect(found.some((k) => k.startsWith('costUsd'))).toBe(true);
    expect(found).toContain('value 0.14');
  });

  test('S08b Data shown: the code is editable and unique; New render opens Render setup', async ({ page, signInAs }) => {
    test.setTimeout(180_000);
    const c = await company(['view_projects', 'run_photoreal_renders']);
    await signInAs(c.email);
    await page.goto(`/projects/${c.projectId}/renders/${c.noPhoto}`);
    await imageLoaded(page);
    await tid(page, 'render-edit-label').click();
    // R-01 belongs to the other angle.
    await tid(page, 'render-code-input').fill('R-01');
    await tid(page, 'render-label-save').click();
    await expect(tid(page, 'render-label-error')).toHaveText('Another angle uses that code.');
    await tid(page, 'render-code-input').fill('k-07');
    await tid(page, 'render-name-input').fill('Island view');
    await tid(page, 'render-label-save').click();
    await expect(tid(page, 'render-subtitle')).toHaveText('K-07 · Render 1 of 1 · Photoreal');
    await expect(tid(page, 'render-title')).toHaveText('Island view');
    await page.reload();
    await expect(tid(page, 'render-subtitle')).toHaveText('K-07 · Render 1 of 1 · Photoreal');

    await tid(page, 'render-new').click();
    await expect(page).toHaveURL(new RegExp(`/projects/${c.projectId}\\?view=render$`));
    // EZD-3147: the Render view of a bundle render opens on its Cameras panel.
    await expect(tid(page, 'render-cameras-panel')).toBeVisible({ timeout: 60_000 });
    // The Renders list's row opens the Render view again.
    await page.getByTestId('render-row-open').filter({ hasText: 'Island view' }).click();
    await expect(page).toHaveURL(new RegExp(`/renders/${c.noPhoto}$`));
  });

  // EZD-1114 (S08b Controls Approve, Mark client-ready, Hide from client, Client visibility note; S08b Decision 9; board
  // S08bRenderView): Approve, then Mark client-ready; the pill, the pair and the note follow, and the status is saved.
  test('S08b Decision 9: Approve, then Mark client-ready, then Hide from client', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    const c = await company(['view_projects', 'approve_renders', 'mark_client_ready']);
    await signInAs(c.email);
    await page.goto(`/projects/${c.projectId}/renders/${c.noPhoto}`);
    await imageLoaded(page);
    await expect(tid(page, 'render-visibility')).toHaveText('Hidden from client until marked client-ready');
    await expect(tid(page, 'render-mark-ready')).toBeDisabled();
    await expect(tid(page, 'render-mark-ready')).toHaveAttribute('title', 'Available after Approve');
    // The server HTML draws Approve enabled; press until the page is interactive and the pill moves.
    await expect(async () => {
      await tid(page, 'render-approve').click();
      await expect(tid(page, 'render-status')).toHaveText('Approved', { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(tid(page, 'render-reject')).toHaveCount(0);
    await expect(tid(page, 'render-mark-ready')).toBeEnabled();
    await tid(page, 'render-mark-ready').click();
    await expect(tid(page, 'render-status')).toHaveText('Client-ready');
    await expect(tid(page, 'render-visibility')).toHaveText('Visible to client');
    await page.reload();
    await expect(tid(page, 'render-status')).toHaveText('Client-ready');
    await expect(async () => {
      await tid(page, 'render-hide').click();
      await expect(tid(page, 'render-status')).toHaveText('Hidden', { timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await expect(tid(page, 'render-visibility')).toHaveText('Hidden from client until marked client-ready');
    await expect(tid(page, 'render-mark-ready')).toBeEnabled();
  });

  // EZD-1116 (AC-EZD-1116-1 "The downloaded image carries the label"; S08b Controls Download; S08b Events emitted
  // "render.downloaded (new) on Download"; vault/build/assumptions/EZD-1116.md Settled "Download": file name
  // "{code} {name}.{ext}", the full output in its stored format). The stored full file is a flat #2c3e66 PNG, so the
  // label is the only part of the download that is not that colour.
  test('AC-EZD-1116-1 the downloaded image carries the label', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    const c = await company(['view_projects', 'export']);
    await signInAs(c.email);
    await page.goto(`/projects/${c.projectId}/renders/${c.noPhoto}`);
    await imageLoaded(page);
    await expect(tid(page, 'render-download')).toBeVisible();
    const [download] = await Promise.all([page.waitForEvent('download'), tid(page, 'render-download').click()]);
    expect(download.suggestedFilename()).toBe('K-01 Kitchen from family room.png');
    const path = await download.path();
    const meta = await sharp(path).metadata();
    expect(meta.format).toBe('png');
    expect([meta.width, meta.height]).toEqual([2400, 1600]);
    const { data, info } = await sharp(path).removeAlpha().raw().toBuffer({ resolveWithObject: true });
    const at = (x: number, y: number) => {
      const i = (y * info.width + x) * 3;
      return [data[i], data[i + 1], data[i + 2]];
    };
    const clean = [0x2c, 0x3e, 0x66];
    // The middle and the top-right corner are untouched; the bottom-left corner, 14 CSS px in at 2.4 px each, is the
    // white pill (34 px in, so 48 px from the left in its padding, 1532 at its middle height).
    expect(at(1200, 800)).toEqual(clean);
    expect(at(2399, 0)).toEqual(clean);
    expect(at(48, 1532)).not.toEqual(clean);
    expect(at(48, 1532)[0]).toBeGreaterThan(230);
    await expect
      .poll(async () => {
        const rows = await harnessSql()<{ n: number }[]>`
          select count(*)::int as n from public.event_log
          where tenant_id = ${c.tenant}::uuid and action = 'render.downloaded'`;
        return rows[0]!.n;
      })
      .toBe(1);
  });
});
