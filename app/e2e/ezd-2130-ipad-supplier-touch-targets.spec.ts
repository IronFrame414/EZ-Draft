// EZD-2130 (AC-EZD-2130-1, AC-EZD-2130-2, AC-EZD-2130-3; a11y audit 2026-12-11 A13; 11 Non-functional requirements
// "iPad touch targets at least 44 px"; S12 Supplier rendering markup): on the iPad profile (1180 x 820, touch) every
// control of the Supplier markup screen named in the ticket has a tap area of at least 44 x 44 px, measured with the
// repo's expectTouchTargets over each panel: the tool bar (Tag, Link, Read codes, Compare), the rendering card (the
// Tags on / Tags off segment, Fit, the tags and suggested tags on the rendering, the code box, the view chips, the
// opacity slider), the Supplier files panel (Upload, the file rows, the supplier name and email boxes, the kind box,
// the send button, the All / Flagged chips, the tag rows, a suggestion's code, Confirm and Skip, "Try again") and
// the order report card (Read report). A panel taller than the screen is checked region by region, as EZD-2003's
// spec does. The tags and suggested tags keep their drawn size (about 20 px tall, audit A13) and take taps 20 px
// above and below their centre on touch only. The desktop test reads the desktop sizes of a few of the same controls,
// worked out from SupplierTags.module.css and SupplierFilesPanel.module.css as they were before this ticket: .tool,
// .tagRow and .reportButton min-height 32px; .kind (a select, border-box) min-height 32px; .text (an input,
// content-box) min-height 32px + padding 4px + 4px + border 1px + 1px = 42 px.
// Its own company (never tenant 1) with fixture S; the files and tags are written straight to the database and
// storage. The server runs AI in stub mode (playwright.config.ts AI_MODE stub; CLAUDE.md rule 5): Read codes gives
// the three recorded suggestions SB36 (0.44, 0.52), B21 (0.8, 0.55), W3030 (0.3, 0.24) (recordings/read-codes.ts).
// Seeds are copies of supplier-read-codes.spec.ts and supplier-tags.spec.ts. No import.meta or __dirname (L-017).
// AC-EZD-2130-4 (the gate passes): the gate's e2e step (`node scripts/check.mjs`) runs this file on the ipad-landscape
// and desktop projects, after its test step ran src/styles/ezd-2130-touch-css.test.ts.
import type { Locator, Page } from '@playwright/test';
import PDFDocument from 'pdfkit';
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
const REGION_ATTR = 'data-ezd2130-region';
// A region is at most this tall, so centred on the iPad screen (820 px) it is whole on the screen.
const REGION_MAX = 440;
const tenants: string[] = [];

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

async function twoPagePdf(): Promise<Buffer> {
  const doc = new PDFDocument({ size: [792, 612], margin: 36 });
  const chunks: Buffer[] = [];
  doc.on('data', (c: Buffer) => chunks.push(c));
  const done = new Promise<Buffer>((resolve) => doc.on('end', () => resolve(Buffer.concat(chunks))));
  doc.rect(200, 200, 160, 200).stroke().fontSize(36).text('W3030', 220, 280);
  doc.addPage({ size: [792, 612], margin: 36 });
  doc.rect(300, 250, 200, 220).stroke().fontSize(36).text('B24', 360, 340);
  doc.end();
  return done;
}

async function seedFile(
  tenant: string,
  project: string,
  appUserId: string,
  file: { kind: string; name: string; type: string; bytes: Buffer },
): Promise<string> {
  const [{ id }] = await harnessSql()<{ id: string }[]>`select gen_random_uuid()::text as id`;
  const path = `${tenant}/${project}/${id}`;
  const up = await adminDb().storage.from('sources').upload(path, file.bytes, { contentType: file.type });
  if (up.error) throw up.error;
  await harnessSql()`
    insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
      size_bytes, uploaded_by, uploaded_at, supplier_name)
    values (${id}::uuid, ${tenant}::uuid, ${project}::uuid, ${file.kind}, ${path}, ${file.name}, ${file.type},
      ${file.bytes.length}, ${appUserId}::uuid, now(), '2020 Design')`;
  return id;
}

