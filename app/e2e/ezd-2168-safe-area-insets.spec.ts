// EZD-2168 (a11y audit 2026-12-17 N1; AC-EZD-2168-1, AC-EZD-2168-3): with the iPhone's safe-area insets simulated,
// each screen the ticket names keeps its edge controls inside the safe area: the field pack lists, tab bar and
// opened detail view, the field measure keypad, the client page's Approve bar, full-screen plan and compare sheet,
// sign-in, and the editor's bottom status bar.
// The insets are those of an iPhone 13 (390 x 844): upright 47 px top and 34 px bottom (notch and home bar),
// sideways 47 px each side and 21 px bottom; the editor's iPad home bar is 20 px. The phone project runs WebKit,
// which has no way to simulate insets, so each test, tagged for the phone project, opens a Chromium page with the
// phone's settings and sets the insets with Emulation.setSafeAreaInsetsOverride (vault/build/assumptions/EZD-2168.md).
// AC-EZD-2168-2 (no insets: as before) is e2e/ezd-2122-safe-area-insets.spec.ts and the screenshot specs, unchanged;
// the style rules are src/field-pack/ezd-2168-safe-area-insets-css.test.ts.
// Seeds are copies of ezd-2122-safe-area-insets.spec.ts, field-measure-keypad.spec.ts, client-plans.spec.ts and
// option-choice.spec.ts. Each test makes its own company (never tenant 1), except the editor shell (/dev/shell, as
// build-gate-phase-00.spec.ts).
import { randomUUID } from 'node:crypto';
import { devices, type Browser, type Locator, type Page } from '@playwright/test';
import sharp from 'sharp';
import { newClientToken } from '../src/server/sends/token';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  harnessSql,
  JOSH_EMAIL,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { signInAs } from '../test-harness/e2e/sign-in-as';
import { waitForStreamedContentIn } from '../test-harness/e2e/streamed-page';
import { F1, seededStored } from '../src/field-pack/plan/test-model';
import { seedFieldPack } from './fixtures/field-pack';

type Insets = { top: number; right: number; bottom: number; left: number };
type Size = { width: number; height: number };

const UPRIGHT: { size: Size; insets: Insets } = {
  size: { width: 390, height: 844 },
  insets: { top: 47, right: 0, bottom: 34, left: 0 },
};
const SIDEWAYS: { size: Size; insets: Insets } = {
  size: { width: 844, height: 390 },
  insets: { top: 0, right: 47, bottom: 21, left: 47 },
};

const CREW = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'];
const made: { tenant: string; project: string }[] = [];

// The descriptors without their browser (the stand-in is Chromium).
function withoutBrowser(
  d: (typeof devices)[string],
): Omit<(typeof devices)[string], 'defaultBrowserType'> {
  return Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'defaultBrowserType')) as Omit<
    (typeof devices)[string],
    'defaultBrowserType'
  >;
}
const IPHONE = withoutBrowser(devices['iPhone 13']);
const IPAD = withoutBrowser(devices['iPad Pro 11 landscape']);

// A Chromium page with the phone's settings and the given insets, its goto waiting for streamed content as the
// harness's own pages do.
async function standIn(
  browser: Browser,
  baseURL: string,
  at: { size: Size; insets: Insets },
): Promise<Page> {
  const context = await browser.newContext({
    ...IPHONE,
    viewport: at.size,
    screen: at.size,
    baseURL,
  });
  waitForStreamedContentIn(context);
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: at.insets });
  return page;
}

// The insets the page reads, so a test fails loudly if the override did not take.
async function expectInsets(page: Page, insets: Insets) {
  const read = await page.evaluate(() => {
    const probe = document.createElement('div');
    probe.style.padding =
      'env(safe-area-inset-top, 0px) env(safe-area-inset-right, 0px) env(safe-area-inset-bottom, 0px) env(safe-area-inset-left, 0px)';
    document.body.appendChild(probe);
    const s = getComputedStyle(probe);
    const out = [s.paddingTop, s.paddingRight, s.paddingBottom, s.paddingLeft];
    probe.remove();
    return out;
  });
  expect(read).toEqual([insets.top, insets.right, insets.bottom, insets.left].map((n) => `${n}px`));
}

