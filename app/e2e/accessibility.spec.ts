// EZD-1708 (AC-EZD-1708-1 "An axe-core run on every editor tab, Settings page and phone screen reports no unnamed
// button"; 11 Accessibility and input "iPad touch targets at least 44 px. All icon buttons have labels and tooltips;
// keyboard shortcuts for rail tools"; vault/build/assumptions/EZD-1708.md Settled rows "Tool", "Which screens" and
// "AC added").
// - Desktop (untagged, 1600 x 1000): axe-core (@axe-core/playwright, rules button-name and link-name) on every editor
//   tab: Plan with each rail tool and each left panel tab opened in turn, RCP (the Ceiling view) with each ceiling
//   tool, Electrical, 3D, Render, Sheets, Detail, Reference, Supplier markup and Takeoff; and on every Settings nav
//   page with Billing and the two sub pages. Hidden controls are not in the tree (Q-0214), so axe reads only what the
//   user sees. On each rail every tool carries its key (aria-keyshortcuts) and its tooltip shows it.
// - @phone (390 x 844): the same axe run on S17 Field pack (each tab), S17b Field measure, S18 Client approval and
//   S18b Client edge choice.
// - @ipad (1180 x 820, touch): every control of the editor rail, header and edit bar, and of each Settings nav page,
//   is at least 44 x 44 px (the repo's expectTouchTargets; a page taller than the screen region by region, as
//   ezd-1980-ipad-touch-targets.spec.ts). Inline text links are not controls of this check (Settled "AC added").
// Every test makes its own company (never tenant 1). Seeds are copies of the screen-states specs
// (screen-states-editor-tabs/*, screen-states-phone-client/*). No import.meta or __dirname (lesson L-017).
import AxeBuilder from '@axe-core/playwright';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { Locator, Page } from '@playwright/test';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  expectTouchTargets,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { TOUCH_TARGET_SELECTOR } from '../test-harness/touch-targets';
import { seedFixtureS } from '../test-harness/projects-fixture';
import { ownerMember } from '../test-harness/projects-search-fixture';
import { removeSeededReference, seedReadyReference } from '../test-harness/reference/seed';
import { newClientToken } from '../src/server/sends/token';
import { seedFieldPack } from './fixtures/field-pack';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

const tid = (page: Page, id: string): Locator => page.getByTestId(id);
const views = (page: Page) => page.getByRole('navigation', { name: 'Views' });
const viewTab = (page: Page, name: string) =>
  views(page).getByRole('button', { name, exact: true });

// Every button and link axe finds without a name, as "where: rule target html", so a failure names the button.
async function expectAllNamed(page: Page, where: string) {
  const result = await new AxeBuilder({ page }).withRules(['button-name', 'link-name']).analyze();
  const unnamed = result.violations.flatMap((v) =>
    v.nodes.map((n) => `${where}: ${v.id} ${n.target.join(' ')} ${n.html.slice(0, 160)}`),
  );
  expect(unnamed, where).toEqual([]);
}

// A company with fixture S (P1 "bravo") and its owner (every permission), signed in.
async function ownerCompany(signInAs: (email: string) => Promise<unknown>) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const owner = await ownerMember(tenant);
  await signInAs(owner.email);
  return { tenant, ids, owner };
}

// The plan editor, ready, given the first input that loads the lock UI (screen-states-editor-tabs openEditor).
async function openEditor(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
    timeout: 30_000,
  });
  await page.mouse.move(800, 500);
  await page.mouse.move(810, 510);
}

const MORE = '[data-rail-tool="more-tools"]';
const railTool = (page: Page, id: string) =>
  page.locator(`[data-rail-tool="${id}"]`).locator('visible=true').first();

// The rail's tool ids, the ones under More tools included.
async function railIds(page: Page): Promise<string[]> {
  const read = () =>
    page
      .locator('[data-rail-tool]')
      .evaluateAll((els) => els.map((e) => e.getAttribute('data-rail-tool')!));
  const ids = new Set(await read());
  const more = page.locator(MORE);
  if (await more.isVisible()) {
    await more.click();
    for (const id of await read()) ids.add(id);
    await page.keyboard.press('Escape');
  }
  ids.delete('more-tools');
  return [...ids];
}

