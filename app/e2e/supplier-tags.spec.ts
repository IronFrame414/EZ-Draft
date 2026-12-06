// EZD-917 (AC-EZD-917-1 "A tag linked to a box highlights both"; S12 Controls Tool: Tag, Tool: Link, Tag row, Amber
// "Not in plan" tag, Plan card box click; S12 Validation; vault/build/assumptions/EZD-917.md Settled "Fixture", "Numbers
// for tests", "Wording for Josh to confirm"). Untagged, so desktop 1600 x 1000. The test makes its own company (never
// tenant 1); its stored objects and company are removed in afterAll.
// Fixture: a generated rendering.png, 2400 x 2400 (board S12 "2400 × 2400"), flat boxes with their code text; the
// expected tags below are where each code is drawn, as fractions of the image. The project's plan is EZD-404's board
// run (test-utils/board-run.ts) without its W1530 upper, so W1530 has no box.
// Expected values: AC-1 tag SB36 linked to the run's SB36 box gives one markup row with linked_object_id = that box, and
// both show the selected state; "W1530" shows as "Not in plan: W1530" with a dashed "?" ghost; a code that is neither a
// cabinet code nor a size is refused with "Use a cabinet code or a size like 24 x 30 x 12." (assumptions EZD-917).
import type { Page } from '@playwright/test';
import PDFDocument from 'pdfkit';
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
import { boardModel, cabId, CAB_RUN } from '../src/editor/cabinets/test-utils/board-run';

const tid = (page: Page, id: string) => page.getByTestId(id);
const SIZE = 2400;
const SB36 = cabId(4);
const W3030 = cabId(8);
const W1530 = cabId(7);

// A two-page supplier PDF (Settled "Views in file": one view per page): an elevation sheet per page.
async function twoPagePdf(): Promise<Buffer> {
  const doc = new PDFDocument({ size: [792, 612], margin: 36 });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  doc.rect(200, 200, 160, 200).stroke().fontSize(36).text('W3030', 220, 280);
  doc.addPage({ size: [792, 612], margin: 36 });
  doc.rect(300, 250, 200, 220).stroke().fontSize(36).text('B24', 360, 340);
  doc.end();
  return done;
}

async function seedSupplierPdf(tenant: string, project: string, appUserId: string): Promise<void> {
  const bytes = await twoPagePdf();
  const [{ id }] = await harnessSql()<{ id: string }[]>`select gen_random_uuid()::text as id`;
  const path = `${tenant}/${project}/${id}`;
  const up = await adminDb().storage.from('sources').upload(path, bytes, { contentType: 'application/pdf' });
  if (up.error) throw up.error;
  await harnessSql()`
    insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
      size_bytes, uploaded_by, uploaded_at, supplier_name)
    values (${id}::uuid, ${tenant}::uuid, ${project}::uuid, 'supplier_pdf', ${path}, '2020_elevations.pdf',
      'application/pdf', ${bytes.length}, ${appUserId}::uuid, now(), '2020 Design')`;
}

// Where each cabinet's code is drawn in rendering.png (fractions of the image).
const EXPECTED_TAGS = [
  { code: 'W3030', x: 0.3, y: 0.3, w: 0.16, h: 0.18 },
  { code: 'W1530', x: 0.45, y: 0.3, w: 0.08, h: 0.18 },
  { code: 'B15', x: 0.25, y: 0.62, w: 0.08, h: 0.2 },
  { code: 'SB36', x: 0.44, y: 0.62, w: 0.2, h: 0.2 },
  { code: 'B18', x: 0.62, y: 0.62, w: 0.1, h: 0.2 },
] as const;

