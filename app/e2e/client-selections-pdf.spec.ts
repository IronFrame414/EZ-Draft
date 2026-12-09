// EZD-1212 (S18 States "Approved: selections PDF available"; W10 step 4; vault/build/assumptions/EZD-1212.md Settled
// "Who downloads, and the Q-0209 box": the client, from the menu and the confirmation, once the send is approved).
// The signed-out client page at the board's phone size, for an approved client send of version 3 of "Hendricks
// kitchen". Expected: the Approved card and the menu hold "Download selections PDF"; while the file is not written yet a
// press says "Your PDF is being made. Try again in a minute."; once it is there a press downloads it under
// "Hendricks kitchen Selections Version 3.pdf". An unapproved send shows no button. The PDF itself is checked in
// server/jobs/handlers/selections-pdf.db.test.ts.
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

async function clientLink(approved: boolean) {
  const tenant = await createTenant();
  const [project] = await createProjects(tenant, 1);
  const sql = harnessSql();
  await sql`update public.tenant set name = 'Worth Properties' where id = ${tenant}::uuid`;
  await sql`update public.project set name = 'Hendricks kitchen' where id = ${project}::uuid`;
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
    values (${project}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, 3, now()) returning id`;
  const { token, hash } = newClientToken();
  const [sp] = await sql<{ id: string }[]>`
    insert into public.sent_package (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at)
    values (${tenant}::uuid, ${project}::uuid, ${v.id}::uuid, 'client', '["jo@example.com"]'::jsonb, ${hash},
      now() + interval '30 days')
    returning id`;
  if (approved) {
    await sql`
      insert into public.selection_set (tenant_id, project_id, sent_package_id, model_version_id, items, printed_name,
        verified_email, signature_path, approved_tz)
      values (${tenant}::uuid, ${project}::uuid, ${sp.id}::uuid, ${v.id}::uuid, '[]'::jsonb, 'Jo Hendricks',
        'jo@example.com', ${`${tenant}/${project}/approvals/${randomUUID()}.png`}, 'America/New_York')`;
    // The job the approval queued is not run here: the file is written by the test when it wants it there.
    await sql`delete from public.job where tenant_id = ${tenant}::uuid and payload ? 'selections'`;
  }
  return { token, path: `${tenant}/${project}/selections/${sp.id}.pdf` };
}

test.describe('EZD-1212 client selections PDF', () => {
  test.use({ viewport: { width: 390, height: 844 }, timezoneId: 'America/New_York' });

  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1212-1 an approved send offers Download selections PDF in the card and the menu', async ({ page }) => {
    const { token, path } = await clientLink(true);
    await page.goto(`/c/${token}`);
    const card = page.getByTestId('client-approved');
    const button = card.getByTestId('client-selections-pdf');
    await expect(button).toHaveText('Download selections PDF');

    // Not written yet: the page says so.
    await button.click();
    await expect(card.getByTestId('client-selections-pdf-note')).toHaveText(
      'Your PDF is being made. Try again in a minute.',
    );

    // The menu holds the same action.
    await page.getByRole('button', { name: 'Menu' }).click();
    await expect(page.getByRole('group', { name: 'Help' }).getByTestId('client-selections-pdf')).toHaveText(
      'Download selections PDF',
    );
    await page.getByRole('button', { name: 'Menu' }).click();

    // Written: a press downloads it under its name.
    const { error } = await adminDb()
      .storage.from('exports')
      .upload(path, Buffer.from('%PDF-1.7\n%%EOF\n'), { contentType: 'application/pdf', upsert: true });
    expect(error).toBeNull();
    try {
      const download = page.waitForEvent('download');
      await button.click();
      expect((await download).suggestedFilename()).toBe('Hendricks kitchen Selections Version 3.pdf');
    } finally {
      await adminDb().storage.from('exports').remove([path]);
    }
  });

  test('an unapproved send shows no download', async ({ page }) => {
    const { token } = await clientLink(false);
    await page.goto(`/c/${token}`);
    await expect(page.getByTestId('client-approve')).toBeVisible();
    await expect(page.getByTestId('client-selections-pdf')).toHaveCount(0);
    await page.getByRole('button', { name: 'Menu' }).click();
    await expect(page.getByRole('group', { name: 'Help' })).toBeVisible();
    await expect(page.getByTestId('client-selections-pdf')).toHaveCount(0);
  });
});