// The tool's button, opening More tools first when it sits there.
async function showTool(page: Page, id: string): Promise<Locator> {
  // EZD-2144: the rail measures its overflow after the editor opens, so under load a tool can move into More tools
  // (or More tools can appear) after the first look. Look again until the tool shows, opening More tools when the
  // tool is not on the rail; the tool must still become visible.
  const shown = railTool(page, id);
  await expect(async () => {
    const more = page.locator(MORE);
    if (
      !(await shown.isVisible()) &&
      (await more.isVisible()) &&
      (await more.getAttribute('aria-expanded')) !== 'true'
    )
      await more.click();
    await expect(shown).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 20_000 });
  return shown;
}

// 04 Tool rail "hovering shows a dark tooltip with name and shortcut": the button carries its key, and its tooltip
// shows it after the name.
async function expectKeyed(page: Page, id: string, where: string) {
  const button = await showTool(page, id);
  const key = await button.getAttribute('aria-keyshortcuts');
  expect(key, `${where}: ${id} has a key`).toMatch(/.+/);
  // A rail button's tooltip is the span after it; a More tools item shows its name and key in itself.
  const tip = await button.evaluate((b) => {
    const next = b.nextElementSibling;
    return (
      (next?.hasAttribute('data-rail-tooltip') ? next : b).querySelector('kbd')?.textContent ?? ''
    );
  });
  expect(tip, `${where}: ${id} tooltip shows its key`).toBe(key!.replace(/^Mod\+/, 'Ctrl+'));
  await page.keyboard.press('Escape');
}

// Opens each rail tool in turn (Settled "Which screens": "each rail panel opened in turn") and checks the page after
// each; a toggle is pressed again to close it. `skip`: tools another test covers (they change the whole screen).
async function eachRailTool(
  page: Page,
  where: string,
  o: { skip?: string[]; toggles?: string[] } = {},
) {
  const ids = await railIds(page);
  expect(ids.length, `${where}: rail tools`).toBeGreaterThan(0);
  for (const id of ids) {
    await expectKeyed(page, id, where);
    if (o.skip?.includes(id)) continue;
    const button = await showTool(page, id);
    if (await button.isDisabled()) continue;
    await button.click();
    await expectAllNamed(page, `${where} › ${id}`);
    if (o.toggles?.includes(id)) await (await showTool(page, id)).click();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
  }
}

async function eachLeftPanelTab(page: Page, where: string) {
  const tabs = await page
    .locator('[data-testid^="left-panel-tab-"]')
    .evaluateAll((els) => els.map((e) => e.getAttribute('data-testid')!));
  expect(tabs.length, `${where}: left panel tabs`).toBeGreaterThan(0);
  for (const t of tabs) {
    await tid(page, t).click();
    await expect(tid(page, t)).toHaveAttribute('aria-selected', 'true');
    await expectAllNamed(page, `${where} › ${t}`);
  }
}

// ---------- phone seeds (screen-states-phone-client/field-pack.ts and client.ts) ----------

const CREW = ['view_projects', 'check_off_tasks', 'photo_notes', 'flag_conflict'];

async function crewPack() {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  const sql = harnessSql();
  await sql`update public.project set name = 'Kitchen remodel', client_name = 'Hendricks' where id = ${project}::uuid`;
  await seedFieldPack(sql, {
    tenantId: tenant,
    projectId: project,
    rooms: ['Kitchen', 'Pantry'],
    versionNo: 2,
    taskCount: 3,
  });
  const crew = await createMember({ tenantId: tenant, scope: 'listed', listed: [project] });
  await setPermissions(tenant, crew.membershipId, CREW as never);
  return { project, crew };
}

const EDGE = '11111111-1111-4111-8111-111111111111';
const OFFERS = [
  {
    offerId: EDGE,
    kind: 'edge_profile',
    label: 'Countertop edge',
    choices: [
      { key: 'eased', label: 'Eased', priceDeltaTotal: 0 },
      { key: 'half_bullnose', label: 'Half bullnose', priceDeltaTotal: 412.5 },
    ],
  },
  {
    offerId: '33333333-3333-4333-8333-333333333333',
    kind: 'finish',
    label: 'Hardware',
    choices: [
      { key: 'pull', label: '5" pull' },
      { key: 'knob', label: 'Knob' },
    ],
  },
];

