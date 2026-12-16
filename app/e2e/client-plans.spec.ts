// EZD-2032 (AC-EZD-2032-2; S18 Page tab: Plans "Read-only viewer of the sheets the contractor shared in this send;
// pinch zoom"; wording "Plans" and "Preparing sheets…" approved on the S18 rows of vault/build/assumptions/EZD-1202.md).
// The signed-out client link at the board's phone size (390 x 844). Each test makes its own company and a client send
// of the permit set written through the service-role harness, with its client_sheet_images job: queued for later
// (the images do not exist yet) or done, with two sheet images in Storage. No live service.
// EZD-1205 (AC-EZD-1205-1 "Shared sheets open"; spec ref "switches the sheet list and the image job to the sheets ticked
// in the Send to client composer (EZD-1215)"): from the Sheets screen the composer sends two of the permit set's sheets
// (A3.0 and A1.0 left ticked); the server's client_sheet_images job images them; the client link's Plans tab lists
// exactly those two, in set order (A1.0 before A3.0, sheet set rules 09h), and each opens in the viewer. Fixture S
// (P1 "bravo", client "Zed Co") in its own company. The send is made at desktop 1600 x 1000, the link opened at 390 x 844.
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { newClientToken } from '../src/server/sends/token';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const SHEETS = [
  { number: 'A0.0', title: 'Cover', width: 2400, height: 1600, thumbWidth: 400, thumbHeight: 267 },
  { number: 'A1.0', title: 'Existing', width: 2400, height: 1600, thumbWidth: 400, thumbHeight: 267 },
];
const made: { tenant: string; project: string }[] = [];

async function webp(width: number, height: number): Promise<Buffer> {
  return sharp({ create: { width, height, channels: 3, background: '#ffffff' } }).webp().toBuffer();
}

async function sheetSend(opts: { images: 'ready' | 'preparing' | 'no_job' | 'no_set' }): Promise<string> {
  const tenant = await createTenant();
  const [project] = await createProjects(tenant, 1);
  made.push({ tenant, project: project! });
  const sql = harnessSql();
  await sql`update public.tenant set name = 'Worth Properties' where id = ${tenant}::uuid`;
  await sql`update public.project set name = 'Hendricks kitchen' where id = ${project}::uuid`;
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
    values (${project}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, 1, now()) returning id`;
  const { token, hash } = newClientToken();
  const kind = opts.images === 'no_set' ? null : 'permit';
  const [pkg] = await sql<{ id: string }[]>`
    insert into public.sent_package
      (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, sheet_set_kind)
    values (${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'client', '["client@example.test"]'::jsonb, ${hash},
      now() + interval '30 days', ${kind}) returning id`;
  if (opts.images === 'preparing') {
    // Queued far ahead, so no runner takes it during the test.
    await sql`insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, run_after)
      values (${tenant}::uuid, ${project}::uuid, 'client_sheet_images', ${sql.json({ sentPackageId: pkg!.id })},
        'queued', 5, now() + interval '1 day')`;
  }
  if (opts.images === 'ready') {
    const dir = `${tenant}/${project}/client-sheets/${pkg!.id}`;
    for (let i = 0; i < SHEETS.length; i++) {
      const nn = String(i + 1).padStart(2, '0');
      for (const [name, w, h] of [
        [`${nn}.webp`, 2400, 1600],
        [`${nn}-thumb.webp`, 400, 267],
      ] as const) {
        const up = await adminDb()
          .storage.from('exports')
          .upload(`${dir}/${name}`, await webp(w, h), { contentType: 'image/webp', upsert: true });
        if (up.error) throw up.error;
      }
    }
    await sql`insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, progress, result)
      values (${tenant}::uuid, ${project}::uuid, 'client_sheet_images', ${sql.json({ sentPackageId: pkg!.id })},
        'done', 5, 100, ${sql.json({ dir, sheets: SHEETS })})`;
  }
  return token;
}

test.afterAll(async () => {
  try {
    for (const m of made) {
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'exports' and name like ${`${m.tenant}/${m.project}/%`}`;
      if (rows.length > 0) await adminDb().storage.from('exports').remove(rows.map((r) => r.name));
    }
    await cleanup();
  } finally {
    await closeHarness();
  }
});