const png = (size: number) =>
  sharp({ create: { width: size, height: size, channels: 3, background: '#d9d4c7' } })
    .png()
    .toBuffer();

// One company: a rendering with two tags (B15 low on the left, B18 low on the right, clear of the stub's three
// suggestions), a two-page supplier PDF (so the view chips show) and an order report that was not read yet (so the
// card shows Read report). The project has no cabinet boxes, so the tags read "Not in plan: ...".
async function company() {
  const tenant = await createTenant();
  tenants.push(tenant);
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
  // The lock was released by someone else (no holder, epoch 4); the screen takes it when a file opens.
  await harnessSql()`
    insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch)
    values (${project}::uuid, ${tenant}::uuid, null, 4)
    on conflict (project_id) do update set holder_app_user_id = null, lock_epoch = 4`;
  const image = await seedFile(tenant, project, m.appUserId, {
    kind: 'image',
    name: 'rendering.png',
    type: 'image/png',
    bytes: await png(1200),
  });
  await seedFile(tenant, project, m.appUserId, {
    kind: 'supplier_pdf',
    name: '2020_elevations.pdf',
    type: 'application/pdf',
    bytes: await twoPagePdf(),
  });
  await seedFile(tenant, project, m.appUserId, {
    kind: 'order_report',
    name: 'order_report.pdf',
    type: 'application/pdf',
    bytes: Buffer.from('%PDF-1.4\n%%EOF\n'),
  });
  for (const t of [
    { code: 'B15', x: 0.25, y: 0.85 },
    { code: 'B18', x: 0.7, y: 0.85 },
  ])
    await harnessSql()`
      insert into public.markup (tenant_id, project_id, target, target_id, kind, geometry, author_app_user_id,
        source_file_id, file_view, code, tag_status)
      values (${tenant}::uuid, ${project}::uuid, 'supplier_image', ${image}::uuid, 'cabinet_tag',
        ${harnessSql().json({ x: t.x, y: t.y })}, ${m.appUserId}::uuid, ${image}::uuid, 1, ${t.code},
        'not_in_plan')`;
  return { project, email: m.email };
}

async function openFile(page: Page, name: string, touch: boolean): Promise<void> {
  if (touch) await openLeftPanel(page, true);
  await tid(page, 'supplier-file').filter({ hasText: name }).click();
  if (touch) await openLeftPanel(page, false);
}

