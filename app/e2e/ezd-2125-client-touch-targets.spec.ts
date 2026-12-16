// EZD-2125 (AC-EZD-2125-1, AC-EZD-2125-2, AC-EZD-2125-3; a11y audit 2026-12-11 A8; 11 Non-functional requirements
// "44 px minimum on touch"; S18): on the phone profile (390 x 844, touch) the client page's Design and Plans tabs, the
// menu's phone and email links, each comment row, Reply and each comment pin on the picture have a tap area of at
// least 44 x 44 px, measured with the repo's expectTouchTargets; the phone and email links do not overlap; the pins
// keep their drawn 22 px. The desktop test reads the mouse sizes of a few of the same controls (the values of
// ClientPage.module.css and ClientComments.module.css, which this ticket leaves as they were: tab padding 8px 0 10px
// with a 2 px bottom border around one line of text, 22 x 22 pin, 32 px Reply, 2 px row padding). Its own company
// (never tenant 1) with fixture S, a client-ready render and two client pins written straight to the database and
// storage (no render job, no provider: CLAUDE.md rule 5). Seeds are copies of client-comments.spec.ts and
// client-plans.spec.ts. No import.meta or __dirname (lesson L-017).
// AC-EZD-2125-4 (the gate passes): the gate's e2e step runs this file on the phone and desktop projects, after its
// test step ran src/components/client/client-touch-css.test.tsx.
import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import sharp from 'sharp';
import { newClientToken } from '../src/server/sends/token';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  expectTouchTargets,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';

const tid = (page: Page, id: string): Locator => page.getByTestId(id);
const PHONE = '(407) 555-0142';
const EMAIL = 'office@worth.example.test';
const made: string[] = [];

// One company with a phone number and an email; a client send of a client-ready render K01 that also shares the
// permit set (its images job queued for later, so the Plans tab shows); the client's pins 1 and 2 on the render, far
// apart, and the member's reply under pin 1.
async function company(): Promise<string> {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const projectId = ids.P1;
  const sql = harnessSql();
  await sql`update public.tenant set contact = ${sql.json({ phone: PHONE, email: EMAIL })}
    where id = ${tenant}::uuid`;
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
      .upload(`${dir}/${name}`, body, {
        contentType: name.endsWith('.png') ? 'image/png' : 'image/jpeg',
        upsert: true,
      });
    if (up.error) throw up.error;
    made.push(`${dir}/${name}`);
  }
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, ['view_projects'] as never);
  await sql`update public.app_user set name = 'Josh Bishop' where id = ${m.appUserId}::uuid`;
  const { token, hash } = newClientToken();
  const [pkg] = await sql<{ id: string }[]>`
    insert into public.sent_package
      (tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, shared, created_by,
       sheet_set_kind)
    values (${tenant}::uuid, ${projectId}::uuid, ${v!.id}::uuid, 'client', '["client@example.test"]'::jsonb, ${hash},
      now() + interval '30 days',
      ${sql.json({ offers: [], renders: [{ renderId, thumbPath: 'x', previewPath: 'x' }] })},
      ${m.appUserId}::uuid, 'permit') returning id`;
  // Queued far ahead, so no runner takes it during the test.
  await sql`insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, run_after)
    values (${tenant}::uuid, ${projectId}::uuid, 'client_sheet_images', ${sql.json({ sentPackageId: pkg!.id })},
      'queued', 5, now() + interval '1 day')`;
  const [pin] = await sql<{ id: string }[]>`
    insert into public.render_comment (tenant_id, project_id, render_id, pin_xy, kind, client_name, text, created_at)
    values (${tenant}::uuid, ${projectId}::uuid, ${renderId}::uuid, '{0.3,0.5}', 'client', 'Pat Hendricks',
      'Can the island be 6" longer?', now() - interval '3 minutes')
    returning id`;
  await sql`
    insert into public.render_comment (tenant_id, project_id, render_id, pin_xy, kind, client_name, text, created_at)
    values (${tenant}::uuid, ${projectId}::uuid, ${renderId}::uuid, '{0.7,0.5}', 'client', 'Pat Hendricks',
      'Lower pendants?', now() - interval '2 minutes')`;
  await sql`
    insert into public.render_comment (tenant_id, project_id, render_id, parent_id, kind, author_user_id, text,
      created_at)
    values (${tenant}::uuid, ${projectId}::uuid, ${renderId}::uuid, ${pin!.id}::uuid, 'internal',
      ${m.appUserId}::uuid, 'Yes, we can.', now() - interval '1 minute')`;
  return token;
}

const boxOf = (l: Locator) =>
  l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, width: r.width, height: r.height };
  });
const sizeOf = async (l: Locator) => {
  const b = await boxOf(l);
  return { width: b.width, height: b.height };
};
const center = (l: Locator) =>
  l.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
// Whether a point `dx` px right of the element's centre (and `dy` px below it) finds the element.
const tapFinds = (l: Locator, dx: number, dy: number) =>
  l.evaluate(
    (el, d) => {
      el.scrollIntoView({ block: 'center', inline: 'nearest' });
      const r = el.getBoundingClientRect();
      const found = document.elementFromPoint(
        r.left + r.width / 2 + d.dx,
        r.top + r.height / 2 + d.dy,
      );
      return found !== null && el.contains(found);
    },
    { dx, dy },
  );
const AROUND = [
  [20, 0],
  [-20, 0],
  [0, 20],
  [0, -20],
] as const;

async function openPage(page: Page) {
  const token = await company();
  await page.goto(`/c/${token}`);
  const slide = tid(page, 'client-render-slide').first();
  await expect(slide).toBeVisible({ timeout: 30_000 });
  await expect(slide.getByTestId('client-comment-pin')).toHaveCount(2);
  await expect(tid(page, 'client-comment-item')).toHaveCount(2);
  return slide;
}

