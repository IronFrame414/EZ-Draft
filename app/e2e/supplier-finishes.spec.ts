// EZD-920 (AC-EZD-920-1 "Skipped suggestions are not saved"; S12 Decisions 5 "With no tag selected, the inspector shows
// Suggested finishes: AI-matched catalog items (door style, color, counter, hardware), each with Confirm or Skip"; Q-0785;
// vault/build/assumptions/EZD-920.md Settled "AC added" ("A confirmed suggestion is saved for that supplier file and
// shows as Confirmed after reload; a skipped one is not saved"), "Numbers for tests" ("Stub recording with 2 door-style
// and 1 counter suggestion against seeded test items. Confirm 1 and Skip 2 gives 1 supplier_finish row")). Untagged, so
// desktop 1600 x 1000. The server runs AI in stub mode (playwright.config.ts AI_MODE stub); the stub's reply is
// recordings/suggest-finishes.ts: door styles k1 and k2 (the cabinet lines "Avalon" White and "Shaker" Dove, in
// catalog order) and counter t1 ("Quartz Calacatta"). The test makes its own company (never tenant 1); its stored
// objects and company are removed in afterAll.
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

async function seedRendering(tenant: string, project: string, appUserId: string): Promise<string> {
  const bytes = await sharp({ create: { width: 2400, height: 2400, channels: 3, background: '#d9d4c7' } })
    .png()
    .toBuffer();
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

const finishRows = (project: string) =>
  harnessSql()<{ kind: string; name: string }[]>`
    select f.kind, ci.name from public.supplier_finish f join public.catalog_item ci on ci.id = f.catalog_item_id
    where f.project_id = ${project}::uuid order by f.confirmed_at`;

const kind = (page: Page, k: string) => tid(page, `supplier-finish-kind-${k}`);

test.describe('EZD-920 Suggested finishes', () => {
  let tenant = '';

  test.afterAll(async () => {
    try {
      if (tenant) {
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

  test('AC-EZD-920-1: Confirm 1 and Skip 2 saves 1 finish, Confirmed after reload', async ({ page, signInAs }) => {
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
    await harnessSql()`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch)
      values (${project}::uuid, ${tenant}::uuid, null, 4)
      on conflict (project_id) do update set holder_app_user_id = null, lock_epoch = 4`;
    await harnessSql()`
      insert into public.catalog_item (tenant_id, category, name, line, finish)
      values (${tenant}::uuid, 'cabinets', 'B15 Avalon base', 'Avalon', 'White'),
             (${tenant}::uuid, 'cabinets', 'B15 Shaker base', 'Shaker', 'Dove'),
             (${tenant}::uuid, 'countertops', 'Quartz Calacatta', null, 'Honed')`;
    await seedRendering(tenant, project, m.appUserId);
    await signInAs(m.email);

    await page.goto(`/projects/${project}/supplier`);
    await tid(page, 'supplier-file').filter({ hasText: 'rendering.png' }).click();
    await expect(tid(page, 'supplier-rendering-image')).toBeVisible();

    // With no tag selected the inspector shows Suggested finishes; the read starts by itself.
    await expect(tid(page, 'supplier-finishes')).toContainText('Suggested finishes');
    await expect(kind(page, 'door_style').getByTestId('supplier-finish-row')).toHaveCount(2, { timeout: 60_000 });
    await expect(kind(page, 'counter').getByTestId('supplier-finish-row')).toHaveCount(1);
    await expect(kind(page, 'color')).toContainText('No catalog matches');
    await expect(kind(page, 'hardware')).toContainText('No catalog matches');
    await expect(tid(page, 'supplier-finishes')).toContainText('Suggestions come from the rendering. Sizes never do.');
    expect(await finishRows(project)).toEqual([]);

    // Confirm the first door style: it shows Confirmed and is saved for the file.
    const avalon = kind(page, 'door_style').getByTestId('supplier-finish-row').filter({ hasText: 'Avalon' });
    await avalon.getByTestId('supplier-finish-confirm').click();
    await expect(avalon.getByTestId('supplier-finish-confirmed')).toHaveText('Confirmed');
    await expect.poll(() => finishRows(project)).toEqual([{ kind: 'door_style', name: 'B15 Avalon base' }]);

    // Skip the other two: they drop from the list and nothing is saved.
    await kind(page, 'door_style')
      .getByTestId('supplier-finish-row')
      .filter({ hasText: 'Shaker' })
      .getByTestId('supplier-finish-skip')
      .click();
    await kind(page, 'counter').getByTestId('supplier-finish-skip').click();
    await expect(kind(page, 'door_style').getByTestId('supplier-finish-row')).toHaveCount(1);
    await expect(kind(page, 'counter')).toContainText('No catalog matches');
    expect(await finishRows(project)).toEqual([{ kind: 'door_style', name: 'B15 Avalon base' }]);

    // Reload: the confirmed finish still shows Confirmed; still 1 row.
    await page.reload();
    await tid(page, 'supplier-file').filter({ hasText: 'rendering.png' }).click();
    const again = kind(page, 'door_style').getByTestId('supplier-finish-row').filter({ hasText: 'Avalon' });
    await expect(again.getByTestId('supplier-finish-confirmed')).toHaveText('Confirmed');
    expect(await finishRows(project)).toEqual([{ kind: 'door_style', name: 'B15 Avalon base' }]);
  });
});
