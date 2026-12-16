// EZD-2127 (AC-EZD-2127-1, AC-EZD-2127-2, AC-EZD-2127-3; a11y audit 2026-12-11 A10; 11 Non-functional requirements
// "44 px minimum on touch"): on the iPad profile (1180 x 820, touch) every control of the Render view (S08b) named in
// the ticket has a tap area of at least 44 x 44 px, measured with the repo's expectTouchTargets over each panel: the
// render card (the Before / After / Split segment, the zoom and tool buttons, the comment pins, the new pin's comment
// box), the filmstrip and the inspector (Edit and its label form, the comment rows with Reply, Resolve and Delete, the
// reply box, the approval pair, Reject, the fix box, Fix marked area, Regenerate, Rerun, Send image, Copy link and the
// send-link box). A panel taller than the screen is checked region by region, as EZD-2003's spec does. The pins keep
// their drawn 26 px (20 px in the comment rows) and take taps 22 px from their centre on touch only. The desktop test
// reads the desktop sizes of a few of the same controls (the values of RenderView.module.css, which this ticket
// leaves as they were: 32 px segment, 32 x 32 tools, 52 x 32 zoom value, 26 px and 20 px pins, 40 px action buttons,
// 32 px text buttons). Its own company (never tenant 1) with fixture S and finished renders written straight to the
// database and storage (no render job, no provider: CLAUDE.md rule 5). Seeds are copies of render-view.spec.ts,
// render-send.spec.ts and client-comments.spec.ts. No import.meta or __dirname (lesson L-017).
// AC-EZD-2127-4 (the gate passes): the gate's e2e step (`node scripts/check.mjs`) runs this file on the ipad-landscape
// and desktop projects, after its test step ran src/styles/ezd-2127-touch-css.test.ts.
import { randomUUID } from 'node:crypto';
import type { Locator, Page } from '@playwright/test';
import sharp from 'sharp';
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
import { TOUCH_TARGET_SELECTOR } from '../test-harness/touch-targets';
import { seedFixtureS } from '../test-harness/projects-fixture';

const tid = (page: Page, id: string): Locator => page.getByTestId(id);
const REGION_ATTR = 'data-ezd2127-region';
// A region is at most this tall, so centred on the iPad screen (820 px) it is whole on the screen.
const REGION_MAX = 440;

// Checks every visible control under `root` with expectTouchTargets, region by region; returns the count checked
// (a copy of ezd-2003-ipad-touch-targets.spec.ts).
async function expectAllTouchTargets(page: Page, root: Locator): Promise<number> {
  const { total, regions } = await root.evaluate(
    (rootEl, { selector, attr, max }) => {
      const visible = (el: Element) => {
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        return !(
          cs.display === 'none' ||
          cs.visibility === 'hidden' ||
          r.width <= 0 ||
          r.height <= 0
        );
      };
      const targets = Array.from(rootEl.querySelectorAll(selector)).filter(visible);
      const chosen = new Set<Element>();
      for (const t of targets) {
        let region: Element = t.parentElement ?? rootEl;
        let up = region.parentElement;
        while (up && rootEl.contains(up) && up.getBoundingClientRect().height <= max) {
          region = up;
          up = up.parentElement;
        }
        chosen.add(region);
      }
      // Keep the outermost regions only, so no control is checked twice.
      const outer = [...chosen].filter((r) => ![...chosen].some((o) => o !== r && o.contains(r)));
      document.querySelectorAll(`[${attr}]`).forEach((e) => e.removeAttribute(attr));
      outer.forEach((r, i) => r.setAttribute(attr, String(i)));
      return { total: targets.length, regions: outer.length };
    },
    { selector: TOUCH_TARGET_SELECTOR, attr: REGION_ATTR, max: REGION_MAX },
  );
  expect(total, 'controls on the panel').toBeGreaterThan(0);
  let checked = 0;
  for (let i = 0; i < regions; i++) {
    const region = page.locator(`[${REGION_ATTR}="${i}"]`);
    await region.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
    checked += await expectTouchTargets(page, region);
  }
  expect(checked, 'every control was checked').toBe(total);
  return checked;
}

function image(
  width: number,
  height: number,
  background: string,
  format: 'png' | 'jpeg',
): Promise<Buffer> {
  const s = sharp({ create: { width, height, channels: 3, background } });
  return (format === 'png' ? s.png() : s.jpeg()).toBuffer();
}