// A client send of version 3 of a "Hendricks kitchen" project, with two offers, expiring in 30 days.
async function clientLink(): Promise<string> {
  const tenant = await createTenant();
  const [project] = (await createProjects(tenant, 1)) as [string];
  const sql = harnessSql();
  await sql`update public.tenant set name = 'Worth Properties' where id = ${tenant}::uuid`;
  const [c] = await sql<{ id: string }[]>`
    insert into public.customer (tenant_id, name, email) values (${tenant}::uuid, 'Jo Hendricks', 'Jo@Example.com')
    returning id`;
  await sql`update public.project set name = 'Hendricks kitchen', customer_id = ${c!.id}::uuid where id = ${project}::uuid`;
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version, is_sent, version_no, sent_at)
    values (${project}::uuid, ${tenant}::uuid, '{}'::jsonb, 1, true, 3, now()) returning id`;
  const { token, hash } = newClientToken();
  await sql`
    insert into public.sent_package
      (tenant_id, project_id, model_version_id, kind, recipients, token_hash, created_at, expires_at, shared)
    values (${tenant}::uuid, ${project}::uuid, ${v!.id}::uuid, 'client', '["jo@example.com"]'::jsonb, ${hash},
      now(), now() + interval '30 days', ${sql.json({ offers: OFFERS } as never)})`;
  return token;
}

// A supplier rendering image (reference-supplier-sheets seedSourceFile, image kind).
async function seedRendering(tenant: string, project: string, appUserId: string) {
  const bytes = await sharp({
    create: { width: 64, height: 48, channels: 3, background: '#cccccc' },
  })
    .png()
    .toBuffer();
  const fileId = randomUUID();
  const path = `${tenant}/${project}/${fileId}`;
  const up = await adminDb()
    .storage.from('sources')
    .upload(path, bytes, { contentType: 'image/png' });
  if (up.error) throw up.error;
  await harnessSql()`
    insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
      size_bytes, uploaded_by, uploaded_at, supplier_name, supplier_contact_email)
    values (${fileId}::uuid, ${tenant}::uuid, ${project}::uuid, 'image', ${path}, 'rendering.png', 'image/png',
      ${bytes.length}, ${appUserId}::uuid, now(), '2020 Design', 'orders@supplier.example.test')`;
  return path;
}

// ---------- iPad: region by region (ezd-1980-ipad-touch-targets.spec.ts expectAllTouchTargets) ----------

const REGION_ATTR = 'data-ezd1708-region';
const REGION_MAX = 440;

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
        const scrolls = (el: Element) => el.scrollHeight > el.clientHeight + 1;
        while (
          up &&
          rootEl.contains(up) &&
          up.getBoundingClientRect().height <= max &&
          !scrolls(up)
        ) {
          region = up;
          up = up.parentElement;
        }
        chosen.add(region);
      }
      const outer = [...chosen].filter((r) => ![...chosen].some((o) => o !== r && o.contains(r)));
      document.querySelectorAll(`[${attr}]`).forEach((e) => e.removeAttribute(attr));
      outer.forEach((r, i) => r.setAttribute(attr, String(i)));
      return { total: targets.length, regions: outer.length };
    },
    { selector: TOUCH_TARGET_SELECTOR, attr: REGION_ATTR, max: REGION_MAX },
  );
  expect(total, 'controls on the screen').toBeGreaterThan(0);
  let checked = 0;
  for (let i = 0; i < regions; i++) {
    const region = page.locator(`[${REGION_ATTR}="${i}"]`);
    await region.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }));
    checked += await expectTouchTargets(page, region);
  }
  expect(checked, 'every control was checked').toBe(total);
  return checked;
}

// The Settings nav pages the owner sees, by href.
async function settingsPages(page: Page): Promise<string[]> {
  await page.goto('/settings/company');
  await expect(page.locator('[data-settings-nav]').first()).toBeVisible();
  const hrefs = await page
    .locator('[data-settings-nav]')
    .evaluateAll((els) =>
      els.map((e) => e.getAttribute('href') ?? e.querySelector('a')?.getAttribute('href') ?? ''),
    );
  return hrefs.filter((h) => h.startsWith('/settings/'));
}

// S15 to S15h and System status (Settled "Which screens").
const SETTINGS = [
  '/settings/company',
  '/settings/users',
  '/settings/title-block',
  '/settings/sheet-presets',
  '/settings/defaults',
  '/settings/catalog',
  '/settings/render-models',
  // EZD-2240
  '/settings/render-worker',
  '/settings/code-edition',
  '/settings/libraries',
  '/settings/system-status',
];

async function openSettings(page: Page, href: string) {
  await page.goto(href);
  const section = href.split('/')[2]!;
  await expect(
    page.locator(`[data-settings-page="${section}"]`).or(page.locator('main')).first(),
  ).toBeVisible();
  // The page's own reads have answered: nothing on it is still loading.
  await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 });
}

test.describe('EZD-1708 accessibility pass', () => {
  test.afterAll(async () => {
    try {
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test.describe('desktop: every editor tab, no unnamed button', () => {
    test('Plan: the page, each rail tool and each left panel tab', async ({ page, signInAs }) => {
      test.setTimeout(240_000);
      const { ids } = await ownerCompany(signInAs);
      await openEditor(page, ids.P1);
      await expectAllNamed(page, 'Plan');
      // Settled "AC added": the Fixtures panel items have a label and a tooltip (no key).
      await page.keyboard.press('f');
      await expect(railTool(page, 'fixtures')).toHaveAttribute('aria-pressed', 'true');
      await expect(tid(page, 'fixtures-panel')).toBeVisible({ timeout: 30_000 });
      const items = tid(page, 'fixtures-panel').getByRole('button');
      await expect(items.first()).toBeVisible();
      const untipped = await items.evaluateAll((els) =>
        els
          .filter((b) => (b.getAttribute('title') ?? '').trim() !== (b.textContent ?? '').trim())
          .map((b) => b.outerHTML.slice(0, 120)),
      );
      expect(untipped, 'Fixtures panel items without a tooltip').toEqual([]);
      await page.keyboard.press('Escape');
      // The rail tools 04 gives no key are on the rail (their keys are read below).
      expect(await railIds(page)).toEqual(
        expect.arrayContaining(['assistant', 'garage-door', 'check', 'help']),
      );
      // Ceiling and Reference change the whole screen: their own tests below.
      await eachRailTool(page, 'Plan', {
        skip: ['ceiling', 'reference'],
        toggles: ['assistant', 'catalog'],
      });
      await eachLeftPanelTab(page, 'Plan');
      // The Help panel open (its key, ?).
      await page.keyboard.press('?');
      await expect(tid(page, 'help-panel')).toBeVisible();
      await expectAllNamed(page, 'Plan › Help');
      await tid(page, 'help-close').click();
    });

    test('Plan: the lock held by someone else (banner, Request edit) and the Assistant key', async ({
      page,
      signInAs,
    }) => {
      test.setTimeout(120_000);
      const { tenant, ids } = await ownerCompany(signInAs);
      const holder = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
      await setPermissions(tenant, holder.membershipId, ['view_projects', 'edit_model'] as never);
      await harnessSql()`
        insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch, since)
        values (${ids.P1}::uuid, ${tenant}::uuid, ${holder.appUserId}::uuid, 9, now())
        on conflict (project_id) do update set holder_app_user_id = excluded.holder_app_user_id,
          lock_epoch = excluded.lock_epoch, since = excluded.since`;
      await openEditor(page, ids.P1);
      await expect(tid(page, 'lock-request-edit')).toBeVisible({ timeout: 30_000 });
      await expectAllNamed(page, 'Plan locked');
      // The Assistant key does what its button does now: opens the panel only while the button shows and is on.
      const assistant = page.locator('[data-rail-tool="assistant"]');
      const on = (await assistant.count()) > 0 && (await assistant.first().isEnabled());
      await page.locator('body').press('Shift+A');
      await expect(tid(page, 'assistant-panel')).toHaveCount(on ? 1 : 0);
      if (on) await page.locator('body').press('Shift+A');
      await tid(page, 'lock-request-edit').click();
      await expect(tid(page, 'lock-requested')).toBeVisible();
      await expectAllNamed(page, 'Plan locked › Requested');
    });

    test('RCP: the Ceiling view and each ceiling tool', async ({ page, signInAs }) => {
      test.setTimeout(180_000);
      const { ids } = await ownerCompany(signInAs);
      await openEditor(page, ids.P1);
      await (await showTool(page, 'ceiling')).click();
      await expect(railTool(page, 'ceiling-type')).toBeVisible();
      await expectAllNamed(page, 'RCP');
      await eachRailTool(page, 'RCP', { toggles: ['assistant'] });
    });

    test('Electrical: the panel and its tabs', async ({ page, signInAs }) => {
      test.setTimeout(120_000);
      const { ids } = await ownerCompany(signInAs);
      await openEditor(page, ids.P1);
      await page.keyboard.press('Shift+J'); // EZD-3040b: Electrical mode's key (E is the Plan's Devices tool)
      await expect(railTool(page, 'electrical')).toHaveAttribute('aria-pressed', 'true');
      await expect(tid(page, 'electrical-panel')).toBeVisible();
      await expectAllNamed(page, 'Electrical');
      const tabs = tid(page, 'electrical-panel').getByRole('tab');
      for (let i = 0; i < (await tabs.count()); i++) {
        await tabs.nth(i).click();
        await expectAllNamed(page, `Electrical › tab ${i + 1}`);
      }
    });

    test('3D: the view and its rail', async ({ page, signInAs }) => {
      test.setTimeout(180_000);
      const { ids } = await ownerCompany(signInAs);
      await openEditor(page, ids.P1);
      await viewTab(page, '3D').click();
      await expect(tid(page, 'scene-3d-home')).toBeVisible({ timeout: 60_000 });
      await expectAllNamed(page, '3D');
      for (const id of await railIds(page)) await expectKeyed(page, id, '3D');
      await tid(page, 'scene-3d-walk').click();
      await expect(tid(page, 'scene-3d-walk')).toHaveAttribute('aria-pressed', 'true');
      await expectAllNamed(page, '3D › Walk');
      await tid(page, 'scene-3d-orbit').click();
      await (await showTool(page, 'measure')).click();
      await expect(tid(page, 'scene-3d-measure')).toBeAttached();
      await expectAllNamed(page, '3D › Measure');
    });

    test('Render: the setup screen', async ({ page, signInAs }) => {
      test.setTimeout(180_000);
      const { ids } = await ownerCompany(signInAs);
      await openEditor(page, ids.P1);
      await viewTab(page, 'Render').click();
      // EZD-3147: the Render view opens on the bundle render's Cameras panel.
      await expect(tid(page, 'render-cameras-panel')).toBeVisible({ timeout: 60_000 });
      await expectAllNamed(page, 'Render');
      for (const id of await railIds(page)) await expectKeyed(page, id, 'Render');
      // The Style panel, on the kept AI path (render=ai), shown once an angle is chosen (EZD-1106's site photo, as
      // render-style.spec.ts).
      await page.goto(`/projects/${ids.P1}?render=ai`);
      await expectEditorReady(page);
      await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', { timeout: 30_000 });
      await viewTab(page, 'Render').click();
      await expect(tid(page, 'render-angle-panel')).toBeVisible({ timeout: 60_000 });
      await tid(page, 'render-photo-input').setInputFiles('e2e/fixtures/assistant/photo.heic');
      await expect(tid(page, 'render-style-panel')).toBeVisible({ timeout: 30_000 });
      await expectAllNamed(page, 'Render › Style');
    });

    test('Sheets: the screen and each sheet tool', async ({ page, signInAs }) => {
      test.setTimeout(180_000);
      const { ids } = await ownerCompany(signInAs);
      await openEditor(page, ids.P1);
      await viewTab(page, 'Sheets').click();
      await expect(tid(page, 'sheet-preview')).toBeVisible({ timeout: 60_000 });
      await expectAllNamed(page, 'Sheets');
      await eachRailTool(page, 'Sheets');
    });

    test('Detail: a new blank detail in the detail editor; its rail tools carry keys', async ({
      page,
      signInAs,
    }) => {
      test.setTimeout(180_000);
      const { ids } = await ownerCompany(signInAs);
      await page.goto(`/projects/${ids.P1}/details/new`);
      await expect(tid(page, 'detail-empty')).toBeVisible({ timeout: 30_000 });
      await expectAllNamed(page, 'Detail empty');
      await tid(page, 'detail-empty').getByRole('button', { name: '+ New detail' }).click();
      await tid(page, 'new-detail-title').fill('Floating shelf profile');
      await expectAllNamed(page, 'Detail › New detail');
      await page
        .getByRole('dialog', { name: 'New detail' })
        .getByRole('button', { name: 'Create' })
        .click();
      await expect(tid(page, 'detail-drawing')).toBeVisible();
      await expectAllNamed(page, 'Detail');
      // The detail rail's tools open the plan editor (S10), so their keys are read, not pressed.
      const ids2 = await railIds(page);
      expect(ids2).toEqual(
        expect.arrayContaining(['detail-callout', 'garage-door', 'check', 'help']),
      );
      for (const id of ids2) await expectKeyed(page, id, 'Detail');
    });

    test('Reference: reference mode with a drawn reference', async ({ page, signInAs }) => {
      test.setTimeout(180_000);
      const { tenant, ids } = await ownerCompany(signInAs);
      const ref = await seedReadyReference(adminDb(), { tenantId: tenant, projectId: ids.P1 });
      try {
        await openEditor(page, ids.P1);
        await expect(
          page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
        ).toBeAttached({
          timeout: 60_000,
        });
        await (await showTool(page, 'reference')).click();
        await expect(tid(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');
        await expectAllNamed(page, 'Reference');
        for (const id of await railIds(page)) await expectKeyed(page, id, 'Reference');
        await tid(page, 'reference-tab-files').click();
        await expectAllNamed(page, 'Reference › Files');
      } finally {
        await removeSeededReference(adminDb(), ref);
      }
    });

    test('Supplier markup: the screen with a rendering open; its rail tools carry keys', async ({
      page,
      signInAs,
    }) => {
      test.setTimeout(120_000);
      const { tenant, ids, owner } = await ownerCompany(signInAs);
      const stored = await seedRendering(tenant, ids.P1, owner.appUserId);
      try {
        await page.goto(`/projects/${ids.P1}/supplier`);
        await expect(tid(page, 'supplier-file').first()).toBeVisible({ timeout: 30_000 });
        await expectAllNamed(page, 'Supplier markup');
        for (const id of await railIds(page)) await expectKeyed(page, id, 'Supplier markup');
        await tid(page, 'supplier-file').filter({ hasText: 'rendering.png' }).click();
        await expect(tid(page, 'supplier-rendering-image')).toBeVisible();
        await expectAllNamed(page, 'Supplier markup › rendering');
        // The Select key does what Select's button does: back to the editor.
        await page.locator('body').press('v');
        await expect(page).toHaveURL(new RegExp(`/projects/${ids.P1}$`));
      } finally {
        await adminDb().storage.from('sources').remove([stored]);
      }
    });

    // EZD-3068: Takeoff is a header tab now, not a left panel tab.
    test('Takeoff: the header Takeoff tab', async ({ page, signInAs }) => {
      test.setTimeout(120_000);
      const { ids } = await ownerCompany(signInAs);
      await openEditor(page, ids.P1);
      await viewTab(page, 'Takeoff').click();
      await expect(tid(page, 'takeoff-table')).toBeVisible({ timeout: 30_000 });
      await expectAllNamed(page, 'Takeoff');
    });
  });

  test.describe('desktop: every Settings page, no unnamed button', () => {
    test('each Settings nav page, Billing, the full catalog and the printable code rule list', async ({
      page,
      signInAs,
    }) => {
      test.setTimeout(240_000);
      await ownerCompany(signInAs);
      const nav = await settingsPages(page);
      for (const href of SETTINGS) expect(nav, 'Settings nav').toContain(href);
      // Q-0790: Settings › Billing; the sub pages the Catalog and Code edition pages open.
      for (const href of [
        ...nav,
        '/settings/billing',
        '/settings/catalog/items',
        '/settings/code-edition/print',
      ]) {
        await openSettings(page, href);
        await expectAllNamed(page, href);
      }
      // Each Libraries tab.
      await openSettings(page, '/settings/libraries');
      const tabs = tid(page, 'libraries-tab');
      const n = await tabs.count();
      expect(n, 'Libraries tabs').toBeGreaterThan(1);
      for (let i = 0; i < n; i++) {
        await tabs.nth(i).click();
        await expect(page.locator('[aria-busy="true"]')).toHaveCount(0, { timeout: 20_000 });
        await expectAllNamed(page, `/settings/libraries › tab ${i + 1}`);
      }
      // The Users inspector, opened from a row.
      await openSettings(page, '/settings/users');
      await tid(page, 'user-row').first().click();
      await expect(tid(page, 'users-inspector-name')).toBeVisible();
      await expectAllNamed(page, '/settings/users › inspector');
    });
  });

  test.describe('phone: every phone screen, no unnamed button', () => {
    test('S17 Field pack: each tab', { tag: ['@phone'] }, async ({ page, signInAs }) => {
      test.setTimeout(120_000);
      const { project, crew } = await crewPack();
      await signInAs(crew.email);
      await page.goto(`/projects/${project}/field`);
      await expect(
        page.getByRole('heading', { name: 'Kitchen remodel · Hendricks' }),
      ).toBeVisible();
      await expectAllNamed(page, 'S17');
      const tabs = page.getByRole('tablist').first().getByRole('tab');
      const n = await tabs.count();
      expect(n, 'field pack tabs').toBeGreaterThan(1);
      for (let i = 0; i < n; i++) {
        await tabs.nth(i).click();
        await expect(tabs.nth(i)).toHaveAttribute('aria-selected', 'true');
        await expectAllNamed(page, `S17 › tab ${i + 1}`);
      }
    });

    test(
      'S17b Field measure: the start and a room being measured',
      { tag: ['@phone'] },
      async ({ page, signInAs }) => {
        test.setTimeout(120_000);
        const tenant = await createTenant();
        const [project] = (await createProjects(tenant, 1)) as [string];
        const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
        await setPermissions(tenant, m.membershipId, [
          'view_projects',
          'send_field_measurement',
        ] as never);
        await signInAs(m.email);
        await page.goto(`/projects/${project}/field-measure`);
        await expect(tid(page, 'field-measure')).toBeVisible();
        await expectAllNamed(page, 'S17b');
        await page.getByRole('button', { name: 'Rectangle' }).click();
        await expect(tid(page, 'keypad')).toBeVisible();
        await expectAllNamed(page, 'S17b › Rectangle');
      },
    );

    test(
      'S18 Client approval and S18b Client edge choice',
      { tag: ['@phone'] },
      async ({ page }) => {
        test.setTimeout(120_000);
        const token = await clientLink();
        await page.goto(`/c/${token}`);
        await expect(page.locator('[data-client-state="active"]')).toBeVisible();
        await expectAllNamed(page, 'S18');
        await tid(page, 'client-selections')
          .getByRole('button', { name: /Countertop edge/ })
          .click();
        await expect(page.locator('[data-client-state="step"]')).toHaveAttribute(
          'data-offer-id',
          EDGE,
        );
        await expectAllNamed(page, 'S18b');
      },
    );
  });

  test.describe('iPad: rail, header, edit bar and Settings controls at least 44 px', () => {
    test(
      'editor: the rail, the header and the edit bar',
      { tag: ['@ipad'] },
      async ({ page, signInAs }) => {
        test.setTimeout(120_000);
        const { ids } = await ownerCompany(signInAs);
        await page.goto(`/projects/${ids.P1}`);
        await expectEditorReady(page);
        await expect(tid(page, 'edit-bar')).toBeVisible();
        expect(
          await expectTouchTargets(page, page.locator('[data-shell-region="rail"]')),
        ).toBeGreaterThan(5);
        // The editor header (HeaderCard's <header>).
        expect(await expectTouchTargets(page, page.locator('header').first())).toBeGreaterThan(2);
        expect(await expectTouchTargets(page, tid(page, 'edit-bar'))).toBeGreaterThan(0);
      },
    );

    // EZD-2137 (AC-EZD-2137-1): no rail control is covered by another. On the GitHub run the Check button came
    // into the bottom group after the rail had counted its tools, and the count was not made again: More tools was
    // left under the Assistant button (vault/build/assumptions/EZD-2137.md).
    // AC-EZD-2137-3: the EZD-1708 test above ('editor: the rail, the header and the edit bar') is left exactly as it
    // was and no check is loosened; the two tests below put the rail in the state the GitHub runner left it in and
    // judge it with the same expectTouchTargets, and the EZD-230, EZD-1973 and EZD-2078 rail tests
    // (keyboard-shortcuts.spec.ts, assistant-panel.spec.ts, assistant-photo.spec.ts) run unchanged.
    // AC-EZD-2137-4 (the gate passes): the gate's e2e stage (scripts/check.mjs) runs these tests on the
    // ipad-landscape project.
    const railOf = (page: Page) => page.locator('[data-shell-region="rail"]');
    // The top group's controls that end below the top of the bottom group.
    const overBottom = (page: Page) => () =>
      railOf(page).evaluate((el) => {
        const bottom = el.querySelector('[data-rail="bottom"]')!.getBoundingClientRect().top;
        return Array.from(el.querySelectorAll('[data-rail="top"] [data-rail-tool]'))
          .filter((b) => b.getBoundingClientRect().bottom > bottom + 0.5)
          .map((b) => b.getAttribute('data-rail-tool'));
      });
    const openRail = async (page: Page, project: string) => {
      await page.goto(`/projects/${project}`);
      await expectEditorReady(page);
      const rail = railOf(page);
      // The whole bottom group: Assistant, Check and Help.
      for (const id of ['assistant', 'check', 'help']) {
        await expect(rail.locator(`[data-rail="bottom"] [data-rail-tool="${id}"]`)).toBeVisible();
      }
      await expect(rail.locator('[data-rail-tool="more-tools"]')).toBeVisible();
      return rail;
    };

    test(
      'EZD-2137 editor rail: More tools stays clear of Assistant when the browser sends the rail no resize notice',
      { tag: ['@ipad'] },
      async ({ page, signInAs }) => {
        test.setTimeout(120_000);
        const { ids } = await ownerCompany(signInAs);
        // The rail's top group gets no ResizeObserver notice (as on a page that draws no frames); every other
        // observer on the page works as usual.
        await page.addInitScript(() => {
          const Real = window.ResizeObserver;
          window.ResizeObserver = class extends Real {
            override observe(target: Element, options?: ResizeObserverOptions): void {
              if (target.closest('[data-rail="top"]') !== null) return;
              super.observe(target, options);
            }
          };
        });
        const rail = await openRail(page, ids.P1);
        await expect.poll(overBottom(page)).toEqual([]);
        expect(await expectTouchTargets(page, rail)).toBeGreaterThan(5);
      },
    );

    test(
      'EZD-2137 editor rail: no control is covered after the tools grow, and upright',
      { tag: ['@ipad'] },
      async ({ page, signInAs }) => {
        test.setTimeout(120_000);
        const { ids } = await ownerCompany(signInAs);
        const rail = await openRail(page, ids.P1);
        const more = rail.locator('[data-rail-tool="more-tools"]');
        await expect.poll(overBottom(page)).toEqual([]);

        // The top tools grow and the top group's box does not (the bottom group is left as it is): the rail moves
        // more tools into More tools. Set through the style object: the page's content security policy keeps out
        // an added style sheet.
        await rail.evaluate((el) => {
          for (const b of Array.from(
            el.querySelectorAll<HTMLElement>('[data-rail="top"] [data-rail-tool]'),
          )) {
            b.style.setProperty('height', '56px', 'important');
          }
        });
        await expect(more).toHaveCSS('height', '56px');
        await expect.poll(overBottom(page)).toEqual([]);
        expect(await expectTouchTargets(page, rail)).toBeGreaterThan(3);

        // Upright (820 x 1180, the iPad Air turned).
        const size = page.viewportSize()!;
        await page.setViewportSize({ width: size.height, height: size.width });
        await expect(rail.locator('[data-rail-tool="assistant"]')).toBeVisible();
        await expect.poll(overBottom(page)).toEqual([]);
        expect(await expectTouchTargets(page, rail)).toBeGreaterThan(5);
      },
    );

    test('each Settings nav page', { tag: ['@ipad'] }, async ({ page, signInAs }) => {
      test.setTimeout(240_000);
      await ownerCompany(signInAs);
      for (const href of await settingsPages(page)) {
        await openSettings(page, href);
        await expectAllTouchTargets(page, page.locator('main'));
      }
    });
  });
});