async function renderingPng(): Promise<Buffer> {
  const boxes = EXPECTED_TAGS.map((t) => {
    const x = (t.x - t.w / 2) * SIZE;
    const y = (t.y - t.h / 2) * SIZE;
    return `<rect x="${x}" y="${y}" width="${t.w * SIZE}" height="${t.h * SIZE}" fill="#f4f1ea" stroke="#7a7266" stroke-width="6"/>
      <text x="${t.x * SIZE}" y="${t.y * SIZE + 20}" font-family="Helvetica, Arial, sans-serif" font-size="64" text-anchor="middle" fill="#2c2a26">${t.code}</text>`;
  }).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><rect width="100%" height="100%" fill="#d9d4c7"/>${boxes}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function seedBoardRun(tenant: string, project: string, appUserId: string): Promise<void> {
  for (const [id, v] of boardModel()) {
    if (id === W1530) continue;
    let data = v.data as Record<string, unknown>;
    if (id === CAB_RUN) {
      const attrs = data.attributes as { upper: string[] };
      data = { ...data, attributes: { ...attrs, upper: attrs.upper.filter((u) => u !== W1530) } };
    }
    await harnessSql()`
      insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
        updated_by, deleted)
      values (${project}::uuid, ${id}::uuid, ${tenant}::uuid, ${v.type}, ${harnessSql().json(data as never)},
        ${v.schemaVersion}, 1, ${appUserId}::uuid, false)`;
  }
}

async function seedRendering(tenant: string, project: string, appUserId: string): Promise<string> {
  const bytes = await renderingPng();
  const [{ id }] = await harnessSql()<{ id: string }[]>`select gen_random_uuid()::text as id`;
  const path = `${tenant}/${project}/${id}`;
  const up = await adminDb().storage.from('sources').upload(path, bytes, { contentType: 'image/png' });
  if (up.error) throw up.error;
  await harnessSql()`
    insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
      size_bytes, uploaded_by, uploaded_at, supplier_name)
    values (${id}::uuid, ${tenant}::uuid, ${project}::uuid, 'image', ${path}, 'rendering.png', 'image/png',
      ${bytes.length}, ${appUserId}::uuid, now(), '2020 Design')`;
  return id;
}

// A click on the rendering at a fraction of the image.
async function clickImageAt(page: Page, at: { x: number; y: number }): Promise<void> {
  const box = await tid(page, 'supplier-rendering-canvas').boundingBox();
  if (box === null) throw new Error('rendering canvas not shown');
  await page.mouse.click(box.x + box.width * at.x, box.y + box.height * at.y);
}

async function tagAt(page: Page, at: { x: number; y: number }, code: string): Promise<void> {
  await clickImageAt(page, at);
  await tid(page, 'supplier-code-input').fill(code);
  await tid(page, 'supplier-code-input').press('Enter');
}

const tagPill = (page: Page, code: string) => tid(page, 'supplier-tag').filter({ hasText: code });
const planBox = (page: Page, id: string) => page.locator(`[data-testid="supplier-plan-box"][data-box-id="${id}"]`);
// A base box is clicked near its room edge, clear of the wall cabinets drawn over its wall side; an upper near the wall.
async function clickBox(page: Page, id: string, row: 'base' | 'upper'): Promise<void> {
  const rect = planBox(page, id).locator('rect');
  const b = await rect.boundingBox();
  if (b === null) throw new Error(`plan box ${id} not shown`);
  await rect.click({ position: { x: b.width / 2, y: b.height * (row === 'base' ? 0.85 : 0.25) } });
}

test.describe('EZD-917 Tag and link tools', () => {
  let tenant = '';

  test.afterAll(async () => {
    try {
      if (tenant) {
        await harnessSql()`delete from public.markup where tenant_id = ${tenant}::uuid`;
        const rows = await harnessSql()<{ storage_path: string }[]>`
          select storage_path from public.source_file where tenant_id = ${tenant}::uuid`;
        if (rows.length > 0)
          await adminDb()
            .storage.from('sources')
            .remove(rows.map((r) => r.storage_path));
      }
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-917-1: a tag linked to a box highlights both; W1530 is not in plan with a ghost', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const project = ids.P1;
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, [
      'view_projects',
      'upload_references',
      'see_company_costs',
      'add_markup',
      'edit_model',
    ]);
    // A real project: someone opened the editor and left, so the lock is released with a moved epoch (no holder,
    // epoch 4). The screen takes the lock itself when a file opens.
    await harnessSql()`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch)
      values (${ids.P1}::uuid, ${tenant}::uuid, null, 4)
      on conflict (project_id) do update set holder_app_user_id = null, lock_epoch = 4`;
    await seedBoardRun(tenant, project, m.appUserId);
    const fileId = await seedRendering(tenant, project, m.appUserId);
    await signInAs(m.email);

    await page.goto(`/projects/${project}/supplier`);
    await tid(page, 'supplier-file').filter({ hasText: 'rendering.png' }).click();
    await expect(tid(page, 'supplier-rendering-image')).toBeVisible();
    await expect(tid(page, 'supplier-plan-run')).toHaveCount(1);
    // One view in an image file: no chips (Settled "Views in file").
    await expect(tid(page, 'supplier-views')).toHaveCount(0);
    await expect(tid(page, 'supplier-tool-tag')).toBeEnabled();
    const [lock] = await harnessSql()<{ holder: string | null }[]>`
      select holder_app_user_id::text as holder from public.edit_lock where project_id = ${project}::uuid`;
    expect(lock!.holder).toBe(m.appUserId);
    // EZD-918 turns Read codes on for a supplier image (supplier-read-codes.spec.ts).
    await expect(tid(page, 'supplier-tool-read-codes')).toBeEnabled();
    await expect(tid(page, 'supplier-tool-compare')).toBeDisabled();

    // Tag: click a cabinet, type its code, then click its box in the plan (the board's hint).
    await tid(page, 'supplier-tool-tag').click();
    await expect(tid(page, 'supplier-tool-hint')).toHaveText(
      'Click a cabinet, type its code, then click its box in the plan',
    );
    const sb36 = EXPECTED_TAGS.find((t) => t.code === 'SB36')!;
    await tagAt(page, sb36, 'sb36');
    await expect(tagPill(page, 'SB36')).toHaveAttribute('data-status', 'unlinked');
    await clickBox(page, SB36, 'base');

    // AC-EZD-917-1: the tag and its box both show the selected state.
    await expect(tagPill(page, 'SB36')).toHaveAttribute('data-status', 'linked');
    await expect(tagPill(page, 'SB36')).toHaveAttribute('data-selected', 'true');
    await expect(planBox(page, SB36)).toHaveAttribute('data-selected', 'true');
    await expect(planBox(page, SB36)).toHaveAttribute('data-status', 'linked');
    const rows = await harnessSql()<{ linked_object_id: string; code: string; tag_status: string }[]>`
      select linked_object_id::text, code, tag_status from public.markup
      where project_id = ${project}::uuid and kind = 'cabinet_tag' and source_file_id = ${fileId}::uuid`;
    expect(rows).toEqual([{ linked_object_id: SB36, code: 'SB36', tag_status: 'linked' }]);
    // S12 Events: supplier_tag.linked on the link, its object the box (event log only).
    await expect
      .poll(async () =>
        (
          await harnessSql()<{ object_id: string }[]>`
            select object_id::text from public.event_log
            where tenant_id = ${tenant}::uuid and action = 'supplier_tag.linked'`
        ).map((r) => r.object_id),
      )
      .toEqual([SB36]);
    await expect(tid(page, 'supplier-tag-row').filter({ hasText: 'SB36' })).toContainText(
      'Back wall run · box 3',
    );

    // A code that is neither a cabinet code nor a size is refused.
    await tagAt(page, { x: 0.8, y: 0.15 }, 'HOOD');
    await expect(tid(page, 'supplier-code-error')).toHaveText(
      'Use a cabinet code or a size like 24 x 30 x 12.',
    );
    await tid(page, 'supplier-code-input').press('Escape');

    // W3030 linked with Link: click the tag, then its box.
    const w3030 = EXPECTED_TAGS.find((t) => t.code === 'W3030')!;
    await tagAt(page, w3030, 'W3030');
    await tid(page, 'supplier-tool-link').click();
    await expect(tid(page, 'supplier-tool-hint')).toHaveText('Click a tag, then its box in the plan');
    await tagPill(page, 'W3030').click();
    await clickBox(page, W3030, 'upper');
    await expect(tagPill(page, 'W3030')).toHaveAttribute('data-status', 'linked');
    await expect(planBox(page, W3030)).toHaveAttribute('data-selected', 'true');

    // W1530 has no box: amber "Not in plan: W1530" and, selected, a dashed "?" ghost in the plan.
    await tid(page, 'supplier-tool-tag').click();
    const w1530 = EXPECTED_TAGS.find((t) => t.code === 'W1530')!;
    await tagAt(page, w1530, 'W1530');
    const ghostTag = tagPill(page, 'W1530');
    await expect(ghostTag).toHaveText('Not in plan: W1530');
    await expect(ghostTag).toHaveAttribute('data-flagged', 'true');
    await expect(ghostTag).toHaveAttribute('data-selected', 'true');
    await expect(tid(page, 'supplier-plan-ghost')).toHaveText('?');
    await expect(tid(page, 'supplier-tag-counts')).toHaveText('2 linked1 flagged');

    // A tag row click selects the tag and its box again (S12 Tag row).
    await tid(page, 'supplier-tag-row').filter({ hasText: 'SB36' }).click();
    await expect(tagPill(page, 'SB36')).toHaveAttribute('data-selected', 'true');
    await expect(planBox(page, SB36)).toHaveAttribute('data-selected', 'true');
    await expect(tid(page, 'supplier-plan-ghost')).toHaveCount(0);

    // A two-page supplier PDF: "View 1" and "View 2"; a tag placed on view 2 is not drawn on view 1.
    await seedSupplierPdf(tenant, project, m.appUserId);
    await page.reload();
    await tid(page, 'supplier-file').filter({ hasText: '2020_elevations.pdf' }).click();
    await expect(tid(page, 'supplier-rendering-image')).toBeVisible();
    await expect(tid(page, 'supplier-view-chip')).toHaveText(['View 1', 'View 2']);
    await tid(page, 'supplier-view-chip').filter({ hasText: 'View 2' }).click();
    await expect(tid(page, 'supplier-view-chip').filter({ hasText: 'View 2' })).toHaveAttribute('aria-pressed', 'true');
    await tid(page, 'supplier-tool-tag').click();
    await tagAt(page, { x: 0.5, y: 0.6 }, 'B24');
    await expect(tagPill(page, 'B24')).toBeVisible();
    const [pdfTag] = await harnessSql()<{ file_view: number; code: string }[]>`
      select file_view, code from public.markup
      where project_id = ${project}::uuid and kind = 'cabinet_tag' and code = 'B24'`;
    expect(pdfTag).toEqual({ file_view: 2, code: 'B24' });
    await tid(page, 'supplier-view-chip').filter({ hasText: 'View 1' }).click();
    await expect(tid(page, 'supplier-rendering-image')).toBeVisible();
    await expect(tid(page, 'supplier-tag')).toHaveCount(0);

    // Reloaded, the tags are still there with their links.
    await page.reload();
    await tid(page, 'supplier-file').filter({ hasText: 'rendering.png' }).click();
    await expect(tid(page, 'supplier-tag')).toHaveCount(3);
    await expect(tagPill(page, 'SB36')).toHaveAttribute('data-status', 'linked');
  });
});
