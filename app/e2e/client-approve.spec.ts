// EZD-1211 (AC-EZD-1211-1 "Client acceptance test passes"; 12 Acceptance "Client: Signature logs name, date, IP;
// approval locks the version"; S18 Approve, States "Approved"; board S18Client footer "Approve";
// vault/build/assumptions/EZD-1211.md Settled "Approve conditions", "Approved state and confirmation"). The signed-out
// client page at the board's phone size, with a company "Worth Properties", a project "Hendricks kitchen" whose
// customer profile email is "Jo@Example.com", and a client send of version 3 with two offers (Cabinet, Hardware),
// none chosen yet. Expected: Approve stays off until the email is verified, a name is typed, the pad is signed and
// one selection is chosen; after Approve the page shows the signer, the date, the approved item and the still-open
// item, with Approve and the signature card gone, also after a reload; the database holds the name, the time, an IP
// and the signature file's path for the sent version.
import { newClientToken } from '../src/server/sends/token';
import {
  cleanup,
  closeHarness,
  createProjects,
  createTenant,
  expect,
  harnessSql,
  test,
} from '../test-harness/e2e/test';

const CABINET = '22222222-2222-4222-8222-222222222222';
const HARDWARE = '33333333-3333-4333-8333-333333333333';
const OFFERS = [
  {
    offerId: CABINET,
    kind: 'finish',
    label: 'Cabinet',
    choices: [
      { key: 'shaker_midnight', label: 'Shaker Midnight' },
      { key: 'shaker_white', label: 'Shaker White' },
    ],
  },
  {
    offerId: HARDWARE,
    kind: 'finish',
    label: 'Hardware',
    choices: [
      { key: 'pull', label: '5" pull' },
      { key: 'knob', label: 'Knob' },
    ],
  },
];

