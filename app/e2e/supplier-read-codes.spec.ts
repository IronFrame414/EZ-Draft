// EZD-918 (AC-EZD-918-1 "No suggested tag becomes a tag without Confirm"; S12 Controls Tool: Read codes "AI reads codes
// and positions; results shown as suggested tags to confirm. AI never edits silently"; Decisions 3; S12 States "Offline:
// Read codes ... disabled with a Needs connection note"; vault/build/assumptions/EZD-918.md Settled "Numbers for tests":
// "A recorded stub returns 3 suggestions for the fixture PNG. After the job: 0 markup rows and 3 dashed tags. Confirm
// one: 1 row with its code and order line. Skip one, then reload: 1 row and 1 suggestion left"; "Wording for Josh to
// confirm"). Untagged, so desktop 1600 x 1000. The server runs AI in stub mode (playwright.config.ts AI_MODE stub); the
// stub's suggestions are recordings/read-codes.ts: SB36 (line 7), B21 (line 4), W3030 (line 11). The test makes its own
// company (never tenant 1); its stored objects and company are removed in afterAll.
// Fixture: a generated 2400 x 2400 rendering.png (board S12 "2400 × 2400") with the three codes drawn at the stub's
// points, and an order report with lines 4 B21, 7 SB36 and 11 W3030. The project has no cabinet boxes, so a confirmed
// tag reads "Not in plan: SB36" (EZD-917 Amber "Not in plan" tag).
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
const SIZE = 2400;
const CODES = [
  { code: 'SB36', x: 0.44, y: 0.52 },
  { code: 'B21', x: 0.8, y: 0.55 },
  { code: 'W3030', x: 0.3, y: 0.24 },
] as const;

async function renderingPng(): Promise<Buffer> {
  const labels = CODES.map(
    (c) =>
      `<rect x="${(c.x - 0.07) * SIZE}" y="${(c.y - 0.08) * SIZE}" width="${0.14 * SIZE}" height="${0.16 * SIZE}" fill="#f4f1ea" stroke="#7a7266" stroke-width="6"/>
      <text x="${c.x * SIZE}" y="${c.y * SIZE + 20}" font-family="Helvetica, Arial, sans-serif" font-size="64" text-anchor="middle" fill="#2c2a26">${c.code}</text>`,
  ).join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${SIZE}" height="${SIZE}"><rect width="100%" height="100%" fill="#d9d4c7"/>${labels}</svg>`;
  return sharp(Buffer.from(svg)).png().toBuffer();
}

async function seedFile(
  tenant: string,
  project: string,
  appUserId: string,
  file: { kind: string; name: string; type: string; bytes: Buffer },
): Promise<string> {
  const [{ id }] = await harnessSql()<{ id: string }[]>`select gen_random_uuid()::text as id`;
  const path = `${tenant}/${project}/${id}`;
  const up = await adminDb().storage.from('sources').upload(path, file.bytes, { contentType: file.type });
  if (up.error) throw up.error;
  await harnessSql()`
    insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
      size_bytes, uploaded_by, uploaded_at, supplier_name)
    values (${id}::uuid, ${tenant}::uuid, ${project}::uuid, ${file.kind}, ${path}, ${file.name}, ${file.type},
      ${file.bytes.length}, ${appUserId}::uuid, now(), '2020 Design')`;
  return id;
}

const tagRows = (project: string) =>
  harnessSql()<{ code: string; line_no: number | null }[]>`
    select m.code, ol.line_no from public.markup m left join public.order_line ol on ol.id = m.order_line_id
    where m.project_id = ${project}::uuid and m.kind = 'cabinet_tag' order by m.created_at`;

const suggestion = (page: Page, code: string) => tid(page, 'supplier-suggestion-row').filter({ hasText: code });

