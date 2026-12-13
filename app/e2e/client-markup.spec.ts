// EZD-1216 (Q-0782 "allow client to mark up and add notes. simple pen is all they need"; AC-EZD-1216-1 to -4;
// vault/build/assumptions/EZD-1216.md Settled "The pen on the phone" (Mark up beside Comment; Undo removes the last
// stroke; Clear removes all; the note box and Post, or Cancel; disabled offline and after approval; no shapes, colours
// or eraser), "What the office sees" (the strokes on the render in S08b in the client colour with the client pin, and on
// the sheet page in the Client comments list with the note)). The signed-out client link at the board's phone size
// (390 x 844); each test makes its own company with a client send written through the service-role harness (sheet
// images and render files written straight to Storage; no job runs, no live service: CLAUDE.md rule 5). The project's
// customer is "Pat Hendricks"; the office member holds View projects only.
import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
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
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const tid = (page: Page | Locator, id: string) => page.getByTestId(id);

const SHEETS = [
  { number: 'A0.0', title: 'Cover', width: 2400, height: 1600, thumbWidth: 400, thumbHeight: 267 },
  { number: 'A1.0', title: 'Existing', width: 2400, height: 1600, thumbWidth: 400, thumbHeight: 267 },
];
const made: { bucket: string; names: string[] }[] = [];

async function image(width: number, height: number, kind: 'webp' | 'jpeg' | 'png'): Promise<Buffer> {
  const img = sharp({ create: { width, height, channels: 3, background: '#ffffff' } });
  return kind === 'webp' ? img.webp().toBuffer() : kind === 'png' ? img.png().toBuffer() : img.jpeg().toBuffer();
}

async function upload(bucket: string, name: string, body: Buffer, contentType: string): Promise<void> {
  const up = await adminDb().storage.from(bucket).upload(name, body, { contentType, upsert: true });
  if (up.error) throw up.error;
  made.push({ bucket, names: [name] });
}

/** A company with a customer, a member with View projects, and a live client send of sheets or one render. */
async function clientSend(o: { sheets?: boolean; render?: boolean; approved?: boolean }) {
  const tenant = await createTenant();
  const [project] = await createProjects(tenant, 1);
  const sql = harnessSql();
  const [cust] = await sql<{ id: string }[]>`
    insert into public.customer (tenant_id, name, email)
    values (${tenant}::uuid, 'Pat Hendricks', ${`pat-${randomUUID()}@example.test`}) returning id`;
  await sql`update public.project set customer_id = ${cust!.id}::uuid, name = 'Hendricks kitchen'
    where id = ${project}::uuid`;
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
    values (${project}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, 1, now()) returning id`;
  let renders: { renderId: string; thumbPath: string; previewPath: string }[] = [];
  let renderId = '';
  if (o.render) {
    renderId = randomUUID();
    const dir = `${tenant}/${project}/${renderId}`;
    await sql`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, status, code, name,
        output_path, preview_path, thumb_path, model_checked_at)
      values (${renderId}::uuid, ${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'photoreal', 1, 'client_ready',
        'K01', 'Kitchen from family room', ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`},
        '9999-12-31T00:00:00Z')`;
    await upload('renders', `${dir}/full.png`, await image(2400, 1600, 'png'), 'image/png');
    await upload('renders', `${dir}/1600.jpg`, await image(1600, 1200, 'jpeg'), 'image/jpeg');
    await upload('renders', `${dir}/400.jpg`, await image(400, 300, 'jpeg'), 'image/jpeg');
    renders = [{ renderId, thumbPath: 'x', previewPath: 'x' }];
  }
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, ['view_projects'] as never);
  const { token, hash } = newClientToken();
  const [pkg] = await sql<{ id: string }[]>`
    insert into public.sent_package
      (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, shared, created_by,
        sheet_set_kind)
    values (${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'client', '["pat@example.test"]'::jsonb, ${hash},
      now() + interval '30 days', ${sql.json({ offers: [], renders })}, ${m.appUserId}::uuid,
      ${o.sheets ? 'permit' : null})
    returning id`;
  if (o.sheets) {
    const dir = `${tenant}/${project}/client-sheets/${pkg!.id}`;
    for (let i = 0; i < SHEETS.length; i++) {
      const nn = String(i + 1).padStart(2, '0');
      await upload('exports', `${dir}/${nn}.webp`, await image(2400, 1600, 'webp'), 'image/webp');
      await upload('exports', `${dir}/${nn}-thumb.webp`, await image(400, 267, 'webp'), 'image/webp');
    }
    await sql`insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, progress, result)
      values (${tenant}::uuid, ${project}::uuid, 'client_sheet_images', ${sql.json({ sentPackageId: pkg!.id })},
        'done', 5, 100, ${sql.json({ dir, sheets: SHEETS })})`;
  }
  if (o.approved) {
    await sql`
      insert into public.selection_set (tenant_id, project_id, sent_package_id, model_version_id, items, printed_name,
        verified_email, signature_path, approved_tz)
      values (${tenant}::uuid, ${project}::uuid, ${pkg!.id}::uuid, ${v!.id}::uuid, '[]'::jsonb, 'Pat Hendricks',
        'pat@example.test', ${`${tenant}/${project}/approvals/${randomUUID()}.png`}, 'America/New_York')`;
    await sql`delete from public.job where tenant_id = ${tenant}::uuid and payload ? 'selections'`;
  }
  return { project: project!, renderId, token, email: m.email };
}