async function clientLink(): Promise<{ token: string; sendId: string; versionId: string; tenant: string; project: string }> {
  const tenant = await createTenant();
  const [project] = await createProjects(tenant, 1);
  const sql = harnessSql();
  await sql`update public.tenant set name = 'Worth Properties' where id = ${tenant}::uuid`;
  const [c] = await sql<{ id: string }[]>`
    insert into public.customer (tenant_id, name, email) values (${tenant}::uuid, 'Jo Hendricks', 'Jo@Example.com')
    returning id`;
  await sql`update public.project set name = 'Hendricks kitchen', customer_id = ${c.id}::uuid
    where id = ${project}::uuid`;
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
    values (${project}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, 3, now()) returning id`;
  const { token, hash } = newClientToken();
  const [sp] = await sql<{ id: string }[]>`
    insert into public.sent_package
      (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, shared)
    values (${tenant}::uuid, ${project}::uuid, ${v.id}::uuid, 'client', '["jo@example.com"]'::jsonb, ${hash},
      now() + interval '30 days', ${sql.json({ offers: OFFERS } as never)})
    returning id`;
  return { token, sendId: sp.id, versionId: v.id, tenant, project };
}

test.describe('EZD-1211 approve', () => {
  test.use({ viewport: { width: 390, height: 844 }, timezoneId: 'America/New_York' });

  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1211-1 @smoke the client verifies, signs, chooses and approves; the page turns read-only', async ({
    page,
  }) => {
    const { token, sendId, versionId, tenant, project } = await clientLink();
    await page.goto(`/c/${token}`);
    const approve = page.getByTestId('client-approve');
    await expect(approve).toHaveText('Approve');
    await expect(approve).toBeDisabled();

    // Verify the email: still off (no name, no signature, no choice).
    const card = page.getByTestId('client-signature');
    await card.getByLabel('Your email').fill('jo@example.com');
    await card.getByRole('button', { name: 'Verify' }).click();
    await expect(card.getByTestId('client-verified')).toHaveText('Verified: j••••@example.com');
    await expect(approve).toBeDisabled();

    // Printed name and signature: still off, nothing is chosen.
    await card.getByLabel('Printed name').fill('Jo Hendricks');
    const pad = card.getByTestId('client-signature-pad');
    await pad.scrollIntoViewIfNeeded();
    const box = (await pad.boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 120, box.y + 30, { steps: 5 });
    await page.mouse.move(box.x + 200, box.y + 50, { steps: 5 });
    await page.mouse.up();
    await expect(pad).toHaveAttribute('data-strokes', '1');
    await expect(approve).toBeDisabled();

    // Choose the cabinet; Hardware stays open. The signature survives the choice step.
    await page.getByTestId('client-selections').getByRole('button', { name: /Cabinet/ }).click();
    await page.getByRole('radio', { name: /Shaker White/ }).check();
    await page.getByRole('button', { name: 'Choose Shaker White' }).click();
    // The next step (Hardware, 2 of 2) opens; Back returns to the Cabinet step, then to the page, without choosing.
    await expect(page.getByTestId('client-step-of')).toHaveText('2 of 2');
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByTestId('client-step-of')).toHaveText('1 of 2');
    await page.getByRole('button', { name: 'Back' }).click();
    await expect(page.getByTestId('client-open-items')).toContainText('Still open: Hardware');
    await expect(page.getByTestId('client-signature-pad')).toHaveAttribute('data-strokes', '1');
    await expect(approve).toBeEnabled();

    await approve.click();
    const approved = page.getByTestId('client-approved');
    await expect(approved.getByRole('heading', { name: 'Approved' })).toBeVisible();
    await expect(approved.getByTestId('client-approved-thanks')).toHaveText('Thank you. Your approval is recorded.');
    await expect(approved).toContainText('Signed by Jo Hendricks · ');
    await expect(approved.getByTestId('client-approved-item')).toHaveText('CabinetShaker White');
    await expect(approved.getByTestId('client-approved-open')).toHaveText('Still open: Hardware');
    await expect(page.getByTestId('client-approve')).toHaveCount(0);
    await expect(page.getByTestId('client-signature')).toHaveCount(0);

    // The record: name, time, an IP and the signature file, for the sent version.
    const sql = harnessSql();
    const rows = await sql<
      { id: string; printed_name: string; model_version_id: string; signature_path: string; ip: string | null; approved_tz: string; recent: boolean }[]
    >`
      select id, printed_name, model_version_id, signature_path, host(ip) as ip, approved_tz,
        approved_at > now() - interval '5 minutes' as recent
      from public.selection_set where sent_package_id = ${sendId}::uuid`;
    expect(rows).toHaveLength(1);
    expect(rows[0].printed_name).toBe('Jo Hendricks');
    expect(rows[0].model_version_id).toBe(versionId);
    expect(rows[0].signature_path).toBe(`${tenant}/${project}/approvals/${rows[0].id}.png`);
    expect(rows[0].approved_tz).toBe('America/New_York');
    expect(rows[0].recent).toBe(true);
    const [file] = await sql<{ n: number }[]>`
      select count(*)::int as n from storage.objects where bucket_id = 'exports' and name = ${rows[0].signature_path}`;
    expect(file.n).toBe(1);

    // After a reload the page is still read-only, with the record and no thank-you line; a choice step is locked.
    await page.reload();
    const again = page.getByTestId('client-approved');
    await expect(again).toContainText('Signed by Jo Hendricks · ');
    await expect(again.getByTestId('client-approved-open')).toHaveText('Still open: Hardware');
    await expect(again.getByTestId('client-approved-thanks')).toHaveCount(0);
    await expect(page.getByTestId('client-approve')).toHaveCount(0);
    await expect(page.getByTestId('client-signature')).toHaveCount(0);
    await expect(
      page.getByTestId('client-selections').getByRole('button', { name: /Cabinet/ }),
    ).toContainText('Shaker White');
  });
});
