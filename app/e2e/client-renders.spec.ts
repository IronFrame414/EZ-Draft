// EZD-1203 (AC-EZD-1203-1 "An approved but not client-ready render does not appear"; AC-EZD-1203-5 "a camera-view
// render answers before = null, and the page draws no slider"; S18 Render gallery swipe / dots, Before/after slider;
// vault/build/assumptions/EZD-1203.md Settled rows "Order, swipe and dots", "Before/after slider"; board S18Client).
// The signed-out client link at the board's phone size (390 x 844). Each test makes its own company and a client send
// written through the service-role harness that ticks renders in Storage: a camera-view render K01, a site-photo
// render K02 (with the photo's display copy) and an approved but not client-ready render K03. No live service.
import sharp from 'sharp';
import { randomUUID } from 'node:crypto';
import { newClientToken } from '../src/server/sends/token';
import {
  adminDb,
  cleanup,
  closeHarness,
  createProjects,
  createTenant,
  expect,
  harnessSql,
  test,
} from '../test-harness/e2e/test';

const made: { tenant: string; project: string }[] = [];

async function jpeg(width: number, height: number, background: string): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background } }).jpeg().toBuffer();
}

async function upload(bucket: 'renders' | 'media', path: string, body: Buffer) {
  const up = await adminDb().storage.from(bucket).upload(path, body, { contentType: 'image/jpeg', upsert: true });
  if (up.error) throw up.error;
}

