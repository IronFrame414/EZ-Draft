// EZD-922a Reference states (screen 11): S11 States "Empty: no reference uploaded; prompt to upload DXF", "Error: ...
// Unreadable file: error message with Upload again", "View-only (edit lock elsewhere): markup and convert disabled;
// comments still allowed", "Offline: ... upload and export need network"; R26 R16 "N entities of type X not drawn";
// vault/build/assumptions/EZD-922a.md Settled "Empty and error", "View only", "Offline", "Not drawn readout", "Events".
// Untagged, so desktop 1600 x 1000. The test makes its own company (never tenant 1); its jobs, stored objects and
// company are removed in afterAll.
// - AC-1: with no reference the Reference button (Shift+R) opens the canvas card "No architect drawing yet" with
//   "Upload DXF" (Upload references; none without it). Upload DXF sends the fixture DXF; the conversion job runs and
//   the reference is drawn. No event is added here (Settled "Events").
// - AC-2: a binary DXF uploaded the same way is not read: "Couldn't read {name}." with "Upload again".
// - AC-3: while another user holds the edit lock, an editor (Edit model, Add markup) has Convert off in the tool bar,
//   the action box and the Files tab, Cloud, Arrow, Text and Dimension off, and Comment on; a comment saves.
// - AC-4: offline, Upload new version, Export markup and Upload DXF are off with "Needs connection".
// - AC-5: the fixture's not-read entities (architect-plan.dxf.expected.json notRead) show in the status bar as
//   "Not drawn" with "{n} entity · {t} type", and the popover lists "{n} entity of type {X} not drawn".
// No import.meta or __dirname (L-017).
// EZD-2201 (AC-EZD-2201-3): this spec passes 20 runs in a row with 4 workers, with no longer timeout and no retry; its
// jobs finish on screen even when every live job message is lost (lib/jobs/quiet-reads.ts).
import type { Page } from '@playwright/test';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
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
import { seedReadyReference } from '../test-harness/reference/seed';
import { expectEditorReady } from '../test-harness/e2e/editor-ready';

type Win = {
  __ezdraftPlan: {
    handle: {
      setView(v: { x: number; y: number; ppi: number }): void;
      modelToScreen(p: { x: number; y: number }): { x: number; y: number };
    };
  };
};

function repoRoot(): string {
  let dir = process.cwd();
  for (;;) {
    if (existsSync(path.join(dir, 'pnpm-workspace.yaml'))) return dir;
    const up = path.dirname(dir);
    if (up === dir) throw new Error('no pnpm-workspace.yaml above ' + process.cwd());
    dir = up;
  }
}

const ARCH = path.join(repoRoot(), 'fixtures/synthetic/architect-plan.dxf');
const EXPECTED = JSON.parse(readFileSync(`${ARCH}.expected.json`, 'utf8')) as {
  notRead: Record<string, number>;
};
// A binary DXF (docs/architecture.md DXF "binary ... not parsed"): the sentinel the parser refuses, then bytes.
const BINARY_DXF = {
  name: 'plan-binary.dxf',
  mimeType: 'image/vnd.dxf',
  buffer: Buffer.concat([
    Buffer.from('AutoCAD Binary DXF\r\n\u001a\u0000', 'latin1'),
    Buffer.from([0, 0, 2, 0x53, 0x45, 0x43, 0x54, 0x49, 0x4f, 0x4e, 0]),
  ]),
};

const id = (page: Page, testId: string) => page.getByTestId(testId);

async function openEditor(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expectEditorReady(page);
}

// The Reference button may sit in the rail's More tools flyout for an editor's longer rail.
async function pressReference(page: Page) {
  const button = page.locator('[data-rail-tool="reference"]');
  await expect(button.or(page.locator('[data-rail-tool="more-tools"]')).first()).toBeVisible();
  if (!(await button.isVisible())) await page.locator('[data-rail-tool="more-tools"]').click();
  await button.click();
  await page.mouse.move(800, 500);
}