async function upload(bucket: string, path: string, body: Buffer, contentType: string) {
  const r = await adminDb().storage.from(bucket).upload(path, body, { contentType, upsert: true });
  if (r.error) throw r.error;
}

const KEYS = [
  'view_projects',
  'run_photoreal_renders',
  'approve_renders',
  'mark_client_ready',
  'send_to_client',
  'export',
];

// One company: a client with an email; render K01 v1; render K01 v2 made from it (so Compare shows), with a site photo
// (so Before and Split are on), to review, with the member's pin 1, the client's pin 2 and the member's reply under
// it; and a client-ready render R01 (so Send image and Copy link show).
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
    insert into public.model_version (project_id, tenant_id, model_json, schema_version)
    values (${projectId}::uuid, ${tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
  const full = await image(1200, 800, '#2c3e66', 'png');
  const preview = await image(1600, 1067, '#2c3e66', 'jpeg');
  const thumb = await image(400, 267, '#2c3e66', 'jpeg');
  const photoId = randomUUID();
  await upload(
    'media',
    `${tenant}/${projectId}/photo/${photoId}.jpg`,
    await image(1200, 800, '#c8a27a', 'jpeg'),
    'image/jpeg',
  );

  async function render(
    no: number,
    code: string,
    status: string,
    previous: string | null,
    sitePhotoId: string | null,
  ): Promise<string> {
    const id = randomUUID();
    const dir = `${tenant}/${projectId}/${id}`;
    await sql`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, instructions, render_no,
        status, site_photo_id, previous_render_id, code, name, output_path, preview_path, thumb_path, cost_usd,
        model_checked_at)
      values (${id}::uuid, ${tenant}::uuid, ${projectId}::uuid, ${v!.id}::uuid, 'photoreal', 'Bright transitional',
        'Pendants on', ${no}, ${status}, ${sitePhotoId}::uuid, ${previous}::uuid, ${code}, 'Kitchen from family room',
        ${`${dir}/full.png`}, ${`${dir}/1600.jpg`}, ${`${dir}/400.jpg`}, 0.14, '9999-12-31T00:00:00Z')`;
    await upload('renders', `${dir}/full.png`, full, 'image/png');
    await upload('renders', `${dir}/1600.jpg`, preview, 'image/jpeg');
    await upload('renders', `${dir}/400.jpg`, thumb, 'image/jpeg');
    return id;
  }

  const first = await render(1, 'K01', 'needs_review', null, null);
  const review = await render(2, 'K01', 'needs_review', first, photoId);
  const ready = await render(3, 'R01', 'client_ready', null, null);
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, KEYS as never);

  // Pin 1 (the member's) left of the middle, pin 2 (the client's) right of it, and the member's reply under pin 2.
  await sql`
    insert into public.render_comment (tenant_id, project_id, render_id, pin_xy, kind, author_user_id, text, created_at)
    values (${tenant}::uuid, ${projectId}::uuid, ${review}::uuid, '{0.3,0.5}', 'internal', ${m.appUserId}::uuid,
      'Island reads too long.', now() - interval '3 minutes')`;
  const [clientPin] = await sql<{ id: string }[]>`
    insert into public.render_comment (tenant_id, project_id, render_id, pin_xy, kind, client_name, text, created_at)
    values (${tenant}::uuid, ${projectId}::uuid, ${review}::uuid, '{0.7,0.5}', 'client', 'Pat Hendricks',
      'Can the pendants hang lower?', now() - interval '2 minutes')
    returning id`;
  await sql`
    insert into public.render_comment (tenant_id, project_id, render_id, parent_id, kind, author_user_id, text,
      created_at)
    values (${tenant}::uuid, ${projectId}::uuid, ${review}::uuid, ${clientPin!.id}::uuid, 'internal',
      ${m.appUserId}::uuid, 'Yes, 6 inches lower.', now() - interval '1 minute')`;
  return { projectId, review, ready, email: m.email };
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

// The drawn size of an element and whether a point `dx` px right of its centre (and `dy` px below it) finds it.
const sizeOf = (l: Locator) =>
  l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { width: r.width, height: r.height };
  });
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