async function gallerySend(opts: { renders: boolean }): Promise<{ token: string; ids: Record<string, string> }> {
  const tenant = await createTenant();
  const [project] = await createProjects(tenant, 1);
  made.push({ tenant, project: project! });
  const sql = harnessSql();
  await sql`update public.tenant set name = 'Worth Properties' where id = ${tenant}::uuid`;
  await sql`update public.project set name = 'Hendricks kitchen' where id = ${project}::uuid`;
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
    values (${project}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, 1, now()) returning id`;
  const ids: Record<string, string> = {};
  if (opts.renders) {
    const [view] = await sql<{ id: string }[]>`
      insert into public.camera_view (tenant_id, project_id, name, mode, position, target, up, fov)
      values (${tenant}::uuid, ${project}::uuid, 'Kitchen', 'orbit', '{60,60,54}', '{60,60,40}', '{0,0,1}', 60)
      returning id`;
    const photo = randomUUID();
    await sql`
      insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
        size_bytes)
      values (${photo}::uuid, ${tenant}::uuid, ${project}::uuid, 'photo', ${`${tenant}/${project}/${photo}`},
        'kitchen.jpg', 'image/jpeg', 1)`;
    await upload('media', `${tenant}/${project}/photo/${photo}.jpg`, await jpeg(800, 600, '#c9b38f'));
    const rows: { key: string; code: string; status: string; view: string | null; photo: string | null }[] = [
      { key: 'view', code: 'K01', status: 'client_ready', view: view!.id, photo: null },
      { key: 'photo', code: 'K02', status: 'client_ready', view: null, photo },
      { key: 'approved', code: 'K03', status: 'approved', view: view!.id, photo: null },
    ];
    let no = 0;
    for (const r of rows) {
      const id = randomUUID();
      ids[r.key] = id;
      const dir = `${tenant}/${project}/${id}`;
      await sql`
        insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, render_no, status, code,
          camera_view_id, site_photo_id, output_path, preview_path, thumb_path)
        values (${id}::uuid, ${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'standard', 'Daylight', ${++no},
          ${r.status}, ${r.code}, ${r.view}::uuid, ${r.photo}::uuid, ${`${dir}/full.png`}, ${`${dir}/1600.jpg`},
          ${`${dir}/400.jpg`})`;
      await upload('renders', `${dir}/1600.jpg`, await jpeg(1600, 1200, '#1f2a44'));
      await upload('renders', `${dir}/400.jpg`, await jpeg(400, 300, '#1f2a44'));
    }
  }
  const { token, hash } = newClientToken();
  // Ticked in reverse code order: the card shows code order.
  const shared = {
    offers: [],
    renders: ['approved', 'photo', 'view']
      .filter((k) => ids[k] !== undefined)
      .map((k) => ({ renderId: ids[k], thumbPath: 'x', previewPath: 'x' })),
  };
  await sql`
    insert into public.sent_package
      (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, shared)
    values (${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'client', '["client@example.test"]'::jsonb, ${hash},
      now() + interval '30 days', ${sql.json(shared)})`;
  return { token, ids };
}

test.afterAll(async () => {
  try {
    for (const m of made) {
      for (const bucket of ['renders', 'media'] as const) {
        const rows = await harnessSql()<{ name: string }[]>`
          select name from storage.objects where bucket_id = ${bucket} and name like ${`${m.tenant}/${m.project}/%`}`;
        if (rows.length > 0) await adminDb().storage.from(bucket).remove(rows.map((r) => r.name));
      }
    }
    await cleanup();
  } finally {
    await closeHarness();
  }
});

test.describe('EZD-1203 client render gallery', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  // EZD-2084 (the drag used to land at 29 now and then; the wait before the drag below is the fix, AC-EZD-2084-1).
  // AC-EZD-2084-2: every check below is as EZD-1203 wrote it (code order, the approved render absent, the S08b label,
  // 400 px dot thumbs, the slider starting at 50, the 5% arrow steps, the drag to 25 moving the handle, not the slide).
  // AC-EZD-2084-3: this is the test run 10 times in a row (--repeat-each 10) at the 390 x 844 touch viewport set above.
  // AC-EZD-2084-4 (the gate passes): the gate's e2e stage runs this test, the one that was failing.
  test('AC-EZD-1203-1 @smoke the card shows the client-ready renders in code order; the approved one does not appear', async ({
    page,
  }) => {
    const { token, ids } = await gallerySend({ renders: true });
    await page.goto(`/c/${token}`);
    const card = page.getByTestId('client-renders');
    await expect(card).toBeVisible();
    const slides = card.getByTestId('client-render-slide');
    await expect(slides).toHaveCount(2);
    await expect(slides.nth(0)).toHaveAttribute('data-render-id', ids.view!);
    await expect(slides.nth(1)).toHaveAttribute('data-render-id', ids.photo!);
    await expect(card.locator(`[data-render-id="${ids.approved}"]`)).toHaveCount(0);
    // AC-EZD-1203-5: the camera-view slide has no slider; its picture loads and carries the S08b label.
    await expect(slides.nth(0).getByRole('slider')).toHaveCount(0);
    await expect(slides.nth(0).getByRole('img', { name: 'K-01' })).toBeVisible();
    await expect
      .poll(() => slides.nth(0).getByRole('img', { name: 'K-01' }).evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBe(1600);
    await expect(slides.nth(0).getByTestId('client-render-label')).toHaveText(
      'AI rendering · For illustration; drawings govern',
    );

    // Two dots; tapping the second shows the site-photo slide with its before/after slider at the middle.
    const dots = card.getByRole('button', { name: /^Show rendering / });
    await expect(dots).toHaveCount(2);
    await expect(dots.nth(0)).toHaveAttribute('aria-current', 'true');
    // Each dot is the render's 400 px thumb (Settled "Image sizes and links").
    await expect
      .poll(() => dots.nth(1).locator('img').evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBe(400);
    await dots.nth(1).click();
    await expect(dots.nth(1)).toHaveAttribute('aria-current', 'true');
    const slider = slides.nth(1).getByRole('slider', { name: 'Before and after' });
    await expect(slider).toBeVisible();
    await expect(slider).toHaveAttribute('aria-valuenow', '50');
    await expect(slides.nth(1).getByText('Before', { exact: true })).toBeVisible();
    await expect(slides.nth(1).getByText('After', { exact: true })).toBeVisible();

    // The arrow keys move the handle 5% when it has focus.
    await slider.focus();
    await page.keyboard.press('ArrowRight');
    await expect(slider).toHaveAttribute('aria-valuenow', '55');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(slider).toHaveAttribute('aria-valuenow', '45');

    // Dragging the handle to the picture's left quarter reveals more of the render.
    // EZD-2084 (AC-EZD-2084-1): the track slides to the second slide over 0.25 s, so the picture box is read only
    // once the slide is in place: its left edge on the carousel's left edge and no slide animation still running.
    await expect
      .poll(() =>
        slides.nth(1).evaluate((el) => {
          const track = el.parentElement!;
          const offset = el.getBoundingClientRect().left - track.parentElement!.getBoundingClientRect().left;
          return Math.abs(offset) < 0.5 && track.getAnimations().length === 0;
        }),
      )
      .toBe(true);
    const box =(await slides.nth(1).getByTestId('client-before-after').boundingBox())!;
    const handle = (await slider.boundingBox())!;
    const y = handle.y + handle.height / 2;
    await slider.dispatchEvent('pointerdown', {
      pointerId: 1,
      pointerType: 'touch',
      clientX: handle.x + handle.width / 2,
      clientY: y,
      isPrimary: true,
    });
    await slider.dispatchEvent('pointermove', { pointerId: 1, pointerType: 'touch', clientX: box.x + box.width / 4, clientY: y });
    await slider.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch', clientX: box.x + box.width / 4, clientY: y });
    await expect(slider).toHaveAttribute('aria-valuenow', '25');
    // The drag moved the handle, not the slide.
    await expect(dots.nth(1)).toHaveAttribute('aria-current', 'true');
  });

  test('EZD-1203 a swipe on the picture moves one slide', async ({ page }) => {
    const { token } = await gallerySend({ renders: true });
    await page.goto(`/c/${token}`);
    const card = page.getByTestId('client-renders');
    const dots = card.getByRole('button', { name: /^Show rendering / });
    await expect(dots).toHaveCount(2);
    const viewport = card.getByTestId('client-render-slide').first().locator('..').locator('..');
    const box = (await viewport.boundingBox())!;
    const y = box.y + box.height / 2;
    await viewport.dispatchEvent('pointerdown', { pointerId: 3, pointerType: 'touch', clientX: box.x + 300, clientY: y });
    await viewport.dispatchEvent('pointerup', { pointerId: 3, pointerType: 'touch', clientX: box.x + 100, clientY: y });
    await expect(dots.nth(1)).toHaveAttribute('aria-current', 'true');
    await viewport.dispatchEvent('pointerdown', { pointerId: 4, pointerType: 'touch', clientX: box.x + 100, clientY: y });
    await viewport.dispatchEvent('pointerup', { pointerId: 4, pointerType: 'touch', clientX: box.x + 300, clientY: y });
    await expect(dots.nth(0)).toHaveAttribute('aria-current', 'true');
  });

  test('EZD-1203 a send with no client-ready render has no render card', async ({ page }) => {
    const { token } = await gallerySend({ renders: false });
    const read = page.waitForResponse((r) => r.url().endsWith('/renders'));
    await page.goto(`/c/${token}`);
    const res = await read;
    expect(res.status()).toBe(200);
    expect(await res.json()).toEqual({ renders: [] });
    await expect(page.getByTestId('client-version')).toBeVisible();
    await expect(page.getByTestId('client-renders')).toHaveCount(0);
  });
});
