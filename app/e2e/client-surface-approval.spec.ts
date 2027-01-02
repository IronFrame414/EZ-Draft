// EZD-3135b (2.5D build spec "Selections and materials": the client's selection fills the slot, and "what the client
// approves matches what was modeled"; AC-EZD-3135b-1; vault/build/assumptions/EZD-3135b.md): the signed-out client
// link at phone size (390 x 844). The send's frozen surfaces, written through the service-role harness as
// freeze_send_surfaces writes them (EZD-3135a): two Kitchen surfaces (a color floor, an image cabinet front) and one
// with no room. The card lists them by room with the name, the swatch or the image, and Approve on each; approving one
// shows it approved and leaves the others open, also after a reload. No live service.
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

async function surfaceSend(): Promise<{ token: string; cabinet: string; room: string }> {
  const tenant = await createTenant();
  const [project] = await createProjects(tenant, 1);
  made.push({ tenant, project: project! });
  const sql = harnessSql();
  await sql`update public.tenant set name = 'Worth Properties' where id = ${tenant}::uuid`;
  await sql`update public.project set name = 'Hendricks kitchen' where id = ${project}::uuid`;
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
    values (${project}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, 1, now()) returning id`;
  // EZD-2232: a frozen picture signs only in its own selection's folder, so the door's id names the folder.
  const door = randomUUID();
  const doorPath = `${tenant}/${project}/selections/${door}/door.webp`;
  const img = await sharp({ create: { width: 80, height: 80, channels: 3, background: '#f4f1ea' } }).webp().toBuffer();
  const up = await adminDb().storage.from('media').upload(doorPath, img, { contentType: 'image/webp', upsert: true });
  if (up.error) throw up.error;
  const room = randomUUID();
  const cabinet = randomUUID();
  const wall = randomUUID();
  const shared = {
    offers: [],
    surfaces: [
      { objectId: room, slotKey: 'floor', room: 'Kitchen', label: 'Floor', selectionId: randomUUID(),
        name: 'Alabaster', kind: 'color', swatch: '#EDEAE0', thumbPath: null },
      { objectId: cabinet, slotKey: 'fronts', room: 'Kitchen', label: 'Cabinet B24, Fronts', selectionId: door,
        name: 'Shaker door, white', kind: 'product_image', swatch: null, thumbPath: doorPath },
      { objectId: wall, slotKey: `faces.left.${randomUUID()}`, room: null, label: 'Wall, Left face, band 1',
        selectionId: randomUUID(), name: 'Subway 3x6', kind: 'tile_plank', swatch: null, thumbPath: null },
    ],
  };
  const { token, hash } = newClientToken();
  await sql`
    insert into public.sent_package
      (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, shared)
    values (${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'client', '["client@example.test"]'::jsonb, ${hash},
      now() + interval '30 days', ${sql.json(shared)})`;
  return { token, cabinet, room };
}

test.afterAll(async () => {
  try {
    for (const m of made) {
      const rows = await harnessSql()<{ name: string }[]>`
        select name from storage.objects where bucket_id = 'media' and name like ${`${m.tenant}/${m.project}/%`}`;
      if (rows.length > 0) await adminDb().storage.from('media').remove(rows.map((r) => r.name));
    }
    await cleanup();
  } finally {
    await closeHarness();
  }
});

test.describe('EZD-3135b client surface approval', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true });

  test('AC-EZD-3135b-1 the surfaces by room, each with Approve; approving one leaves the others open', async ({
    page,
  }) => {
    const { token, cabinet, room } = await surfaceSend();
    await page.goto(`/c/${token}`);
    const card = page.getByTestId('client-surfaces');
    await expect(card).toBeVisible();
    await expect(card.getByRole('heading', { name: 'Surfaces' })).toBeVisible();
    const rooms = card.getByTestId('client-surface-room');
    await expect(rooms).toHaveCount(2);
    await expect(rooms.nth(0).getByRole('heading', { level: 3 })).toHaveText('Kitchen');
    await expect(rooms.nth(1).getByRole('heading', { level: 3 })).toHaveText('Other');
    const rows = card.getByTestId('client-surface');
    await expect(rows).toHaveCount(3);
    await expect(rows.getByTestId('client-surface-name')).toHaveText(['Alabaster', 'Shaker door, white', 'Subway 3x6']);
    // The cabinet front's image loads through its signed link.
    const front = card.locator(`[data-object-id="${cabinet}"]`);
    await expect
      .poll(() => front.getByRole('img', { name: 'Shaker door, white' }).evaluate((el) => (el as HTMLImageElement).naturalWidth))
      .toBe(80);
    await expect(card.getByTestId('client-surface-approve')).toHaveCount(3);

    await front.getByRole('button', { name: 'Approve Cabinet B24, Fronts: Shaker door, white' }).click();
    await expect(front.getByTestId('client-surface-approved')).toHaveText(/^Approved [A-Z][a-z]{2} \d{1,2}, \d{4}$/);
    await expect(front.getByTestId('client-surface-approve')).toHaveCount(0);
    await expect(card.getByTestId('client-surface-approve')).toHaveCount(2);
    await expect(card.locator(`[data-object-id="${room}"]`).getByTestId('client-surface-approve')).toBeVisible();

    // Still so on a fresh open of the link.
    await page.reload();
    await expect(page.getByTestId('client-surface-approved')).toHaveCount(1);
    await expect(page.locator(`[data-object-id="${cabinet}"]`).getByTestId('client-surface-approved')).toBeVisible();
    await expect(page.getByTestId('client-surface-approve')).toHaveCount(2);
  });
});
