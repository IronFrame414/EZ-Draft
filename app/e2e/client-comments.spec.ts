// EZD-1204 (AC-EZD-1204-1 "A client pin appears on the render in S08b"; S18 Comment "Enters comment mode (next tap on
// image or plan drops a pin)", Render image tap (comment mode), Comment list item "Pin number, author ("You", "Josh"),
// text; Reply"; S08b Comment pin "Client pins from the share link show in a second color with the client's name";
// Q-0783; vault/build/assumptions/EZD-1204.md Settled "Comment mode", "Client pins in S08b", "What the client sees").
// Its own company with fixture S (P1), a client-ready render K01 written straight to the database and storage (no
// render job, no provider: CLAUDE.md rule 5), the project's customer "Pat Hendricks", a client send ticking K01, and a
// member "Josh Bishop" who holds View projects only. The client part runs at the board's phone size (390 x 844).
import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import sharp from 'sharp';
import { newClientToken } from '../src/server/sends/token';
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

async function company() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const projectId = ids.P1;
  const sql = harnessSql();
  const [cust] = await sql<{ id: string }[]>`
    insert into public.customer (tenant_id, name, email)
    values (${tenant}::uuid, 'Pat Hendricks', ${`pat-${randomUUID()}@example.test`}) returning id`;
  await sql`update public.project set customer_id = ${cust!.id}::uuid where id = ${projectId}::uuid`;
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
    values (${projectId}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1, true, 1, now()) returning id`;
  const renderId = randomUUID();
  const dir = `${tenant}/${projectId}/${renderId}`;
  await sql`
    insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, status, code, name,
      output_path, preview_path, thumb_path, model_checked_at)
    values (${renderId}::uuid, ${tenant}::uuid, ${projectId}::uuid, ${v!.id}::uuid, 'photoreal', 1, 'client_ready',
      'K01', 'Kitchen from family room', ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`},
      '9999-12-31T00:00:00Z')`;
  for (const [name, w, h] of [
    ['full.png', 2400, 1600],
    ['1600.jpg', 1600, 1200],
    ['400.jpg', 400, 300],
  ] as const) {
    const img = sharp({ create: { width: w, height: h, channels: 3, background: '#2c3e66' } });
    const body = name.endsWith('.png') ? await img.png().toBuffer() : await img.jpeg().toBuffer();
    const up = await adminDb()
      .storage.from('renders')
      .upload(`${dir}/${name}`, body, { contentType: name.endsWith('.png') ? 'image/png' : 'image/jpeg', upsert: true });
    if (up.error) throw up.error;
  }
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, ['view_projects'] as never);
  await sql`update public.app_user set name = 'Josh Bishop' where id = ${m.appUserId}::uuid`;
  const { token, hash } = newClientToken();
  await sql`
    insert into public.sent_package
      (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, shared, created_by)
    values (${tenant}::uuid, ${projectId}::uuid, ${v!.id}::uuid, 'client', '["client@example.test"]'::jsonb, ${hash},
      now() + interval '30 days',
      ${sql.json({ offers: [], renders: [{ renderId, thumbPath: 'x', previewPath: 'x' }] })},
      ${m.appUserId}::uuid)`;
  return { tenant, projectId, renderId, token, email: m.email, dir };
}

const made: string[] = [];

test.afterAll(async () => {
  try {
    if (made.length > 0) await adminDb().storage.from('renders').remove(made);
    await cleanup();
  } finally {
    await closeHarness();
  }
});

test.describe('EZD-1204 client comments', () => {
  test('AC-EZD-1204-1 a client pin appears on the render in S08b, and a staff reply reaches the client', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const c = await company();
    made.push(...['full.png', '1600.jpg', '400.jpg'].map((n) => `${c.dir}/${n}`));

    // The client: Comment, then a tap on the render 25% across and 75% down drops pin 1 and opens the input.
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/c/${c.token}`);
    const slide = tid(page, 'client-render-slide').first();
    await expect(slide).toBeVisible();
    await tid(page, 'client-comment').click();
    await expect(tid(page, 'client-comment')).toHaveAttribute('aria-pressed', 'true');
    const layer = slide.getByTestId('client-comment-layer');
    const box = (await layer.boundingBox())!;
    await layer.click({ position: { x: box.width * 0.25, y: box.height * 0.75 } });
    await expect(tid(page, 'client-comment-pin-draft')).toHaveText('1');
    await tid(page, 'client-comment-input').getByRole('textbox').fill('Can the island be 6" longer?');
    await tid(page, 'client-comment-post').click();
    await expect(tid(page, 'client-comment-input')).toHaveCount(0);
    await expect(slide.getByTestId('client-comment-pin')).toHaveText('1');
    await expect(tid(page, 'client-comment-item')).toContainText('You Can the island be 6" longer?');

    // The office: S08b shows the client's pin in the client colour with the client's name and a Client tag.
    await page.setViewportSize({ width: 1600, height: 1000 });
    await signInAs(c.email);
    await page.goto(`/projects/${c.projectId}/renders/${c.renderId}`);
    const pin = tid(page, 'render-pin');
    await expect(pin).toHaveText('1', { timeout: 30_000 });
    await expect(pin).toHaveAttribute('data-kind', 'client');
    const item = tid(page, 'render-comment');
    await expect(item).toContainText('Pat Hendricks');
    await expect(item.getByTestId('render-comment-client-tag')).toHaveText('Client');
    await expect(item).toContainText('Can the island be 6" longer?');
    const [row] = await harnessSql()<{ pin_xy: number[]; kind: string }[]>`
      select pin_xy, kind from public.render_comment where render_id = ${c.renderId}::uuid`;
    expect(row!.kind).toBe('client');
    expect(row!.pin_xy[0]).toBeCloseTo(0.25, 1);
    expect(row!.pin_xy[1]).toBeCloseTo(0.75, 1);

    // Reply (View projects, no lock); the client sees it under the member's first name.
    await item.getByTestId('render-comment-reply-open').click();
    await tid(page, 'render-comment-reply-input').fill('Yes, we can make it 6" longer.');
    await tid(page, 'render-comment-reply-post').click();
    await expect(tid(page, 'render-comment-reply')).toContainText('Yes, we can make it 6" longer.');

    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`/c/${c.token}`);
    await expect(tid(page, 'client-comment-reply')).toHaveText('Josh Yes, we can make it 6" longer.');
  });
});