test.describe('EZD-2127 Render view touch targets of at least 44 px on iPad', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test(
    'AC-EZD-2127-1, -2 the render card, filmstrip and inspector controls are at least 44 px; the pins keep 26 px with a 44 px tap area @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(240_000);
      // The copy is refused, so Copy link shows the send-link box (EZD-1213).
      await page.addInitScript(() => {
        const refuse = () => Promise.reject(new Error('refused'));
        Object.defineProperty(navigator, 'clipboard', {
          configurable: true,
          value: { write: refuse, writeText: refuse },
        });
      });
      const c = await company();
      await signInAs(c.email);
      await page.goto(`/projects/${c.projectId}/renders/${c.review}`);
      const img = await imageLoaded(page);
      await expect(tid(page, 'render-pin')).toHaveCount(2);
      await expect(tid(page, 'render-comment')).toHaveCount(2);
      const card = tid(page, 'render-card');
      const inspector = tid(page, 'render-inspector');

      // The render card: the segment (Render, Before, Split, Model, Compare), the tools (zoom out, zoom value, zoom in, add
      // pin, mark area, download, full screen) and the two pins.
      await expect(tid(page, 'render-mode-compare')).toBeVisible();
      await expect(tid(page, 'render-download')).toBeVisible();
      expect(await expectTouchTargets(page, tid(page, 'render-modes'))).toBe(5);
      expect(await expectTouchTargets(page, tid(page, 'render-tools'))).toBe(7);
      expect(await expectAllTouchTargets(page, card)).toBe(14);

      // AC-2: a pin is drawn 26 x 26 and takes a tap 20 px from its centre in each direction (a 44 px area reaches
      // 22 px; the drawn pin reaches 13 px).
      for (const pin of await tid(page, 'render-pin').all()) {
        expect(await sizeOf(pin)).toEqual({ width: 26, height: 26 });
        for (const [dx, dy] of [
          [20, 0],
          [-20, 0],
          [0, 20],
          [0, -20],
        ] as const)
          expect(await tapFinds(pin, dx, dy), `pin tap at ${dx},${dy}`).toBe(true);
      }
      // The small pin of a comment row is drawn 20 x 20; the row is the control.
      const smallPin = tid(page, 'render-comment').first().locator('[data-small]');
      expect(await sizeOf(smallPin)).toEqual({ width: 20, height: 20 });

      // The filmstrip: the three renders and New render.
      expect(await expectAllTouchTargets(page, tid(page, 'render-filmstrip'))).toBeGreaterThanOrEqual(
        3,
      );

      // The inspector as it opens: Edit, the comment rows, Reply, Resolve and Delete, the reply's Delete, the
      // approval pair, Reject, Fix marked area, Regenerate, Rerun.
      for (const id of [
        'render-edit-label',
        'render-comment-reply-open',
        'render-comment-resolve',
        'render-comment-delete',
        'render-comment-reply-delete',
        'render-approve',
        'render-reject',
        'render-fix',
        'render-regenerate',
        'render-rerun',
      ])
        await expect(tid(page, id).first(), id).toBeVisible();
      expect(await expectAllTouchTargets(page, inspector)).toBeGreaterThanOrEqual(13);

      // An open pin with its popover: the pin's tap area stays whole over the popover's edge.
      await tid(page, 'render-comment').first().getByText('Island reads too long.').click();
      await expect(tid(page, 'render-pin-popover')).toContainText('Island reads too long.');
      expect(await expectAllTouchTargets(page, card)).toBe(14);
      await tid(page, 'render-pin').first().click();
      await expect(tid(page, 'render-pin-popover')).toHaveCount(0);

      // The label form: Code, Name, Cancel, Save.
      await tid(page, 'render-edit-label').click();
      await expect(tid(page, 'render-label-form')).toBeVisible();
      expect(await expectAllTouchTargets(page, tid(page, 'render-label-form'))).toBe(4);
      await tid(page, 'render-label-form').getByRole('button', { name: 'Cancel' }).click();
      await expect(tid(page, 'render-label-form')).toHaveCount(0);

      // The reply box under the client's pin: the text box, Cancel and Post.
      await tid(page, 'render-comment-reply-open').click();
      await expect(tid(page, 'render-comment-reply-box')).toBeVisible();
      expect(await expectAllTouchTargets(page, tid(page, 'render-comment-reply-box'))).toBe(3);
      await expectAllTouchTargets(page, tid(page, 'render-comments'));

      // A new pin's comment box on the picture: the draft pin, the text box, Cancel and Save.
      await tid(page, 'render-add-pin').click();
      await expect(tid(page, 'render-pin-hint')).toBeVisible();
      await img.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const box = (await img.boundingBox())!;
      await img.click({ position: { x: box.width * 0.5, y: box.height * 0.3 } });
      await expect(tid(page, 'render-comment-box')).toBeVisible();
      const draft = tid(page, 'render-pin-draft').locator('xpath=..');
      await draft.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
      expect(await expectTouchTargets(page, draft)).toBe(4);
      await tid(page, 'render-comment-box').getByRole('button', { name: 'Cancel' }).click();
      await expect(tid(page, 'render-comment-box')).toHaveCount(0);

      // The fix box (after a stroke is painted): the instruction box and Clear.
      await tid(page, 'render-mark-area').click();
      await expect(tid(page, 'render-mark-area')).toHaveAttribute('aria-pressed', 'true');
      await img.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const at = (await img.boundingBox())!;
      await page.mouse.move(at.x + at.width * 0.4, at.y + at.height * 0.75);
      await page.mouse.down();
      await page.mouse.move(at.x + at.width * 0.6, at.y + at.height * 0.85, { steps: 6 });
      await page.mouse.up();
      await expect(tid(page, 'render-fix-instruction')).toBeVisible();
      await expect(tid(page, 'render-mask-clear')).toBeVisible();
      expect(await expectAllTouchTargets(page, tid(page, 'render-actions'))).toBe(5);

      // The client-ready render: Hide from client, Send image, Copy link and, the copy refused, the send-link box.
      await page.goto(`/projects/${c.projectId}/renders/${c.ready}`);
      await imageLoaded(page);
      await expect(tid(page, 'render-send-image')).toBeVisible();
      await expect(tid(page, 'render-hide')).toBeVisible();
      await tid(page, 'render-copy-link').click();
      await expect(tid(page, 'render-send-link')).toBeVisible({ timeout: 30_000 });
      expect(await expectAllTouchTargets(page, tid(page, 'render-send'))).toBe(3);
      await expectAllTouchTargets(page, tid(page, 'render-inspector'));
    },
  );

  // AC-EZD-2127-3: with a mouse the controls keep the sizes RenderView.module.css gives them (.segmentButton
  // min-height 32px; .tool min-width and min-height 32px; .zoomValue min-width 52px, min-height 32px; .pin 26 x 26;
  // .pin[data-small] 20 x 20; .actionRow .button min-height 40px; .linkButton min-height 32px), and a pin takes no
  // tap outside its drawn shape.
  test('AC-EZD-2127-3 desktop: the segment, tools, pins and buttons keep their desktop sizes', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const c = await company();
    await signInAs(c.email);
    await page.goto(`/projects/${c.projectId}/renders/${c.review}`);
    await imageLoaded(page);
    await expect(tid(page, 'render-pin')).toHaveCount(2);

    expect((await sizeOf(tid(page, 'render-mode-render'))).height).toBe(32);
    expect(await sizeOf(tid(page, 'render-zoom-in'))).toEqual({ width: 32, height: 32 });
    expect(await sizeOf(tid(page, 'render-add-pin'))).toEqual({ width: 32, height: 32 });
    expect(await sizeOf(tid(page, 'render-zoom-value'))).toEqual({ width: 52, height: 32 });
    expect((await sizeOf(tid(page, 'render-fix'))).height).toBe(40);
    expect((await sizeOf(tid(page, 'render-edit-label'))).height).toBe(32);
    expect((await sizeOf(tid(page, 'render-comment-resolve'))).height).toBe(32);
    const pin = tid(page, 'render-pin').first();
    expect(await sizeOf(pin)).toEqual({ width: 26, height: 26 });
    expect(await tapFinds(pin, 0, 0)).toBe(true);
    for (const [dx, dy] of [
      [20, 0],
      [-20, 0],
      [0, 20],
      [0, -20],
    ] as const)
      expect(await tapFinds(pin, dx, dy), `pin tap at ${dx},${dy}`).toBe(false);
    const smallPin = tid(page, 'render-comment').first().locator('[data-small]');
    expect(await sizeOf(smallPin)).toEqual({ width: 20, height: 20 });
  });
});