test.describe('EZD-2125 client page touch targets of at least 44 px on a phone', () => {
  test.afterAll(async () => {
    try {
      if (made.length > 0) await adminDb().storage.from('renders').remove(made);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'AC-EZD-2125-1, -2 tabs, menu links, comment rows, Reply and pins are at least 44 px; the pins keep 22 px @phone',
    { tag: ['@phone'] },
    async ({ page }) => {
      test.setTimeout(120_000);
      const slide = await openPage(page);

      // The Design and Plans tabs.
      const tabs = page.getByRole('tablist');
      await expect(tabs.getByRole('tab')).toHaveText(['Design', 'Plans']);
      expect(await expectTouchTargets(page, tabs)).toBe(2);

      // The comment pins on the picture: drawn 22 x 22, each taking a tap 20 px from its centre in each direction
      // (a 44 px area reaches 22 px; the drawn pin reaches 11 px).
      const layer = slide.getByTestId('client-comment-layer');
      await center(layer);
      expect(await expectTouchTargets(page, layer)).toBe(2);
      for (const pin of await slide.getByTestId('client-comment-pin').all()) {
        expect(await sizeOf(pin)).toEqual({ width: 22, height: 22 });
        for (const [dx, dy] of AROUND)
          expect(await tapFinds(pin, dx, dy), `pin tap at ${dx},${dy}`).toBe(true);
      }

      // The comment rows and Reply: two rows, each with its Reply.
      const list = tid(page, 'client-comment-list').first();
      await expect(list.getByTestId('client-comment-reply')).toHaveText('Josh Yes, we can.');
      await center(list);
      expect(await expectTouchTargets(page, list)).toBe(4);

      // The menu's phone and email links, one over the other without sharing a pixel.
      await page.evaluate(() => window.scrollTo(0, 0));
      await page.getByRole('button', { name: 'Menu' }).click();
      const menu = tid(page, 'client-menu');
      await expect(menu).toBeVisible();
      const phone = menu.getByRole('menuitem', { name: PHONE });
      const email = menu.getByRole('menuitem', { name: EMAIL });
      await expect(phone).toHaveAttribute('href', 'tel:4075550142');
      await expect(email).toHaveAttribute('href', `mailto:${EMAIL}`);
      expect(await expectTouchTargets(page, menu)).toBe(2);
      const p = await boxOf(phone);
      const e = await boxOf(email);
      expect(p.height).toBeGreaterThanOrEqual(44);
      expect(e.height).toBeGreaterThanOrEqual(44);
      expect(e.top).toBeGreaterThanOrEqual(p.bottom);
    },
  );

  // AC-EZD-2125-3: with a mouse the controls keep the sizes their CSS gives them (.tab padding 8px 0 10px and a 2 px
  // bottom border around its one line of text; .pin 22 x 22; .replyButton min-height 32px; .item padding 2px around
  // its text and 16 px badge; .menuLink plain inline text), and a pin takes no tap outside its drawn shape.
  test('AC-EZD-2125-3 desktop: the tabs, pins, comment rows, Reply and menu links keep their mouse sizes', async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const slide = await openPage(page);

    // A tab is as tall as its one line of text plus 8 + 10 px of padding and the 2 px border, and as wide as the word.
    for (const tab of await page.getByRole('tab').all()) {
      const m = await tab.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const text = range.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        return { width: r.width, height: r.height, textW: text.width, textH: text.height };
      });
      expect(m.height).toBeCloseTo(m.textH + 8 + 10 + 2, 1);
      expect(m.width).toBeCloseTo(m.textW, 1);
      expect(m.height).toBeLessThan(44);
    }

    const pin = slide.getByTestId('client-comment-pin').first();
    expect(await sizeOf(pin)).toEqual({ width: 22, height: 22 });
    expect(await tapFinds(pin, 0, 0)).toBe(true);
    for (const [dx, dy] of AROUND)
      expect(await tapFinds(pin, dx, dy), `pin tap at ${dx},${dy}`).toBe(false);

    const reply = tid(page, 'client-comment-reply-open').first();
    expect((await sizeOf(reply)).height).toBe(32);

    // A comment row: its 16 px badge (taller than nothing else in a one-line row but the text) plus 2 px of padding
    // above and below; the text line of 12 px type is under 44 - 4 px.
    const row = tid(page, 'client-comment-item').nth(1).getByRole('button').first();
    const rowBox = await row.evaluate((el) => {
      const cs = getComputedStyle(el);
      return {
        height: el.getBoundingClientRect().height,
        padding: cs.padding,
        alignItems: cs.alignItems,
      };
    });
    expect(rowBox.padding).toBe('2px');
    expect(rowBox.alignItems).toBe('flex-start');
    expect(rowBox.height).toBeGreaterThanOrEqual(16 + 4);
    expect(rowBox.height).toBeLessThan(44);

    await page.getByRole('button', { name: 'Menu' }).click();
    const link = tid(page, 'client-menu').getByRole('menuitem', { name: PHONE });
    await expect(link).toBeVisible();
    const linkBox = await link.evaluate((el) => {
      const range = document.createRange();
      range.selectNodeContents(el);
      return {
        height: el.getBoundingClientRect().height,
        textH: range.getBoundingClientRect().height,
        alignItems: getComputedStyle(el).alignItems,
      };
    });
    expect(linkBox.height).toBeCloseTo(linkBox.textH, 1);
    expect(linkBox.height).toBeLessThan(44);
    expect(linkBox.alignItems).not.toBe('center');
  });
});