// The element's box, as the screen shows it, lies inside the safe area (to within a subpixel: a scrolled page's
// scroll offset is whole pixels while its lines are not).
const SUBPIXEL = 0.5;
async function expectInside(l: Locator, at: { size: Size; insets: Insets }, what: string) {
  await expect(l, what).toBeVisible();
  const b = await l.evaluate((el) => {
    const r = el.getBoundingClientRect();
    return { top: r.top, right: r.right, bottom: r.bottom, left: r.left };
  });
  const { size, insets } = at;
  expect(b.top, `${what}: top`).toBeGreaterThanOrEqual(insets.top - SUBPIXEL);
  expect(b.left, `${what}: left`).toBeGreaterThanOrEqual(insets.left - SUBPIXEL);
  expect(b.right, `${what}: right`).toBeLessThanOrEqual(size.width - insets.right + SUBPIXEL);
  expect(b.bottom, `${what}: bottom`).toBeLessThanOrEqual(size.height - insets.bottom + SUBPIXEL);
}

async function fieldProject() {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  await seedFieldPack(harnessSql(), {
    tenantId: tenant,
    projectId: project,
    rooms: [],
    floor: F1,
    objects: seededStored().filter((o) => o.id !== F1),
  });
  const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
  await setPermissions(tenant, crew.membershipId, CREW as never);
  return { project, email: crew.email };
}

async function measureProject() {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  const a = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, a.membershipId, ['view_projects', 'send_field_measurement']);
  return { project, email: a.email };
}

async function upload(
  bucket: 'renders' | 'exports',
  path: string,
  body: Buffer,
  contentType: string,
) {
  const up = await adminDb().storage.from(bucket).upload(path, body, { contentType, upsert: true });
  if (up.error) throw up.error;
}

const SHEETS = [
  { number: 'A0.0', title: 'Cover', width: 2400, height: 1600, thumbWidth: 400, thumbHeight: 267 },
  {
    number: 'A1.0',
    title: 'Existing',
    width: 2400,
    height: 1600,
    thumbWidth: 400,
    thumbHeight: 267,
  },
];