async function openDrawnReference(page: Page, projectId: string) {
  await openEditor(page, projectId);
  await expect(
    page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
  ).toBeAttached({ timeout: 60_000 });
  // Model (0, 0) at region px (200, 700), 8/3 px per inch: the drawing is in view.
  await page.evaluate(() =>
    (window as unknown as Win).__ezdraftPlan.handle.setView({ x: -75, y: 262.5, ppi: 8 / 3 }),
  );
  await page.keyboard.press('Shift+R');
  await expect(id(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');
}

test.describe('EZD-922a Reference states', () => {
  let tenant = '';
  let ids: Record<string, string> = {};

  test.beforeAll(async () => {
    tenant = await createTenant();
    ids = await seedFixtureS(tenant);
  });

  test.afterAll(async () => {
    try {
      if (tenant) {
        const outs = await harnessSql()<{ manifest_path: string | null }[]>`
          select manifest_path from public.reference_drawing where tenant_id = ${tenant}::uuid`;
        for (const o of outs) {
          if (!o.manifest_path) continue;
          const dir = o.manifest_path.slice(0, o.manifest_path.lastIndexOf('/'));
          const { data } = await adminDb().storage.from('jobs').list(dir, { limit: 1000 });
          const names = (data ?? []).map((f) => `${dir}/${f.name}`);
          if (names.length > 0) await adminDb().storage.from('jobs').remove(names);
        }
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

  // AC-EZD-2199-3: this test must pass 20 runs in a row with 4 workers beside the other reference specs, with no
  // longer timeout and no retry (the claimed reference_convert job now always ends: runner.ts, EZD-2199).
  test('AC-EZD-922a-1 with no reference the upload prompt shows, and Upload DXF draws the reference', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(240_000);
    const viewer = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, viewer.membershipId, ['view_projects']);
    const uploader = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, uploader.membershipId, [
      'view_projects',
      'edit_model',
      'upload_references',
    ]);

    // Without Upload references: the prompt, no upload button.
    await signInAs(viewer.email);
    await openEditor(page, ids.P1!);
    await pressReference(page);
    await expect(id(page, 'reference-empty')).toHaveAttribute('data-reference-empty', 'empty');
    await expect(id(page, 'reference-empty-title')).toHaveText('No architect drawing yet');
    await expect(id(page, 'reference-empty-upload')).toHaveCount(0);

    // With Upload references: Upload DXF.
    await signInAs(uploader.email);
    await openEditor(page, ids.P1!);
    await pressReference(page);
    await expect(id(page, 'reference-empty-title')).toHaveText('No architect drawing yet');
    const upload = id(page, 'reference-empty-upload');
    await expect(upload).toHaveText('Upload DXF');
    await expect(upload).toBeEnabled();

    // A DWG gets the DXF prompt and is not sent.
    await id(page, 'reference-empty-input').setInputFiles({
      name: 'plan.dwg',
      mimeType: 'application/acad',
      buffer: Buffer.from('AC1032'),
    });
    await expect(id(page, 'reference-dwg-prompt')).toHaveText(
      'Save this drawing as DXF and upload the DXF',
    );

    await id(page, 'reference-empty-input').setInputFiles([ARCH]);
    await expect(
      page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
    ).toBeAttached({ timeout: 120_000 });
    await expect(id(page, 'reference-empty')).toHaveCount(0);
    await expect(id(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');
    await expect(id(page, 'status-reference-file')).toHaveText('architect-plan.dxf');

    const rows = await harnessSql()<{ status: string; rev_label: string | null }[]>`
      select status, rev_label from public.reference_drawing where project_id = ${ids.P1!}::uuid`;
    expect(rows).toEqual([{ status: 'ready', rev_label: 'A' }]);
  });

  test('AC-EZD-922a-2 an unreadable file shows the error and Upload again', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(240_000);
    const uploader = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, uploader.membershipId, [
      'view_projects',
      'edit_model',
      'upload_references',
    ]);
    await signInAs(uploader.email);
    await openEditor(page, ids.P2!);
    await pressReference(page);
    await expect(id(page, 'reference-empty-upload')).toHaveText('Upload DXF');
    await id(page, 'reference-empty-input').setInputFiles(BINARY_DXF);

    await expect(id(page, 'reference-unreadable')).toHaveText("Couldn't read plan-binary.dxf.", {
      timeout: 120_000,
    });
    await expect(id(page, 'reference-empty-upload')).toHaveText('Upload again');
    await expect(id(page, 'reference-empty-upload')).toBeEnabled();
    const rows = await harnessSql()<{ status: string; error: string | null }[]>`
      select status, error from public.reference_drawing where project_id = ${ids.P2!}::uuid`;
    expect(rows).toEqual([{ status: 'failed', error: 'binary_dxf' }]);

    // After a reload the card still shows the file that could not be read.
    await openEditor(page, ids.P2!);
    await pressReference(page);
    await expect(id(page, 'reference-unreadable')).toHaveText("Couldn't read plan-binary.dxf.");
  });

  test('AC-EZD-922a-3 a view-only user can comment but not convert', async ({ page, signInAs }) => {
    test.setTimeout(180_000);
    await seedReadyReference(adminDb(), { tenantId: tenant, projectId: ids.P3! });
    const editor = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, editor.membershipId, [
      'view_projects',
      'edit_model',
      'add_markup',
    ]);
    // Someone else holds the edit lock: the editor's session is view only.
    const holder = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await harnessSql()`
      insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch, since)
      values (${ids.P3!}::uuid, ${tenant}::uuid, ${holder.appUserId}::uuid, 9, now())
      on conflict (project_id) do update set holder_app_user_id = excluded.holder_app_user_id,
        lock_epoch = excluded.lock_epoch, since = excluded.since`;

    await signInAs(editor.email);
    await openDrawnReference(page, ids.P3!);
    await expect(id(page, 'markup-tool-comment')).toBeEnabled({ timeout: 15_000 });
    for (const k of ['cloud', 'arrow', 'text', 'dim'])
      await expect(id(page, `markup-tool-${k}`)).toBeDisabled();
    // Convert: the tool bar, the action box and the Files tab.
    await expect(id(page, 'markup-tool-convert')).toBeDisabled();
    await id(page, 'reference-select-A-WALL').click();
    await expect(id(page, 'reference-convert')).toBeDisabled();
    await id(page, 'reference-tab-files').click();
    await expect(id(page, 'reference-convert-files')).toBeDisabled();

    // A comment saves.
    await id(page, 'markup-tool-comment').click();
    const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
    if (!box) throw new Error('canvas region has no box');
    const at = await page.evaluate(
      (m) => (window as unknown as Win).__ezdraftPlan.handle.modelToScreen(m),
      { x: 100, y: 20 },
    );
    await page.mouse.move(box.x + at.x, box.y + at.y);
    await page.mouse.click(box.x + at.x, box.y + at.y);
    await id(page, 'markup-input').fill('Check the header size');
    const saved = page.waitForResponse(
      (r) => r.request().method() === 'POST' && /\/markups$/.test(new URL(r.url()).pathname),
    );
    await id(page, 'markup-post').click();
    expect((await saved).status()).toBe(201);
    await expect
      .poll(async () => {
        const r = await harnessSql()<{ text: string }[]>`
          select text from public.markup where project_id = ${ids.P3!}::uuid and kind = 'comment'`;
        return r.map((x) => x.text);
      })
      .toEqual(['Check the header size']);
  });

  test('AC-EZD-922a-4 offline disables upload and export', async ({ page, signInAs }) => {
    test.setTimeout(180_000);
    await seedReadyReference(adminDb(), { tenantId: tenant, projectId: ids.P4!, revLabel: 'B' });
    const member = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, member.membershipId, [
      'view_projects',
      'edit_model',
      'upload_references',
      'add_markup',
      'export',
    ]);
    await signInAs(member.email);

    // A drawn reference: Upload new version (Files tab) and Export markup (inspector).
    await openDrawnReference(page, ids.P4!);
    await id(page, 'reference-tab-files').click();
    await expect(id(page, 'reference-upload-version')).toBeEnabled({ timeout: 15_000 });
    await expect(id(page, 'send-markup-back')).toBeVisible();
    await page.context().setOffline(true);
    await expect(id(page, 'reference-upload-version')).toBeDisabled();
    await expect(id(page, 'reference-upload-offline')).toHaveText('Needs connection');
    await expect(id(page, 'export-markup')).toBeDisabled();
    await expect(id(page, 'send-markup-offline')).toHaveText('Needs connection');
    await page.context().setOffline(false);
    await expect(id(page, 'reference-upload-version')).toBeEnabled();

    // No reference: Upload DXF.
    await openEditor(page, ids.P5!);
    await pressReference(page);
    await expect(id(page, 'reference-empty-upload')).toBeEnabled();
    await page.context().setOffline(true);
    await expect(id(page, 'reference-empty-upload')).toBeDisabled();
    await expect(id(page, 'reference-empty-offline')).toHaveText('Needs connection');
    await page.context().setOffline(false);
  });

  test('AC-EZD-922a-5 a reference with unsupported entities shows the not-drawn count', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    await seedReadyReference(adminDb(), { tenantId: tenant, projectId: ids.P6! });
    const member = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, member.membershipId, ['view_projects']);
    await signInAs(member.email);

    // The fixture's not-read counts, from its expected file (EZD-901a).
    const types = Object.entries(EXPECTED.notRead);
    const entities = types.reduce((sum, [, n]) => sum + n, 0);
    expect(types).toEqual([['LEADER', 1]]);
    expect(entities).toBe(1);

    await openDrawnReference(page, ids.P6!);
    const item = id(page, 'status-reference-not-drawn');
    await expect(item).toContainText('Not drawn');
    await expect(item).toContainText('1 entity · 1 type');
    await item.click();
    const rows = id(page, 'status-reference-not-drawn-row');
    await expect(rows).toHaveCount(1);
    await expect(rows.first()).toHaveText('1 entity of type LEADER not drawn');
    await page.keyboard.press('Escape');
    await expect(rows).toHaveCount(0);
  });
});
