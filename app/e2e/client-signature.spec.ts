// EZD-1210 (AC-EZD-1210-1 "A wrong email keeps the pad locked"; S18 Signature card; R24 #32; board S18Client;
// vault/build/assumptions/EZD-1210.md Settled rows). The signed-out client page at the board's phone size, with a
// company "Worth Properties", a project "Hendricks kitchen" whose customer profile email is "Jo@Example.com", and a
// client send of version 3 with two offers (Cabinet chosen, Hardware open). Expected text: S18 mismatch text and
// open-items note, board "Sign to approve" and "Verified: j••••@example.com", the approved wording "Your email",
// "Verify".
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

async function clientLink(): Promise<string> {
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
  await sql`insert into public.selection (tenant_id, project_id, sent_package_id, offer_id, choice)
    values (${tenant}::uuid, ${project}::uuid, ${sp.id}::uuid, ${CABINET}::uuid, 'shaker_white')`;
  return token;
}

test.describe('EZD-1210 verify and sign', () => {
  test.use({ viewport: { width: 390, height: 844 }, timezoneId: 'America/New_York' });

  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1210-1 @smoke a wrong email keeps the pad locked; the profile email unlocks it', async ({ page }) => {
    const token = await clientLink();
    await page.goto(`/c/${token}`);
    const card = page.getByTestId('client-signature');
    await expect(card.getByRole('heading', { name: 'Sign to approve' })).toBeVisible();
    await expect(card.getByTestId('client-open-items')).toContainText('Still open: Hardware');
    await expect(card.getByTestId('client-open-items')).toContainText('You can approve now and choose these later.');
    const pad = card.getByTestId('client-signature-pad');
    await expect(pad).toHaveAttribute('data-locked', 'true');

    await card.getByLabel('Your email').fill('jo@exampel.com');
    await card.getByRole('button', { name: 'Verify' }).click();
    await expect(card.getByRole('alert')).toHaveText("That email doesn't match our records. Contact Worth Properties.");
    await expect(pad).toHaveAttribute('data-locked', 'true');
    // Drawing on a locked pad leaves no stroke.
    const box = (await pad.boundingBox())!;
    await page.mouse.move(box.x + 20, box.y + 40);
    await page.mouse.down();
    await page.mouse.move(box.x + 120, box.y + 30, { steps: 5 });
    await page.mouse.up();
    await expect(pad).toHaveAttribute('data-strokes', '0');

    await card.getByLabel('Your email').fill(' jo@example.COM ');
    await card.getByRole('button', { name: 'Verify' }).click();
    await expect(card.getByTestId('client-verified')).toHaveText('Verified: j••••@example.com');
    await expect(pad).toHaveAttribute('data-locked', 'false');
    await expect(card.getByTestId('client-signature-caption')).toContainText('Jo Hendricks · ');
    await expect(card.getByTestId('client-signature-caption')).toContainText(' · approving Version 3');

    // The email row is gone once verified, so the pad sits higher: measure it again.
    const open = (await pad.boundingBox())!;
    await page.mouse.move(open.x + 20, open.y + 40);
    await page.mouse.down();
    await page.mouse.move(open.x + 120, open.y + 30, { steps: 5 });
    await page.mouse.up();
    await expect(pad).toHaveAttribute('data-strokes', '1');
    await card.getByLabel('Printed name').fill('Joanne Hendricks');
    await expect(card.getByTestId('client-signature-caption')).toContainText('Joanne Hendricks · ');
    await card.getByRole('button', { name: 'Clear' }).click();
    await expect(pad).toHaveAttribute('data-strokes', '0');
  });
});
