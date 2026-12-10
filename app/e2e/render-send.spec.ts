// EZD-1213 (AC-EZD-1213-1 "Send image is absent on a render that is not client-ready"; vault/build/assumptions/
// EZD-1213.md Settled rows "What the link is", "Recipient, permission, states", "AC added" (AC-EZD-1213-2, -3),
// "Wording for Josh to confirm"; S08b Send image, Copy link). Untagged, so desktop 1600 x 1000 in Chromium. One company
// with fixture S (P1), a client with an email, and one finished render written straight to the database and storage
// (no render job, no provider: CLAUDE.md rule 5); email goes to the stub transport.
//   - On an approved render there is no Send image; after Mark client-ready Send image and Copy link show.
//   - Send image answers "Sent to Zed Co."; Copy link answers "Link copied" and the copied link opens the labelled image.
//   - After Hide from client the buttons go and the same link shows the expired page.
import { randomUUID } from 'node:crypto';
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

function image(width: number, height: number, format: 'png' | 'jpeg'): Promise<Buffer> {
  const s = sharp({ create: { width, height, channels: 3, background: '#2c3e66' } });
  return (format === 'png' ? s.png() : s.jpeg()).toBuffer();
}

async function upload(path: string, body: Buffer, contentType: string) {
  const r = await adminDb()
    .storage.from('renders')
    .upload(path, body, { contentType, upsert: true });
  if (r.error) throw r.error;
}

async function company() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const projectId = ids.P1;
  const sql = harnessSql();
  await sql`update public.tenant set name = 'Acme Remodel' where id = ${tenant}::uuid`;
  const [c] = await sql<{ id: string }[]>`
    insert into public.customer (tenant_id, name, email)
    values (${tenant}::uuid, 'Zed Co', ${`zed-${randomUUID()}@example.test`}) returning id`;
  await sql`update public.project set customer_id = ${c!.id}::uuid where id = ${projectId}::uuid`;
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version)
    values (${projectId}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
  const id = randomUUID();
  const dir = `${tenant}/${projectId}/${id}`;
  await sql`
    insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, render_no, status, code, name,
      output_path, preview_path, thumb_path, cost_usd)
    values (${id}::uuid, ${tenant}::uuid, ${projectId}::uuid, ${v!.id}::uuid, 'photoreal', 'Bright transitional', 1,
      'approved', 'K01', 'Kitchen from family room', ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`},
      0.14)`;
  await upload(`${dir}/full.png`, await image(1200, 800, 'png'), 'image/png');
  await upload(`${dir}/1600.jpg`, await image(1600, 1067, 'jpeg'), 'image/jpeg');
  await upload(`${dir}/400.jpg`, await image(400, 267, 'jpeg'), 'image/jpeg');
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, [
    'view_projects',
    'approve_renders',
    'mark_client_ready',
    'send_to_client',
  ] as never);
  return { projectId, renderId: id, email: m.email };
}

test.describe('EZD-1213 Send image', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1213-1 to -3 Send image and Copy link on a client-ready render only', async ({
    page,
    context,
    signInAs,
  }) => {
    test.setTimeout(150_000);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    const c = await company();
    await signInAs(c.email);
    await page.goto(`/projects/${c.projectId}/renders/${c.renderId}`);
    await expect(tid(page, 'render-mark-ready')).toBeVisible({ timeout: 30_000 });

    // Approved, not client-ready: no Send image (AC-1).
    await expect(tid(page, 'render-send-image')).toHaveCount(0);
    await expect(tid(page, 'render-copy-link')).toHaveCount(0);

    await expect(async () => {
      await tid(page, 'render-mark-ready').click();
      await expect(tid(page, 'render-send-image')).toBeVisible({ timeout: 3_000 });
    }).toPass({ timeout: 30_000 });
    await expect(tid(page, 'render-copy-link')).toBeVisible();

    // Send image emails the client (AC-2).
    await tid(page, 'render-send-image').click();
    await expect(tid(page, 'render-send-notice')).toHaveText('Sent to Zed Co.', {
      timeout: 30_000,
    });

    // Copy link copies a link that opens the labelled image.
    await tid(page, 'render-copy-link').click();
    await expect(tid(page, 'render-send-notice')).toHaveText('Link copied', { timeout: 30_000 });
    const link = await page.evaluate(() => navigator.clipboard.readText());
    expect(link).toMatch(/\/c\/[A-Za-z0-9_-]{43}$/);
    const path = new URL(link).pathname;
    const open = await page.request.get(path);
    expect(open.status()).toBe(200);
    expect(open.headers()['content-type']).toBe('image/png');
    expect(open.headers()['referrer-policy']).toBe('no-referrer');

    // Hide from client: the buttons go and the same link shows the expired page (AC-3).
    await tid(page, 'render-hide').click();
    await expect(tid(page, 'render-send-image')).toHaveCount(0, { timeout: 30_000 });
    await expect(tid(page, 'render-copy-link')).toHaveCount(0);
    await page.goto(path);
    await expect(
      page.getByText('This link has expired. Ask Acme Remodel to renew it.'),
    ).toBeVisible({
      timeout: 30_000,
    });
  });
});