// On a touch screen the left panel starts folded and, open, lies over the canvas (EZD-2029).
async function openLeftPanel(page: Page, open: boolean): Promise<void> {
  const toggle = tid(page, 'left-panel-toggle');
  if ((await toggle.getAttribute('aria-expanded')) !== String(open)) await toggle.click();
  await expect(toggle).toHaveAttribute('aria-expanded', String(open));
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

const VERTICAL = [
  [0, 20],
  [0, -20],
] as const;

test.describe('EZD-2130 Supplier markup touch targets of at least 44 px on iPad', () => {
  test.afterAll(async () => {
    try {
      for (const tenant of tenants) {
        await harnessSql()`delete from public.markup where tenant_id = ${tenant}::uuid`;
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

  test(
    'AC-EZD-2130-1, -2 the tool bar, rendering card, files panel and order report controls are at least 44 px; the tags keep their drawn size with a 44 px tap area @ipad',
    { tag: ['@ipad'] },
    async ({ page, signInAs }) => {
      test.setTimeout(240_000);
      const c = await company();
      await signInAs(c.email);
      await page.goto(`/projects/${c.project}/supplier`);
      const panel = tid(page, 'supplier-files-panel');
      const card = tid(page, 'supplier-rendering-card');
      const toolbar = page.getByRole('toolbar', { name: 'Supplier markup tools' });

      // The files panel as it opens: Upload and the three file rows.
      await openLeftPanel(page, true);
      await expect(tid(page, 'supplier-file')).toHaveCount(3);
      expect(await expectAllTouchTargets(page, panel)).toBe(4);

      // A file ready to upload: the supplier name and email boxes, the kind box, the file's remove button and the send
      // button join them.
      await tid(page, 'supplier-upload-input').setInputFiles({
        name: 'kitchen_view.png',
        mimeType: 'image/png',
        buffer: await png(64),
      });
      await expect(tid(page, 'supplier-staged-file')).toHaveCount(1);
      expect(await expectAllTouchTargets(page, tid(page, 'supplier-staged'))).toBe(5);
      expect(await expectAllTouchTargets(page, panel)).toBe(9);

      // The rendering: the tool bar (Tag, Link, Read codes, Compare) and the card (Tags on, Tags off, Fit, the two
      // tags, the opacity slider).
      await openFile(page, 'rendering.png', true);
      await expect(tid(page, 'supplier-rendering-image')).toBeVisible();
      await expect(tid(page, 'supplier-tag')).toHaveText(['Not in plan: B15', 'Not in plan: B18']);
      expect(await expectTouchTargets(page, toolbar)).toBe(4);
      expect(await expectAllTouchTargets(page, card)).toBe(6);

      // Read codes: the stub's three suggested tags join the card.
      await expect(tid(page, 'supplier-tool-read-codes')).toBeEnabled();
      await tid(page, 'supplier-tool-read-codes').click();
      await expect(tid(page, 'supplier-suggested-tag')).toHaveCount(3, { timeout: 60_000 });
      expect(await expectTouchTargets(page, toolbar)).toBe(4);
      expect(await expectAllTouchTargets(page, card)).toBe(9);

      // AC-2: a tag and a suggested tag keep their drawn size (about 20 px tall, under 44) and take a tap 20 px above
      // and below their centre (a 44 px area reaches 22 px).
      for (const tag of [
        ...(await tid(page, 'supplier-tag').all()),
        ...(await tid(page, 'supplier-suggested-tag').all()),
      ]) {
        const size = await sizeOf(tag);
        expect(size.height).toBeGreaterThanOrEqual(18);
        expect(size.height).toBeLessThanOrEqual(24);
        expect(await tag.evaluate((el) => getComputedStyle(el).position)).toBe('absolute');
        for (const [dx, dy] of VERTICAL)
          expect(await tapFinds(tag, dx, dy), `tag tap at ${dx},${dy}`).toBe(true);
      }
      // A tap in the tap area picks the tag, as a tap on the tag does.
      const first = tid(page, 'supplier-tag').first();
      const at = (await first.boundingBox())!;
      await page.touchscreen.tap(at.x + at.width / 2, at.y + at.height / 2 + 20);
      await expect(first).toHaveAttribute('data-selected', 'true');

      // The files panel with the rendering open: the tag list (All, Flagged, two rows) and the three suggestions
      // (code, Confirm, Skip each) under the files.
      await openLeftPanel(page, true);
      await expect(tid(page, 'supplier-tag-row')).toHaveCount(2);
      await expect(tid(page, 'supplier-suggestion-row')).toHaveCount(3);
      expect(await expectAllTouchTargets(page, tid(page, 'supplier-tag-list'))).toBe(4);
      expect(await expectAllTouchTargets(page, tid(page, 'supplier-suggested'))).toBe(9);
      expect(await expectAllTouchTargets(page, panel)).toBe(22);
      await openLeftPanel(page, false);

      // The Tag tool: a tap on the rendering opens the code box.
      await tid(page, 'supplier-tool-tag').click();
      await expect(tid(page, 'supplier-tool-tag')).toHaveAttribute('aria-pressed', 'true');
      const img = (await tid(page, 'supplier-rendering-image').boundingBox())!;
      await tid(page, 'supplier-rendering-canvas').click({
        position: { x: img.width * 0.3, y: img.height * 0.4 },
      });
      await expect(tid(page, 'supplier-code-input')).toBeVisible();
      expect(await expectTouchTargets(page, tid(page, 'supplier-code-entry'))).toBe(1);
      await tid(page, 'supplier-code-input').press('Escape');
      await expect(tid(page, 'supplier-code-entry')).toHaveCount(0);

      // The two-page supplier PDF: View 1 and View 2 join the card.
      await openFile(page, '2020_elevations.pdf', true);
      await expect(tid(page, 'supplier-rendering-image')).toBeVisible();
      await expect(tid(page, 'supplier-view-chip')).toHaveText(['View 1', 'View 2']);
      expect(await expectTouchTargets(page, tid(page, 'supplier-views'))).toBe(2);
      expect(await expectAllTouchTargets(page, card)).toBe(6);

      // The order report: Read report.
      await openFile(page, 'order_report.pdf', true);
      await expect(tid(page, 'supplier-read-report')).toBeVisible();
      expect(await expectTouchTargets(page, tid(page, 'supplier-report'))).toBe(1);

      // The file list fails to load: "Try again" under Upload.
      // The page's own fetch refuses the list (the panel reads window.fetch when it loads; a network stub is not
      // used, since the service worker answers this request first).
      await page.addInitScript(() => {
        const real = window.fetch.bind(window);
        window.fetch = (input, init) => {
          const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
          if (/\/api\/projects\/[^/]+\/supplier-files$/.test(url.split('?')[0]!))
            return Promise.resolve(new Response('{}', { status: 500 }));
          return real(input, init);
        };
      });
      await page.reload();
      await openLeftPanel(page, true);
      await expect(tid(page, 'supplier-files-failed')).toBeVisible();
      expect(await expectAllTouchTargets(page, panel)).toBe(2);
    },
  );

  // AC-EZD-2130-3: with a mouse the controls keep the sizes their CSS gave before this ticket (see the top of the
  // file), and a tag takes no tap outside its drawn shape.
  test('AC-EZD-2130-3 desktop: the tools, tag rows, tags, boxes and the report button keep their desktop sizes', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const c = await company();
    await signInAs(c.email);
    await page.goto(`/projects/${c.project}/supplier`);
    await tid(page, 'supplier-upload-input').setInputFiles({
      name: 'kitchen_view.png',
      mimeType: 'image/png',
      buffer: await png(64),
    });
    await expect(tid(page, 'supplier-staged-file')).toHaveCount(1);
    expect((await sizeOf(tid(page, 'supplier-staged').locator('input').first())).height).toBe(42);
    expect((await sizeOf(tid(page, 'supplier-staged').locator('select'))).height).toBe(32);

    await openFile(page, 'rendering.png', false);
    await expect(tid(page, 'supplier-rendering-image')).toBeVisible();
    await expect(tid(page, 'supplier-tag')).toHaveCount(2);
    for (const id of ['supplier-tool-tag', 'supplier-tool-link', 'supplier-tool-read-codes'])
      expect((await sizeOf(tid(page, id))).height, id).toBe(32);
    for (const row of await tid(page, 'supplier-tag-row').all())
      expect((await sizeOf(row)).height).toBe(32);
    for (const tag of await tid(page, 'supplier-tag').all()) {
      const size = await sizeOf(tag);
      expect(size.height).toBeGreaterThanOrEqual(18);
      expect(size.height).toBeLessThanOrEqual(24);
      expect(await tag.evaluate((el) => getComputedStyle(el).position)).toBe('absolute');
      expect(await tag.evaluate((el) => getComputedStyle(el, '::after').content)).toBe('none');
      expect(await tapFinds(tag, 0, 0)).toBe(true);
      for (const [dx, dy] of VERTICAL)
        expect(await tapFinds(tag, dx, dy), `tag tap at ${dx},${dy}`).toBe(false);
    }

    await openFile(page, 'order_report.pdf', false);
    await expect(tid(page, 'supplier-read-report')).toBeVisible();
    expect((await sizeOf(tid(page, 'supplier-read-report'))).height).toBe(32);
  });
});