test.describe('EZD-918 Read codes', () => {
  let tenant = '';

  test.afterAll(async () => {
    try {
      if (tenant) {
        await harnessSql()`delete from public.markup where tenant_id = ${tenant}::uuid`;
        await harnessSql()`delete from public.job where tenant_id = ${tenant}::uuid`;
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

  test('AC-EZD-918-1: suggestions become tags only on Confirm; Skip drops one; offline turns Read codes off', async ({
    page,
    context,
    signInAs,
  }) => {
    test.setTimeout(150_000);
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
    // The lock was released by someone else (no holder, epoch 4); the screen takes it when a file opens.
    await harnessSql()`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch)
      values (${project}::uuid, ${tenant}::uuid, null, 4)
      on conflict (project_id) do update set holder_app_user_id = null, lock_epoch = 4`;
    await seedFile(tenant, project, m.appUserId, {
      kind: 'image',
      name: 'rendering.png',
      type: 'image/png',
      bytes: await renderingPng(),
    });
    const report = await seedFile(tenant, project, m.appUserId, {
      kind: 'order_report',
      name: 'order_report.pdf',
      type: 'application/pdf',
      bytes: Buffer.from('%PDF-1.4\n%%EOF\n'),
    });
    await harnessSql()`
      insert into public.order_line (tenant_id, project_id, source_file_id, line_no, code, width)
      values (${tenant}::uuid, ${project}::uuid, ${report}::uuid, 4, 'B21', 21),
             (${tenant}::uuid, ${project}::uuid, ${report}::uuid, 7, 'SB36', 36),
             (${tenant}::uuid, ${project}::uuid, ${report}::uuid, 11, 'W3030', 30)`;
    await signInAs(m.email);

    await page.goto(`/projects/${project}/supplier`);
    await tid(page, 'supplier-file').filter({ hasText: 'rendering.png' }).click();
    await expect(tid(page, 'supplier-rendering-image')).toBeVisible();
    await expect(tid(page, 'supplier-tool-read-codes')).toBeEnabled();

    // Read codes: the stub's three suggestions show dashed; nothing is written to markup.
    await tid(page, 'supplier-tool-read-codes').click();
    await expect(tid(page, 'supplier-suggested-tag')).toHaveText(
      ['Suggested · SB36', 'Suggested · B21', 'Suggested · W3030'],
      { timeout: 60_000 },
    );
    await expect(tid(page, 'supplier-suggestion-row')).toHaveCount(3);
    await expect(tid(page, 'supplier-tag')).toHaveCount(0);
    expect(await tagRows(project)).toEqual([]);

    // Confirm one: 1 row with its code and order line; it shows as a tag, no longer as a suggestion.
    await suggestion(page, 'SB36').getByTestId('supplier-suggestion-confirm').click();
    await expect(tid(page, 'supplier-tag')).toHaveText(['Not in plan: SB36']);
    await expect(tid(page, 'supplier-suggestion-row')).toHaveCount(2);
    await expect.poll(() => tagRows(project)).toEqual([{ code: 'SB36', line_no: 7 }]);

    // Skip one: dropped, nothing written.
    await suggestion(page, 'B21').getByTestId('supplier-suggestion-skip').click();
    await expect(tid(page, 'supplier-suggestion-row')).toHaveCount(1);
    expect(await tagRows(project)).toEqual([{ code: 'SB36', line_no: 7 }]);

    // Reload: 1 tag and 1 suggestion left.
    await page.reload();
    await tid(page, 'supplier-file').filter({ hasText: 'rendering.png' }).click();
    await expect(tid(page, 'supplier-tag')).toHaveText(['Not in plan: SB36']);
    await expect(tid(page, 'supplier-suggested-tag')).toHaveText(['Suggested · W3030']);
    await expect(tid(page, 'supplier-suggestion-row')).toHaveCount(1);
    expect(await tagRows(project)).toHaveLength(1);

    // Offline: Read codes, Confirm and Skip are off, with the "Needs connection" note.
    await context.setOffline(true);
    await expect(tid(page, 'supplier-tool-read-codes')).toBeDisabled();
    await expect(tid(page, 'supplier-read-codes-offline')).toHaveText('Needs connection');
    await expect(suggestion(page, 'W3030').getByTestId('supplier-suggestion-confirm')).toBeDisabled();
    await context.setOffline(false);
    await expect(tid(page, 'supplier-tool-read-codes')).toBeEnabled();
    expect(await tagRows(project)).toHaveLength(1);
  });
});
