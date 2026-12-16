// EZD-1207 (AC-EZD-1207-1 "Choosing B swaps the render to B's"; S18 Option card, Compare; vault/build/assumptions/
// EZD-1207.md Settled rows "Option cards", "Swaps to that option's render", "Compare", AC added -2 to -4; board
// S18Client "Ceiling beams", "Choose one"). The signed-out client link at the board's phone size (390 x 844). Each test
// makes its own company and a client send written through the service-role harness: one option group "Ceiling beams"
// (A Ridge only, B Three beams, C Coffered) with each option's snapshots in the send's folder, and client-ready renders
// of A and B from one camera view (none of C). No live service.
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

async function upload(bucket: 'renders' | 'exports', path: string, body: Buffer) {
  const up = await adminDb().storage.from(bucket).upload(path, body, { contentType: 'image/jpeg', upsert: true });
  if (up.error) throw up.error;
}

type Seeded = { token: string; sendId: string; offerId: string; options: Record<'A' | 'B' | 'C', string>; renders: Record<'A' | 'B', string> };

async function optionSend(): Promise<Seeded> {
  const tenant = await createTenant();
  const [project] = await createProjects(tenant, 1);
  made.push({ tenant, project: project! });
  const sql = harnessSql();
  await sql`update public.tenant set name = 'Worth Properties' where id = ${tenant}::uuid`;
  await sql`update public.project set name = 'Hendricks kitchen' where id = ${project}::uuid`;
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
    values (${project}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, 1, now()) returning id`;
  const group = randomUUID();
  const options = { A: randomUUID(), B: randomUUID(), C: randomUUID() };
  const names = { A: 'Ridge only', B: 'Three beams', C: 'Coffered' } as const;
  for (const l of ['A', 'B', 'C'] as const) {
    await sql`
      insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq)
      values (${project}::uuid, ${options[l]}::uuid, ${tenant}::uuid, 'design_option',
        ${sql.json({ groupId: group, groupName: 'Ceiling beams', label: l, name: names[l], status: 'sent', modelDelta: [] })},
        1, 1)`;
  }
  const [offer] = await sql<{ id: string }[]>`
    insert into public.selection_offer (tenant_id, project_id, kind, subject_id, choices, price_deltas)
    values (${tenant}::uuid, ${project}::uuid, 'option_group', ${group}::uuid,
      ${[options.A, options.B, options.C]}::uuid[], '{0,0,0}'::numeric[]) returning id`;

  const [view] = await sql<{ id: string }[]>`
    insert into public.camera_view (tenant_id, project_id, name, mode, position, target, up, fov)
    values (${tenant}::uuid, ${project}::uuid, 'Kitchen', 'orbit', '{60,60,54}', '{60,60,40}', '{0,0,1}', 60)
    returning id`;
  const renders = { A: randomUUID(), B: randomUUID() };
  const colour = { A: '#7a4b2a', B: '#1f2a44' };
  let no = 0;
  for (const l of ['A', 'B'] as const) {
    const dir = `${tenant}/${project}/${renders[l]}`;
    await sql`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, render_no, status, code,
        camera_view_id, design_option_id, output_path, preview_path, thumb_path)
      values (${renders[l]}::uuid, ${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'standard', 'Daylight', ${++no},
        'client_ready', ${'K0' + no}, ${view!.id}::uuid, ${options[l]}::uuid, ${`${dir}/full.png`}, ${`${dir}/1600.jpg`},
        ${`${dir}/400.jpg`})`;
    await upload('renders', `${dir}/1600.jpg`, await jpeg(1600, 1200, colour[l]));
    await upload('renders', `${dir}/400.jpg`, await jpeg(400, 300, colour[l]));
  }

  const sendId = randomUUID();
  const snap = (l: string, size: number) => `${tenant}/${project}/sent/${sendId}/option-${l}-${size}.jpg`;
  for (const l of ['A', 'B', 'C']) {
    await upload('exports', snap(l, 1600), await jpeg(1600, 1200, '#e8e4dc'));
    await upload('exports', snap(l, 400), await jpeg(400, 300, '#e8e4dc'));
  }
  const { token, hash } = newClientToken();
  const shared = {
    offers: [],
    renders: (['A', 'B'] as const).map((l) => ({ renderId: renders[l], thumbPath: 'x', previewPath: 'x' })),
    optionGroups: [
      {
        groupId: group,
        groupName: 'Ceiling beams',
        offerId: offer!.id,
        uploadId: randomUUID(),
        options: (['A', 'B', 'C'] as const).map((l) => ({
          optionId: options[l],
          label: l,
          name: names[l],
          spec: null,
          snapshot: { full: snap(l, 1600), thumb: snap(l, 400) },
        })),
      },
    ],
  };
  await sql`
    insert into public.sent_package
      (id, tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, shared)
    values (${sendId}::uuid, ${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'client', '["client@example.test"]'::jsonb,
      ${hash}, now() + interval '30 days', ${sql.json(shared)})`;
  return { token, sendId, offerId: offer!.id, options, renders };
}

test.afterAll(async () => {
  try {
    for (const m of made) {
      for (const bucket of ['renders', 'exports'] as const) {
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

test.describe('EZD-1207 Option choice', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('AC-EZD-1207-1 @smoke choosing B swaps the render to B’s; C shows its snapshot; the choice stays', async ({ page }) => {
    const s = await optionSend();
    await page.goto(`/c/${s.token}`);
    const card = page.getByTestId('client-renders');
    await expect(card).toBeVisible();
    // A and B share the camera view: one slide, showing A before any choice.
    const slide = card.getByTestId('client-render-slide');
    await expect(slide).toHaveCount(1);
    await expect(slide).toHaveAttribute('data-render-id', s.renders.A);

    const group = page.getByTestId('client-option-group');
    await expect(group).toContainText('Ceiling beams');
    await expect(group).toContainText('Choose one');
    const b = page.getByTestId('client-option-B');
    await expect(b).toHaveAttribute('aria-pressed', 'false');
    await b.click();
    await expect(b).toHaveAttribute('aria-pressed', 'true');
    await expect(b.getByTestId('client-option-check')).toBeVisible();
    await expect(slide).toHaveAttribute('data-render-id', s.renders.B);
    await expect
      .poll(() => slide.locator('img').first().evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBe(1600);

    // AC-EZD-1207-3: C has no render; the card shows its snapshot and the line.
    await page.getByTestId('client-option-C').click();
    await expect(page.getByTestId('client-option-C')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('client-option-B')).toHaveAttribute('aria-pressed', 'false');
    await expect(card.getByTestId('client-option-snapshot')).toContainText('No rendering for this option');
    await expect(card.getByRole('img', { name: 'Option C: Coffered' })).toBeVisible();

    // AC-EZD-1207-2: one selection row, C; and the choice comes back on reload.
    const rows = await harnessSql()<{ choice: string }[]>`
      select choice from public.selection where sent_package_id = ${s.sendId}::uuid`;
    expect(rows).toEqual([{ choice: s.options.C }]);
    await page.reload();
    await expect(page.getByTestId('client-option-C')).toHaveAttribute('aria-pressed', 'true');
  });

  test('AC-EZD-1207-4: Compare shows A, B and C on one angle; tapping B chooses it and closes', async ({ page }) => {
    const s = await optionSend();
    await page.goto(`/c/${s.token}`);
    await page.getByTestId('client-compare').click();
    const sheet = page.getByTestId('client-compare-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet.getByRole('heading')).toHaveText('Compare Ceiling beams');
    await expect(sheet.getByTestId('client-compare-A')).toHaveAttribute('data-render-id', s.renders.A);
    await expect(sheet.getByTestId('client-compare-B')).toHaveAttribute('data-render-id', s.renders.B);
    await expect(sheet.getByTestId('client-compare-C')).toContainText('No rendering for this option');
    await expect(sheet.getByTestId('client-compare-C')).toContainText('Coffered');
    // EZD-2126: the sheet remounts as the modal dialog once its code arrives; measure the settled columns.
    await expect(sheet).toHaveAttribute('data-inline-dialog', '');
    // Three columns in one row at 390 px wide, each about a third.
    const boxes = await Promise.all(['A', 'B', 'C'].map((l) => sheet.getByTestId(`client-compare-${l}`).boundingBox()));
    expect(new Set(boxes.map((x) => Math.round(x!.y))).size).toBe(1);
    for (const x of boxes) expect(x!.width).toBeGreaterThan(100);

    await sheet.getByTestId('client-compare-B').click();
    await expect(sheet).toHaveCount(0);
    await expect(page.getByTestId('client-option-B')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('client-render-slide')).toHaveAttribute('data-render-id', s.renders.B);
  });

  // EZD-2126 (AC-EZD-2126-2; a11y audit 2026-12-11 A9): the compare sheet is a modal dialog (a11y/InlineDialog.tsx),
  // whose code arrives when the sheet is first opened (AC-EZD-2126-3).
  test('AC-EZD-2126-2: the compare sheet keeps Tab and Shift+Tab inside it; Escape closes it and focus returns to Compare', async ({
    page,
  }) => {
    const s = await optionSend();
    await page.goto(`/c/${s.token}`);
    const compare = page.getByTestId('client-compare');
    await compare.focus();
    await page.keyboard.press('Enter');
    const sheet = page.getByTestId('client-compare-sheet');
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAttribute('data-inline-dialog', '');
    await expect(sheet).toHaveAttribute('role', 'dialog');
    await expect(sheet).toHaveAttribute('aria-modal', 'true');
    await expect(sheet).toHaveAccessibleName('Compare Ceiling beams');
    await expect(sheet.getByRole('button', { name: 'Close' })).toBeFocused();

    const inside = () =>
      sheet.evaluate((el) => document.activeElement !== null && document.activeElement !== el && el.contains(document.activeElement));
    // Close and three columns: more presses than controls, so focus has wrapped each way.
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Tab');
      expect(await inside(), `Tab ${i + 1}`).toBe(true);
    }
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press('Shift+Tab');
      expect(await inside(), `Shift+Tab ${i + 1}`).toBe(true);
    }

    await page.keyboard.press('Escape');
    await expect(sheet).toHaveCount(0);
    await expect(compare).toBeFocused();
    // Escape closed the sheet only: nothing was chosen.
    const rows = await harnessSql()<{ choice: string }[]>`
      select choice from public.selection where sent_package_id = ${s.sendId}::uuid`;
    expect(rows).toEqual([]);
  });

  test('AC-EZD-1207-5: after approval the cards are read-only and a change is refused', async ({ page }) => {
    const s = await optionSend();
    const sql = harnessSql();
    await sql`
      insert into public.selection (tenant_id, project_id, sent_package_id, offer_id, choice)
      select sp.tenant_id, sp.project_id, sp.id, ${s.offerId}::uuid, ${s.options.A} from public.sent_package sp
      where sp.id = ${s.sendId}::uuid`;
    const setId = randomUUID();
    await sql`
      insert into public.selection_set (id, tenant_id, project_id, sent_package_id, model_version_id, items,
        printed_name, verified_email, signature_path, approved_tz)
      select ${setId}::uuid, sp.tenant_id, sp.project_id, sp.id, sp.model_version_id, '[]'::jsonb, 'Jo Client',
        'jo@example.test', sp.tenant_id::text || '/' || sp.project_id::text || '/approvals/' || ${setId} || '.png',
        'America/New_York'
      from public.sent_package sp where sp.id = ${s.sendId}::uuid`;
    await page.goto(`/c/${s.token}`);
    await expect(page.getByTestId('client-option-A')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByTestId('client-option-B')).toBeDisabled();
    // A change posted from the page itself is refused.
    const status = await page.evaluate(
      async ({ token, offerId, choice }) =>
        (
          await fetch(`/api/c/${token}/selections`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ offerId, choice }),
          })
        ).status,
      { token: s.token, offerId: s.offerId, choice: s.options.B },
    );
    expect(status).toBe(409);
  });
});