// A client send sharing the permit set, its sheet images done (client-plans.spec.ts sheetSend 'ready'), and one
// option group A, B, C with renders of A and B on one camera view (option-choice.spec.ts optionSend).
async function clientSend(): Promise<string> {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  made.push({ tenant, project });
  const sql = harnessSql();
  await sql`update public.tenant set name = 'Worth Properties' where id = ${tenant}::uuid`;
  await sql`update public.project set name = 'Hendricks kitchen' where id = ${project}::uuid`;
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
    values (${project}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, 1, now()) returning id`;
  const group = randomUUID();
  const options = { A: randomUUID(), B: randomUUID(), C: randomUUID() };
  const names = { A: 'Ridge only', B: 'Three beams', C: 'Coffered' } as const;
  for (const l of ['A', 'B', 'C'] as const) {
    await sql`
      insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq)
      values (${project}::uuid, ${options[l]}::uuid, ${tenant}::uuid, 'design_option',
        ${sql.json({ groupId: group, groupName: 'Ceiling beams', label: l, name: names[l], status: 'sent', modelDelta: [] })},
        1, 1)`;
  }
  const [offer] = await sql<{ id: string }[]>`
    insert into public.selection_offer (tenant_id, project_id, kind, subject_id, choices, price_deltas)
    values (${tenant}::uuid, ${project}::uuid, 'option_group', ${group}::uuid,
      ${[options.A, options.B, options.C]}::uuid[], '{0,0,0}'::numeric[]) returning id`;
  const [view] = await sql<{ id: string }[]>`
    insert into public.camera_view (tenant_id, project_id, name, mode, position, target, up, fov)
    values (${tenant}::uuid, ${project}::uuid, 'Kitchen', 'orbit', '{60,60,54}', '{60,60,40}', '{0,0,1}', 60)
    returning id`;
  const renders = { A: randomUUID(), B: randomUUID() };
  let no = 0;
  for (const l of ['A', 'B'] as const) {
    const dir = `${tenant}/${project}/${renders[l]}`;
    await sql`
      insert into public.render (id, tenant_id, project_id, model_version_id, tier, style, render_no, status, code,
        camera_view_id, design_option_id, output_path, preview_path, thumb_path)
      values (${renders[l]}::uuid, ${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'standard', 'Daylight', ${++no},
        'client_ready', ${'K0' + no}, ${view!.id}::uuid, ${options[l]}::uuid, ${`${dir}/full.png`}, ${`${dir}/1600.jpg`},
        ${`${dir}/400.jpg`})`;
    for (const [name, w, h] of [
      ['1600.jpg', 1600, 1200],
      ['400.jpg', 400, 300],
    ] as const) {
      const jpeg = await sharp({
        create: { width: w, height: h, channels: 3, background: '#7a4b2a' },
      })
        .jpeg()
        .toBuffer();
      await upload('renders', `${dir}/${name}`, jpeg, 'image/jpeg');
    }
  }
  const sendId = randomUUID();
  const snap = (l: string, size: number) =>
    `${tenant}/${project}/sent/${sendId}/option-${l}-${size}.jpg`;
  for (const l of ['A', 'B', 'C']) {
    for (const [size, w, h] of [
      [1600, 1600, 1200],
      [400, 400, 300],
    ] as const) {
      const jpeg = await sharp({
        create: { width: w, height: h, channels: 3, background: '#e8e4dc' },
      })
        .jpeg()
        .toBuffer();
      await upload('exports', snap(l, size), jpeg, 'image/jpeg');
    }
  }
  const shared = {
    offers: [],
    renders: (['A', 'B'] as const).map((l) => ({
      renderId: renders[l],
      thumbPath: 'x',
      previewPath: 'x',
    })),
    optionGroups: [
      {
        groupId: group,
        groupName: 'Ceiling beams',
        offerId: offer!.id,
        uploadId: randomUUID(),
        options: (['A', 'B', 'C'] as const).map((l) => ({
          optionId: options[l],
          label: l,
          name: names[l],
          spec: null,
          snapshot: { full: snap(l, 1600), thumb: snap(l, 400) },
        })),
      },
    ],
  };
  const { token, hash } = newClientToken();
  await sql`
    insert into public.sent_package
      (id, tenant_id, project_id, model_version_id, kind, recipients, token_hash, expires_at, shared, sheet_set_kind)
    values (${sendId}::uuid, ${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'client', '["client@example.test"]'::jsonb,
      ${hash}, now() + interval '30 days', ${sql.json(shared)}, 'permit')`;
  const dir = `${tenant}/${project}/client-sheets/${sendId}`;
  for (let i = 0; i < SHEETS.length; i++) {
    const nn = String(i + 1).padStart(2, '0');
    for (const [name, w, h] of [
      [`${nn}.webp`, 2400, 1600],
      [`${nn}-thumb.webp`, 400, 267],
    ] as const) {
      const webp = await sharp({
        create: { width: w, height: h, channels: 3, background: '#ffffff' },
      })
        .webp()
        .toBuffer();
      await upload('exports', `${dir}/${name}`, webp, 'image/webp');
    }
  }
  await sql`insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, progress, result)
    values (${tenant}::uuid, ${project}::uuid, 'client_sheet_images', ${sql.json({ sentPackageId: sendId })},
      'done', 5, 100, ${sql.json({ dir, sheets: SHEETS })})`;
  return token;
}

test.afterAll(async () => {
  try {
    for (const m of made) {
      for (const bucket of ['renders', 'exports'] as const) {
        const rows = await harnessSql()<{ name: string }[]>`
          select name from storage.objects where bucket_id = ${bucket} and name like ${`${m.tenant}/${m.project}/%`}`;
        if (rows.length > 0)
          await adminDb()
            .storage.from(bucket)
            .remove(rows.map((r) => r.name));
      }
    }
    await cleanup();
  } finally {
    await closeHarness();
  }
});

test.describe('EZD-2168 phone screens clear the notch and the home bar', () => {
  let chromium: Browser;
  test.beforeAll(async ({ playwright }) => {
    chromium = await playwright.chromium.launch();
  });
  test.afterAll(async () => {
    await chromium?.close();
  });

  for (const at of [UPRIGHT, SIDEWAYS]) {
    const way = at === UPRIGHT ? 'upright' : 'sideways';

    test(
      `AC-EZD-2168-1, AC-EZD-2168-3 field pack ${way}: the lists, the tab bar and the opened detail view stay inside the safe area`,
      { tag: ['@phone'] },
      async ({ baseURL }) => {
        const { project, email } = await fieldProject();
        const page = await standIn(chromium, baseURL!, at);
        await signInAs(page, email);
        await page.goto(`/projects/${project}/field`);
        await expect(page.getByTestId('field-pack')).toHaveAttribute('data-state', 'ready');
        await expectInsets(page, at.insets);

        await expectInside(page.locator('[data-phone-title]'), at, 'phone header title');
        const rooms = page.getByRole('group', { name: 'Rooms' });
        for (const chip of await rooms.getByRole('button').all()) {
          await expectInside(chip, at, `room chip ${(await chip.textContent()) ?? ''}`);
        }
        for (const tab of await page
          .getByRole('tablist', { name: 'Field pack tabs' })
          .getByRole('tab')
          .all()) {
          await expectInside(tab, at, `tab ${(await tab.textContent()) ?? ''}`);
        }
        await expectInside(page.getByTestId('layers-button'), at, 'Layers button');

        await page.getByRole('button', { name: 'Detail 3' }).click();
        const view = page.getByTestId('detail-view');
        await expect(view.getByTestId('detail-svg')).toBeVisible();
        await expectInside(view.getByRole('heading', { name: 'Detail 3' }), at, 'detail title');
        await expectInside(page.getByTestId('detail-view-close'), at, 'detail Close');
        await expectInside(view.getByRole('button', { name: 'Zoom in' }), at, 'detail Zoom in');
        await expectInside(view.getByRole('button', { name: 'Zoom out' }), at, 'detail Zoom out');
        // Detail 3 has an extruded piece, whose viewer sits below the drawing at the foot of the view.
        await expectInside(view.getByTestId('detail-solid-canvas'), at, 'detail piece viewer');
        await page.context().close();
      },
    );

    test(
      `AC-EZD-2168-1, AC-EZD-2168-3 field measure ${way}: the header and every keypad key stay inside the safe area`,
      { tag: ['@phone'] },
      async ({ baseURL }) => {
        const { project, email } = await measureProject();
        const page = await standIn(chromium, baseURL!, at);
        await signInAs(page, email);
        await page.goto(`/projects/${project}/field-measure`);
        await expectInsets(page, at.insets);
        await page.getByRole('button', { name: 'L-shape' }).click();
        const keypad = page.getByTestId('keypad');
        await expect(keypad).toBeVisible();
        await expectInside(
          page.getByTestId('field-measure').getByRole('link').first(),
          at,
          'field measure back link',
        );
        // The phone frame's main scrolls; at its end the last keypad row is above the home bar.
        await page
          .locator('[data-phone-region="main"]')
          .evaluate((el) => el.scrollTo({ top: el.scrollHeight }));
        const keys = await keypad.locator('[data-key]').all();
        expect(keys.length).toBeGreaterThan(0);
        for (const key of keys) {
          await expectInside(key, at, `keypad key ${(await key.getAttribute('data-key')) ?? ''}`);
        }
        // The disclaimer line ends the scrolled page, below the keypad.
        await expectInside(page.getByTestId('disclaimer'), at, 'disclaimer line');
        await page.context().close();
      },
    );

    test(
      `AC-EZD-2168-1, AC-EZD-2168-3 client page ${way}: the header, the Approve bar, the full-screen plan and the compare sheet stay inside the safe area`,
      { tag: ['@phone'] },
      async ({ baseURL }) => {
        const token = await clientSend();
        const page = await standIn(chromium, baseURL!, at);
        await page.goto(`/c/${token}`);
        await expectInsets(page, at.insets);

        await expectInside(page.getByTestId('client-company'), at, 'client company name');
        await expectInside(page.getByRole('button', { name: 'Menu' }), at, 'client Menu button');
        await expectInside(page.getByTestId('client-approve'), at, 'Approve');

        await page.getByTestId('client-compare').click();
        const sheet = page.getByTestId('client-compare-sheet');
        await expect(sheet).toHaveAttribute('data-inline-dialog', '');
        await expectInside(sheet.getByRole('heading'), at, 'compare heading');
        await expectInside(sheet.getByRole('button', { name: 'Close' }), at, 'compare Close');
        await sheet.getByRole('button', { name: 'Close' }).click();
        await expect(sheet).toHaveCount(0);

        await page.getByRole('tab', { name: 'Plans' }).click();
        await page.getByRole('button', { name: 'Open sheet A1.0 Existing' }).click();
        const viewer = page.getByTestId('client-sheet-viewer');
        await expect(viewer).toBeVisible();
        await expectInside(viewer.getByRole('button', { name: 'Close' }), at, 'plan Close');
        await expectInside(viewer.getByTestId('client-sheet-stage'), at, 'plan sheet');
        await page.context().close();
      },
    );

    test(
      `AC-EZD-2168-1, AC-EZD-2168-3 sign-in ${way}: every control stays inside the safe area`,
      { tag: ['@phone'] },
      async ({ baseURL }) => {
        const page = await standIn(chromium, baseURL!, at);
        await page.goto('/sign-in');
        await expectInsets(page, at.insets);
        const controls = page.locator('main').locator('button:visible, a:visible, input:visible');
        await expect(controls.first()).toBeVisible();
        // The page scrolls when it is taller than the screen; each control is read with the page scrolled to it,
        // first at the top, then at the end.
        await expectInside(controls.first(), at, 'first sign-in control');
        await page.evaluate(() => window.scrollTo({ top: document.documentElement.scrollHeight }));
        await expectInside(controls.last(), at, 'last sign-in control');
        for (const c of await controls.all()) {
          const box = await c.evaluate((el) => {
            const r = el.getBoundingClientRect();
            return { left: r.left, right: r.right };
          });
          expect(box.left).toBeGreaterThanOrEqual(at.insets.left);
          expect(box.right).toBeLessThanOrEqual(at.size.width - at.insets.right);
        }
        await page.context().close();
      },
    );
  }

  test(
    'AC-EZD-2168-1, AC-EZD-2168-3 the editor on a phone upright: its notice and links stay inside the safe area',
    { tag: ['@phone'] },
    async ({ baseURL }) => {
      const page = await standIn(chromium, baseURL!, UPRIGHT);
      await signInAs(page, JOSH_EMAIL);
      await page.goto('/dev/shell');
      await expectInsets(page, UPRIGHT.insets);
      // The notice is a padded paragraph whose box starts at the screen's top; its text is what must clear the notch.
      const notice = page.locator('[data-phone-notice]');
      await expect(notice).toBeVisible();
      const text = await notice.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el);
        const r = range.getBoundingClientRect();
        return { top: r.top, left: r.left, right: r.right };
      });
      expect(text.top, 'editor phone notice text: top').toBeGreaterThanOrEqual(UPRIGHT.insets.top);
      expect(text.left).toBeGreaterThanOrEqual(UPRIGHT.insets.left);
      expect(text.right).toBeLessThanOrEqual(UPRIGHT.size.width - UPRIGHT.insets.right);
      await expectInside(page.getByTestId('phone-projects'), UPRIGHT, 'Projects link');
      await page.context().close();
    },
  );

  // The editor's bottom edge: on a phone the editor shows its phone notice (a phone frame, upright above); its
  // bottom status bar is on an iPad, whose home bar is 20 px (sideways, no notch).
  test(
    "AC-EZD-2168-1, AC-EZD-2168-3 the editor's bottom status bar stays above an iPad's home bar",
    { tag: ['@phone'] },
    async ({ baseURL }) => {
      const at = {
        size: { width: 1180, height: 820 },
        insets: { top: 0, right: 0, bottom: 20, left: 0 },
      };
      const context = await chromium.newContext({
        ...IPAD,
        viewport: at.size,
        screen: at.size,
        baseURL,
      });
      waitForStreamedContentIn(context);
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: at.insets });
      await signInAs(page, JOSH_EMAIL);
      await page.goto('/dev/shell');
      await expectInsets(page, at.insets);
      await expectInside(page.locator('[data-shell-region=status-bar]'), at, 'status bar');
      await context.close();
    },
  );
});
