// EZD-1112 (AC-EZD-1112-1 "A pin added by a view-only user saves"; S08b Controls "Add comment pin: Next click on the image
// drops a numbered pin and opens a comment box. Pins numbered in order", "Comment pin: Click opens popover: author,
// time, text", "Comment list item: Click highlights and scrolls to the pin"; S08b Permissions "Add comment pin: View
// projects. No edit lock needed"; vault/build/assumptions/EZD-1112.md Settled "Pins"). Untagged, so desktop 1600 x 1000
// in Chromium. Its own company with fixture S (P1), one finished render written straight to the database and storage
// (no render job, no provider: CLAUDE.md rule 5), and a member who holds View projects only.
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

async function company() {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const projectId = ids.P1;
  const sql = harnessSql();
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version)
    values (${projectId}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
  const id = randomUUID();
  const dir = `${tenant}/${projectId}/${id}`;
  await sql`
    insert into public.render (id, tenant_id, project_id, model_version_id, tier, render_no, status, code, name,
      output_path, preview_path, thumb_path)
    values (${id}::uuid, ${tenant}::uuid, ${projectId}::uuid, ${v!.id}::uuid, 'photoreal', 1, 'needs_review', 'K01',
      'Kitchen from family room', ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`})`;
  const files: [string, Buffer, string][] = [
    [
      'full.png',
      await sharp({ create: { width: 2400, height: 1600, channels: 3, background: '#2c3e66' } })
        .png()
        .toBuffer(),
      'image/png',
    ],
    [
      '1600.jpg',
      await sharp({ create: { width: 1600, height: 1067, channels: 3, background: '#2c3e66' } })
        .jpeg()
        .toBuffer(),
      'image/jpeg',
    ],
    [
      '400.jpg',
      await sharp({ create: { width: 400, height: 267, channels: 3, background: '#2c3e66' } })
        .jpeg()
        .toBuffer(),
      'image/jpeg',
    ],
  ];
  for (const [name, body, contentType] of files) {
    const up = await adminDb()
      .storage.from('renders')
      .upload(`${dir}/${name}`, body, { contentType, upsert: true });
    if (up.error) throw up.error;
  }
  // Someone else holds the project's edit lock: a pin needs none.
  const holder = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await sql`
    insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, since)
    values (${projectId}::uuid, ${tenant}::uuid, ${holder.appUserId}::uuid, now())
    on conflict (project_id) do update set holder_app_user_id = excluded.holder_app_user_id, since = now()`;
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, ['view_projects'] as never);
  return { tenant, projectId, renderId: id, email: m.email, appUserId: m.appUserId };
}

async function imageLoaded(page: Page) {
  const img = tid(page, 'render-image');
  await expect(img).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth), {
      timeout: 15_000,
    })
    .toBeGreaterThan(0);
  return img;
}

test.describe('EZD-1112 Comment pins', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-1112-1 a pin added by a view-only user saves', async ({ page, signInAs }) => {
    test.setTimeout(120_000);
    const c = await company();
    await signInAs(c.email);
    await page.goto(`/projects/${c.projectId}/renders/${c.renderId}`);
    const img = await imageLoaded(page);
    await expect(tid(page, 'render-comments-empty')).toHaveText('No comments yet.');

    // Add comment pin, then a click on the image 25% across and 75% down drops pin 1 and opens the comment box.
    await tid(page, 'render-add-pin').click();
    await expect(tid(page, 'render-add-pin')).toHaveAttribute('aria-pressed', 'true');
    await expect(tid(page, 'render-pin-hint')).toBeVisible();
    const box = (await img.boundingBox())!;
    await img.click({ position: { x: box.width * 0.25, y: box.height * 0.75 } });
    await expect(tid(page, 'render-pin-draft')).toHaveText('1');
    await tid(page, 'render-comment-input').fill('Island reads too long.');
    await tid(page, 'render-comment-save').click();
    await expect(tid(page, 'render-comment-box')).toHaveCount(0);
    await expect(tid(page, 'render-pin')).toHaveText('1');
    await expect(tid(page, 'render-pin-popover')).toContainText('Island reads too long.');
    await expect(tid(page, 'render-comment')).toHaveCount(1);

    // Saved: stored as the member's internal pin at the click, and back after a reload.
    const rows = await harnessSql()<
      { pin_xy: number[]; kind: string; author_user_id: string; text: string }[]
    >`
      select pin_xy, kind, author_user_id, text from public.render_comment where render_id = ${c.renderId}::uuid`;
    expect(rows).toHaveLength(1);
    expect(rows[0]!.kind).toBe('internal');
    expect(rows[0]!.author_user_id).toBe(c.appUserId);
    expect(rows[0]!.text).toBe('Island reads too long.');
    expect(rows[0]!.pin_xy[0]).toBeCloseTo(0.25, 2);
    expect(rows[0]!.pin_xy[1]).toBeCloseTo(0.75, 2);

    await page.reload();
    await imageLoaded(page);
    await expect(tid(page, 'render-pin')).toHaveText('1');
    await expect(tid(page, 'render-comment')).toContainText('Island reads too long.');

    // The list item opens the pin's popover; the author may resolve it.
    await tid(page, 'render-comment').getByText('Island reads too long.').click();
    await expect(tid(page, 'render-pin-popover')).toContainText('Island reads too long.');
    await tid(page, 'render-comment-resolve').click();
    await expect(tid(page, 'render-comment')).toContainText('Resolved');
    await expect(tid(page, 'render-comment-resolve')).toHaveText('Reopen');
  });
});