test.describe('EZD-2032 client Plans tab', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  // EZD-2126 (AC-EZD-2126-2; a11y audit 2026-12-11 A9): the opened sheet is a modal dialog (a11y/InlineDialog.tsx).
  test('AC-EZD-2126-2 the open sheet keeps Tab and Shift+Tab inside it; Escape closes it and focus returns to its button', async ({
    page,
  }) => {
    const token = await sheetSend({ images: 'ready' });
    await page.goto(`/c/${token}`);
    await page.getByRole('tab', { name: 'Plans' }).click();
    const opener = page.getByRole('button', { name: 'Open sheet A1.0 Existing' });
    await opener.focus();
    await page.keyboard.press('Enter');
    const viewer = page.getByTestId('client-sheet-viewer');
    await expect(viewer).toBeVisible();
    await expect(viewer).toHaveAttribute('role', 'dialog');
    await expect(viewer).toHaveAttribute('aria-modal', 'true');
    await expect(viewer).toHaveAccessibleName('A1.0 Existing');
    await expect(viewer.getByRole('button', { name: 'Close' })).toBeFocused();

    const inside = () =>
      viewer.evaluate((el) => document.activeElement !== null && document.activeElement !== el && el.contains(document.activeElement));
    // More presses than the sheet has controls, so focus has wrapped at least once each way.
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      expect(await inside(), `Tab ${i + 1}`).toBe(true);
    }
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await inside(), `Shift+Tab ${i + 1}`).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(viewer).toHaveCount(0);
    await expect(opener).toBeFocused();
  });

  test('AC-EZD-2032-2 @smoke the Plans tab lists the set\'s sheets in set order; tapping one opens it with pinch zoom and pan', async ({
    page,
  }) => {
    const token = await sheetSend({ images: 'ready' });
    await page.goto(`/c/${token}`);
    await page.getByRole('tab', { name: 'Plans' }).click();
    await expect(page.getByRole('tab', { name: 'Plans' })).toHaveAttribute('aria-selected', 'true');
    const list = page.getByTestId('client-plans');
    const buttons = list.getByRole('button');
    await expect(buttons).toHaveCount(2);
    await expect(buttons.nth(0)).toHaveAccessibleName('Open sheet A0.0 Cover');
    await expect(buttons.nth(1)).toHaveAccessibleName('Open sheet A1.0 Existing');
    await buttons.nth(1).click();
    const viewer = page.getByTestId('client-sheet-viewer');
    await expect(viewer).toBeVisible();
    await expect(viewer.getByRole('img', { name: 'A1.0 Existing' })).toBeVisible();

    // Pinch: two touch points move apart, so the sheet zooms in.
    const stage = page.getByTestId('client-sheet-stage');
    await expect(stage).toHaveAttribute('data-zoom', '1.00');
    const box = (await stage.boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    await stage.dispatchEvent('pointerdown', { pointerId: 1, pointerType: 'touch', clientX: cx - 20, clientY: cy, isPrimary: true });
    await stage.dispatchEvent('pointerdown', { pointerId: 2, pointerType: 'touch', clientX: cx + 20, clientY: cy });
    await stage.dispatchEvent('pointermove', { pointerId: 2, pointerType: 'touch', clientX: cx + 60, clientY: cy });
    await stage.dispatchEvent('pointerup', { pointerId: 2, pointerType: 'touch', clientX: cx + 60, clientY: cy });
    // 40 px apart to 80 px apart: twice the size.
    await expect(stage).toHaveAttribute('data-zoom', '2.00');
    // Pan: one finger drags the zoomed sheet.
    const zoom = stage.locator('div').first();
    const before = await zoom.evaluate((el) => (el as HTMLElement).style.transform);
    await stage.dispatchEvent('pointermove', { pointerId: 1, pointerType: 'touch', clientX: cx + 10, clientY: cy + 30 });
    await stage.dispatchEvent('pointerup', { pointerId: 1, pointerType: 'touch', clientX: cx + 10, clientY: cy + 30 });
    expect(await zoom.evaluate((el) => (el as HTMLElement).style.transform)).not.toBe(before);

    await viewer.getByRole('button', { name: 'Close' }).click();
    await expect(viewer).toHaveCount(0);
  });

  test('AC-EZD-2032-2 until the images exist the tab shows "Preparing sheets…"', async ({ page }) => {
    const token = await sheetSend({ images: 'preparing' });
    await page.goto(`/c/${token}`);
    await page.getByRole('tab', { name: 'Plans' }).click();
    await expect(page.getByText('Preparing sheets…')).toBeVisible();
  });

  test('AC-EZD-2032-2 a Share from another tab, and a send made before EZD-2032, have no Plans tab', async ({ page }) => {
    for (const images of ['no_set', 'no_job'] as const) {
      const token = await sheetSend({ images });
      await page.goto(`/c/${token}`);
      await expect(page.locator('[data-client-state="active"]')).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Design' })).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Plans' })).toHaveCount(0);
    }
  });
});