/** One stroke with the mouse across the pen surface, through fractions of its box. */
async function draw(page: Page, pen: Locator, points: [number, number][]): Promise<void> {
  const box = (await pen.boundingBox())!;
  const at = ([x, y]: [number, number]) => [box.x + box.width * x, box.y + box.height * y] as const;
  await page.mouse.move(...at(points[0]!));
  await page.mouse.down();
  for (const p of points.slice(1)) await page.mouse.move(...at(p), { steps: 4 });
  await page.mouse.up();
}

test.afterAll(async () => {
  try {
    for (const m of made) await adminDb().storage.from(m.bucket).remove(m.names);
    await cleanup();
  } finally {
    await closeHarness();
  }
});

test.describe('EZD-1216 client pen markup', () => {
  test('AC-EZD-1216-1, AC-EZD-1216-3 two strokes and a note on a shared sheet reach the office Client comments list', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const c = await clientSend({ sheets: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/c/${c.token}`);
    await page.getByRole('tab', { name: 'Plans' }).click();
    await page.getByRole('button', { name: 'Open sheet A1.0 Existing' }).click();
    const viewer = tid(page, 'client-sheet-viewer');
    await expect(viewer.getByRole('img', { name: 'A1.0 Existing' })).toBeVisible();

    // Mark up sits beside Comment under the sheet.
    const markup = tid(viewer, 'client-markup');
    await expect(markup).toHaveText('Mark up');
    await expect(tid(viewer, 'client-comment')).toBeVisible();
    await markup.click();
    await expect(markup).toHaveAttribute('aria-pressed', 'true');
    const panel = tid(viewer, 'client-pen-panel');
    await expect(panel).toContainText('Draw on the image');
    // One colour and one width: the panel offers Undo, Clear, Cancel and Post, and no shape, colour or eraser.
    await expect(panel.getByRole('button')).toHaveText(['Undo', 'Clear', 'Cancel', 'Post']);
    await expect(tid(panel, 'client-pen-post')).toBeDisabled();

    const pen = tid(viewer, 'client-pen');
    const strokes = tid(viewer, 'client-pen-strokes-stroke');
    await draw(page, pen, [[0.2, 0.2], [0.4, 0.3], [0.6, 0.2]]);
    await draw(page, pen, [[0.3, 0.6], [0.5, 0.7]]);
    await draw(page, pen, [[0.7, 0.7], [0.8, 0.8]]);
    await expect(strokes).toHaveCount(3);
    // Undo removes only the last stroke.
    await tid(panel, 'client-pen-undo').click();
    await expect(strokes).toHaveCount(2);
    // Clear removes all.
    await tid(panel, 'client-pen-clear').click();
    await expect(strokes).toHaveCount(0);
    await expect(tid(panel, 'client-pen-post')).toBeDisabled();

    await draw(page, pen, [[0.2, 0.2], [0.4, 0.3], [0.6, 0.2]]);
    await draw(page, pen, [[0.3, 0.6], [0.5, 0.7]]);
    await expect(strokes).toHaveCount(2);
    for (const s of await strokes.all()) {
      await expect(s).toHaveAttribute('stroke', 'var(--ez-red)');
      await expect(s).toHaveAttribute('stroke-width', '3');
    }
    await tid(panel, 'client-pen-note').fill('Move the door here');
    await tid(panel, 'client-pen-post').click();
    await expect(panel).toHaveCount(0);
    await expect(tid(viewer, 'client-comment-strokes-stroke')).toHaveCount(2);
    await expect(tid(viewer, 'client-comment-item')).toContainText('You Move the door here');

    const [row] = await harnessSql()<{ strokes: [number, number][][]; pin_xy: number[]; text: string }[]>`
      select strokes, pin_xy, text from public.render_comment where project_id = ${c.project}::uuid`;
    expect(row!.strokes).toHaveLength(2);
    expect(row!.text).toBe('Move the door here');
    expect(row!.pin_xy).toEqual(row!.strokes[0]![0]);
    expect(row!.pin_xy[0]).toBeCloseTo(0.2, 1);
    expect(row!.pin_xy[1]).toBeCloseTo(0.2, 1);

    // The office: the review pill's Client comments line opens the list; the sheet row shows both strokes and the note.
    await page.setViewportSize({ width: 1600, height: 1000 });
    await signInAs(c.email);
    await page.goto(`/projects/${c.project}`);
    await expectEditorReady(page, { timeout: 60_000 });
    await tid(page, 'review-pill').click();
    await tid(page, 'review-group-link').click();
    const listed = tid(page, 'client-comments-row');
    await expect(listed).toHaveCount(1);
    await expect(listed).toContainText('Sheet A1.0 · pin 1');
    await expect(listed).toContainText('Move the door here');
    await expect(tid(listed, 'client-comments-sheet')).toBeVisible();
    await expect(tid(listed, 'client-comments-strokes')).toHaveAttribute('data-stroke-count', '2');
    await expect(tid(listed, 'client-comments-strokes')).toHaveAttribute('aria-label', 'Pat Hendricks');
    await expect(tid(listed, 'client-comments-strokes-stroke')).toHaveCount(2);
  });

  test('AC-EZD-1216-2 strokes on a rendering show on that render in S08b in the client colour with the client name', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const c = await clientSend({ render: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/c/${c.token}`);
    const slide = tid(page, 'client-render-slide').first();
    await expect(slide).toBeVisible();
    // The footer: Mark up beside Comment.
    await tid(page, 'client-markup').click();
    const pen = tid(slide, 'client-pen');
    await draw(page, pen, [[0.3, 0.4], [0.5, 0.5], [0.6, 0.4]]);
    await expect(tid(slide, 'client-pen-strokes-stroke')).toHaveCount(1);
    // A markup with no note posts.
    await tid(page, 'client-pen-post').click();
    await expect(tid(page, 'client-pen-panel')).toHaveCount(0);
    await expect(tid(slide, 'client-comment-strokes-stroke')).toHaveCount(1);
    await expect(tid(slide, 'client-comment-pin')).toHaveText('1');

    await page.setViewportSize({ width: 1600, height: 1000 });
    await signInAs(c.email);
    await page.goto(`/projects/${c.project}/renders/${c.renderId}`);
    const strokes = tid(page, 'render-pin-strokes');
    await expect(strokes).toHaveCount(1, { timeout: 30_000 });
    await expect(strokes).toHaveAttribute('aria-label', 'Pat Hendricks');
    await expect(tid(strokes, 'render-pin-strokes-stroke')).toHaveAttribute('stroke', 'var(--ez-amber)');
    await expect(tid(page, 'render-pin')).toHaveAttribute('data-kind', 'client');
    await expect(tid(page, 'render-comment')).toContainText('Pat Hendricks');
  });

  test('with the pen on, two fingers still pinch the sheet and leave no stroke', async ({ page }) => {
    test.setTimeout(120_000);
    const c = await clientSend({ sheets: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/c/${c.token}`);
    await page.getByRole('tab', { name: 'Plans' }).click();
    await page.getByRole('button', { name: 'Open sheet A1.0 Existing' }).click();
    const viewer = tid(page, 'client-sheet-viewer');
    await expect(viewer.getByRole('img', { name: 'A1.0 Existing' })).toBeVisible();
    await tid(viewer, 'client-markup').click();
    const stage = tid(viewer, 'client-sheet-stage');
    await expect(stage).toHaveAttribute('data-zoom', '1.00');
    const pen = tid(viewer, 'client-pen');
    const box = (await pen.boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    const touch = { pointerType: 'touch', bubbles: true };
    await pen.dispatchEvent('pointerdown', { ...touch, pointerId: 1, clientX: cx - 20, clientY: cy, isPrimary: true });
    await pen.dispatchEvent('pointerdown', { ...touch, pointerId: 2, clientX: cx + 20, clientY: cy });
    await pen.dispatchEvent('pointermove', { ...touch, pointerId: 2, clientX: cx + 60, clientY: cy });
    await pen.dispatchEvent('pointerup', { ...touch, pointerId: 2, clientX: cx + 60, clientY: cy });
    await pen.dispatchEvent('pointerup', { ...touch, pointerId: 1, clientX: cx - 20, clientY: cy });
    // 40 px apart to 80 px apart: twice the size, and the first finger's start was dropped, not kept as a stroke.
    await expect(stage).toHaveAttribute('data-zoom', '2.00');
    await expect(tid(viewer, 'client-pen-strokes-stroke')).toHaveCount(0);
    await expect(tid(viewer, 'client-pen-post')).toBeDisabled();
  });

  test('AC-EZD-1216-4 Mark up is disabled offline and once the send is approved', async ({ page, context }) => {
    test.setTimeout(120_000);
    const open = await clientSend({ render: true });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/c/${open.token}`);
    const markup = tid(page, 'client-markup');
    await expect(markup).toBeEnabled();
    await markup.click();
    await expect(tid(page, 'client-pen-panel')).toBeVisible();
    await context.setOffline(true);
    await expect(markup).toBeDisabled();
    await expect(markup).toHaveText('Connect to mark up');
    await expect(tid(page, 'client-pen-panel')).toHaveCount(0);
    await context.setOffline(false);
    await expect(markup).toHaveText('Mark up');

    const approved = await clientSend({ render: true, approved: true });
    await page.goto(`/c/${approved.token}`);
    await expect(tid(page, 'client-approved')).toBeVisible();
    await expect(tid(page, 'client-markup')).toBeDisabled();
    await expect(tid(page, 'client-markup')).toHaveText('Mark up');
    // Comment stays open after approval (EZD-1204).
    await expect(tid(page, 'client-comment')).toBeEnabled();
  });
});