test.describe('EZD-1205 Plans tab from the Send to client composer', () => {
  test.use({ viewport: { width: 1600, height: 1000 } });

  const id = (page: Page, testId: string) => page.getByTestId(testId);

  test('AC-EZD-1205-1 the sheets ticked in the composer open on the client Plans tab, and only those', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(240_000);
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    made.push({ tenant, project: ids.P1 });
    const user = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, user.membershipId, ['view_projects', 'edit_model', 'send_to_client'] as never);
    await signInAs(user.email);

    await page.goto(`/projects/${ids.P1}`);
    await expectEditorReady(page);
    await page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Sheets', exact: true }).click();
    await expect(id(page, 'sheets-inspector')).toBeVisible();
    await id(page, 'header-share').click();
    await expect(id(page, 'send-composer')).toHaveAttribute('data-state', 'ready');
    const boxes = id(page, 'send-sheet');
    const count = await boxes.count();
    expect(count).toBeGreaterThan(2);
    for (let i = 0; i < count; i++) {
      const n = await boxes.nth(i).getAttribute('data-number');
      if (n !== 'A1.0' && n !== 'A3.0') await boxes.nth(i).uncheck();
    }
    await id(page, 'send-submit').click();
    await expect(id(page, 'send-dialog')).toHaveAttribute('data-send-state', 'sent');
    const link = (await id(page, 'send-copy-link').getAttribute('data-link')) as string;

    // The client, signed out, on a phone.
    await page.context().clearCookies();
    await page.setViewportSize({ width: 390, height: 844 });
    const list = page.getByTestId('client-plans');
    // The images job runs on the server after the send; the tab shows "Preparing sheets…" until it is done.
    await expect(async () => {
      await page.goto(new URL(link).pathname);
      await page.getByRole('tab', { name: 'Plans' }).click();
      await expect(list.getByRole('button').first()).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 180_000, intervals: [2_000] });
    const buttons = list.getByRole('button');
    await expect(buttons).toHaveCount(2);
    await expect(buttons.nth(0)).toHaveAccessibleName(/^Open sheet A1\.0 /);
    await expect(buttons.nth(1)).toHaveAccessibleName(/^Open sheet A3\.0 /);

    const viewer = page.getByTestId('client-sheet-viewer');
    for (const [i, n] of [[0, 'A1.0'], [1, 'A3.0']] as const) {
      await buttons.nth(i).click();
      await expect(viewer).toBeVisible();
      const img = viewer.getByRole('img', { name: new RegExp(`^${n.replace('.', '\\.')} `) });
      await expect(img).toBeVisible();
      // The sheet image loaded (a signed link that serves the WebP), not a broken image.
      await expect.poll(() => img.evaluate((el) => (el as HTMLImageElement).naturalWidth)).toBe(2400);
      await viewer.getByRole('button', { name: 'Close' }).click();
      await expect(viewer).toHaveCount(0);
    }
  });
});
