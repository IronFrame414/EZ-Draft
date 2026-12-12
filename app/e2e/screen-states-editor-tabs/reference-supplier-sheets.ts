// EZD-1709b (AC-EZD-1709b-1): the States rows of S11 Reference, S12 Supplier markup and S13 Sheets, one case each.
// Expected values: the States rows; the Settled and Open rows of vault/build/assumptions/EZD-922a.md (S11 empty, error,
// view only, offline, loading), EZD-902 (read-only notice), EZD-909a/EZD-910 (new revision and its change list),
// EZD-911 (Export markup), EZD-922b.md (S12 view-only, offline), EZD-914 (S12 refused files), EZD-917 and EZD-919
// (tag statuses, ghost, amber), EZD-702a (S13 draft readouts and watermark), EZD-716 (blocked gate), EZD-717 (issued
// set, Issue hidden without the permission) and EZD-722 (S13 generating, offline, empty); the en.ts keys those tickets
// added. Setup copied from reference-states, reference-plan, reference-decision, reference-markup-export,
// supplier-states, supplier-tags, supplier-files, sheets-states, issue-checklist and issue-revision specs.
// Each case removes the stored files and job rows it made; the companies go in the runner's afterAll.
import {
  CURRENT_SCHEMA_VERSION,
  createOpeningData,
  createWallData,
  type WallObject,
} from '@ezdraft/geometry';
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import {
  adminDb,
  createMember,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
} from '../../test-harness/e2e/test';
import { seedFixtureS } from '../../test-harness/projects-fixture';
import {
  removeSeededReference,
  seedReadyReference,
  type SeededReference,
} from '../../test-harness/reference/seed';
import { signIn, type Session } from '../../test-harness/rls/fixtures';
import { boardModel, cabId, CAB_RUN } from '../../src/editor/cabinets/test-utils/board-run';
import { editorReady, tid, type Case, type Page, type Route } from './shared';

type PlanWin = {
  __ezdraftPlan: {
    handle: {
      setView(v: { x: number; y: number; ppi: number }): void;
      modelToScreen(p: { x: number; y: number }): { x: number; y: number };
    };
  };
};

const NEEDS_CONNECTION = 'Needs connection';
const DXF_PROMPT = 'Save this drawing as DXF and upload the DXF';

// A company with fixture S and one member holding `permissions`.
async function fixture(permissions: string[]) {
  const tenant = await createTenant();
  const ids = await seedFixtureS(tenant);
  const m = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, m.membershipId, permissions as never);
  return { tenant, ids, m };
}

// Another member holds the project's edit lock (as reference-states and supplier-states).
async function lockHeldElsewhere(tenant: string, project: string) {
  const holder = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
  await setPermissions(tenant, holder.membershipId, ['view_projects', 'edit_model'] as never);
  await harnessSql()`
    insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch, since)
    values (${project}::uuid, ${tenant}::uuid, ${holder.appUserId}::uuid, 9, now())
    on conflict (project_id) do update set holder_app_user_id = excluded.holder_app_user_id,
      lock_epoch = excluded.lock_epoch, since = excluded.since`;
}

// The lock free at epoch 4, so the screen can take it (supplier-states setLock).
async function lockFree(tenant: string, project: string) {
  await harnessSql()`
    insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, lock_epoch, since)
    values (${project}::uuid, ${tenant}::uuid, null, 4, null)
    on conflict (project_id) do update set holder_app_user_id = null, lock_epoch = 4, since = null`;
}

// Removes the stored files, markups and jobs a case made in `tenant`.
async function tidy(tenant: string, refs: SeededReference[] = []) {
  for (const r of refs) await removeSeededReference(adminDb(), r);
  await harnessSql()`delete from public.markup where tenant_id = ${tenant}::uuid`;
  await harnessSql()`delete from public.job where tenant_id = ${tenant}::uuid`;
  const rows = await harnessSql()<{ storage_path: string }[]>`
    select storage_path from public.source_file where tenant_id = ${tenant}::uuid`;
  if (rows.length > 0)
    await adminDb()
      .storage.from('sources')
      .remove(rows.map((r) => r.storage_path));
}

// A colour token as the browser computes it for `prop` (to compare with an element's computed colour).
async function tokenColor(page: Page, token: string, prop: 'borderTopColor' | 'stroke') {
  return page.evaluate(
    ({ token, prop }) => {
      const el = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
      svg.appendChild(el);
      el.setAttribute(
        'style',
        prop === 'stroke' ? `stroke: var(${token})` : `border: 1px solid var(${token})`,
      );
      document.body.appendChild(svg);
      const v = getComputedStyle(el)[prop];
      svg.remove();
      return v;
    },
    { token, prop },
  );
}

// ---------- S11 Reference ----------

// EZD-2152: the statuses of the project's reference conversion jobs, oldest first ("" with none yet).
async function conversionJobs(projectId: string): Promise<string> {
  const rows = await harnessSql()<{ status: string }[]>`
    select status from public.job
    where project_id = ${projectId}::uuid and kind = 'reference_convert' order by created_at`;
  return rows.map((r) => r.status).join(',');
}

async function openEditor(page: Page, projectId: string) {
  await page.goto(`/projects/${projectId}`);
  await expect(tid(page, 'editor-state')).toHaveAttribute('data-editor-state', 'ready', {
    timeout: 30_000,
  });
}

// The Reference button may sit in the rail's More tools flyout (reference-states pressReference).
async function pressReference(page: Page) {
  const button = page.locator('[data-rail-tool="reference"]');
  await expect(button.or(page.locator('[data-rail-tool="more-tools"]')).first()).toBeVisible();
  if (!(await button.isVisible())) await page.locator('[data-rail-tool="more-tools"]').click();
  await button.click();
  await page.mouse.move(800, 500);
}

const drawn = (page: Page) =>
  expect(
    page.locator('[data-testid="reference-drawing"][data-reference-state="ready"]'),
  ).toBeAttached({ timeout: 60_000 });

// The editor with the drawn reference in view, in reference mode (reference-states openDrawnReference).
async function openDrawnReference(page: Page, projectId: string) {
  await openEditor(page, projectId);
  await drawn(page);
  await page.evaluate(() =>
    (window as unknown as PlanWin).__ezdraftPlan.handle.setView({ x: -75, y: 262.5, ppi: 8 / 3 }),
  );
  await pressReference(page);
  await expect(tid(page, 'left-panel')).toHaveAttribute('data-mode', 'reference');
}

async function clickModel(page: Page, x: number, y: number) {
  const box = await page.locator('[data-shell-region="canvas"]').boundingBox();
  if (!box) throw new Error('canvas region has no box');
  const p = await page.evaluate(
    (m) => (window as unknown as PlanWin).__ezdraftPlan.handle.modelToScreen(m),
    { x, y },
  );
  await page.mouse.move(box.x + p.x, box.y + p.y);
  await page.mouse.click(box.x + p.x, box.y + p.y);
}

const s11: Case[] = [
  {
    screen: 'S11',
    row: 'Empty',
    run: async ({ page, signInAs }) => {
      // EZD-922a Settled "Empty and error": "No architect drawing yet" with "Upload DXF" (Upload references).
      const { ids, m } = await fixture(['view_projects', 'edit_model', 'upload_references']);
      await signInAs(m.email);
      await openEditor(page, ids.P1);
      await pressReference(page);
      await expect(tid(page, 'reference-empty')).toHaveAttribute('data-reference-empty', 'empty');
      await expect(tid(page, 'reference-empty-title')).toHaveText('No architect drawing yet');
      await expect(tid(page, 'reference-empty-upload')).toHaveText('Upload DXF');
      await expect(tid(page, 'reference-empty-upload')).toBeEnabled();
    },
  },
  {
    screen: 'S11',
    row: 'Loading',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      // EZD-922a Settled "Loading": EZD-901b's "Loading layers {n} of {m}" readout while the layers load.
      const { tenant, ids, m } = await fixture(['view_projects']);
      const ref = await seedReadyReference(adminDb(), { tenantId: tenant, projectId: ids.P1 });
      try {
        let release: () => void = () => {};
        const gate = new Promise<void>((r) => (release = r));
        await page.context().route(
          (url) => url.pathname.includes('/storage/v1/object/'),
          async (route) => {
            await gate;
            await route.continue();
          },
        );
        await signInAs(m.email);
        await openEditor(page, ids.P1);
        const loading = tid(page, 'status-reference-loading');
        await expect(loading).toHaveText(/^Loading layers 0 of [1-9]\d*$/, { timeout: 30_000 });
        release();
        await drawn(page);
        await expect(loading).toHaveCount(0);
      } finally {
        await tidy(tenant, [ref]);
      }
    },
  },
  {
    screen: 'S11',
    row: 'Error',
    timeout: 240_000,
    run: async ({ page, signInAs }) => {
      // DWG: the EZD-301 prompt, nothing sent. Unreadable file: "Couldn't read {name}." with "Upload again".
      const { tenant, ids, m } = await fixture(['view_projects', 'edit_model', 'upload_references']);
      try {
        await signInAs(m.email);
        await openEditor(page, ids.P1);
        await pressReference(page);
        await expect(tid(page, 'reference-empty-upload')).toHaveText('Upload DXF');
        await tid(page, 'reference-empty-input').setInputFiles({
          name: 'plan.dwg',
          mimeType: 'application/acad',
          buffer: Buffer.from('AC1032'),
        });
        await expect(tid(page, 'reference-dwg-prompt')).toHaveText(DXF_PROMPT);
        // A binary DXF (docs/architecture.md DXF "binary ... not parsed"), as reference-states.
        await tid(page, 'reference-empty-input').setInputFiles({
          name: 'plan-binary.dxf',
          mimeType: 'image/vnd.dxf',
          buffer: Buffer.concat([
            Buffer.from('AutoCAD Binary DXF\r\n\u001a\u0000', 'latin1'),
            Buffer.from([0, 0, 2, 0x53, 0x45, 0x43, 0x54, 0x49, 0x4f, 0x4e, 0]),
          ]),
        });
        // EZD-2152: the conversion's end is read from its job row first. On the EZD-2092 lane gate (2026-12-11) the
        // page stayed on "Converting…" for the whole 120 s and nothing kept whether the job had ended; a stall now
        // says which side stalled (this wait: the job; the next: the page).
        await expect
          .poll(() => conversionJobs(ids.P1 as string), {
            timeout: 120_000,
            message: 'the reference conversion job of plan-binary.dxf has not ended (its job rows, by status)',
          })
          .toMatch(/^(done|failed)(,(done|failed))*$/);
        await expect(tid(page, 'reference-unreadable')).toHaveText(
          "Couldn't read plan-binary.dxf.",
          { timeout: 120_000 },
        );
        await expect(tid(page, 'reference-empty-upload')).toHaveText('Upload again');
        await expect(tid(page, 'reference-empty-upload')).toBeEnabled();
      } finally {
        await tidy(tenant);
      }
    },
  },
  {
    screen: 'S11',
    row: 'New version received',
    timeout: 240_000,
    run: async ({ page, signInAs }) => {
      // "New rev" badge on the new version (EZD-909a) and its changes listed (EZD-909b/EZD-910: the fixture rev moves
      // the wall 108 6" east, fixtures/synthetic/architect-plan-rev.dxf).
      const { tenant, ids, m } = await fixture(['view_projects', 'upload_references']);
      const at = { tenantId: tenant, projectId: ids.P1, uploadSource: true };
      const b = await seedReadyReference(adminDb(), { ...at, revLabel: 'B' });
      const c = await seedReadyReference(adminDb(), {
        ...at,
        fixture: 'fixtures/synthetic/architect-plan-rev.dxf',
        versionOf: b.referenceId,
        versionNo: 2,
        revLabel: 'C',
      });
      try {
        await signInAs(m.email);
        await openDrawnReference(page, ids.P1);
        const diff = tid(page, 'reference-diff');
        await expect(diff).toHaveAttribute('data-state', 'ready', { timeout: 120_000 });
        await expect(
          tid(page, 'reference-diff-row').filter({ hasText: 'LWPOLYLINE moved 6" east' }),
        ).toHaveCount(1);
        await tid(page, 'reference-tab-files').click();
        const rowC = page.locator('[data-testid="reference-version-row"][data-version="2"]');
        await expect(rowC.getByTestId('reference-new-rev')).toHaveText('New rev');
      } finally {
        await tidy(tenant, [b, c]);
      }
    },
  },
  {
    screen: 'S11',
    row: 'Read-only reference',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      // EZD-902: a Select click on reference geometry (A-WALL LINE 100, y = 0) selects nothing and shows the notice.
      const { tenant, ids, m } = await fixture(['view_projects', 'edit_model']);
      const ref = await seedReadyReference(adminDb(), { tenantId: tenant, projectId: ids.P1 });
      try {
        await signInAs(m.email);
        await openEditor(page, ids.P1);
        await drawn(page);
        await page.evaluate(() =>
          (window as unknown as PlanWin).__ezdraftPlan.handle.setView({
            x: -75,
            y: 262.5,
            ppi: 8 / 3,
          }),
        );
        await clickModel(page, 150, 0);
        await expect(tid(page, 'reference-read-only')).toHaveText(
          'Reference is read only. Convert a layer to edit it.',
        );
        await expect(tid(page, 'inspector-empty')).toBeAttached();
      } finally {
        await tidy(tenant, [ref]);
      }
    },
  },
  {
    screen: 'S11',
    row: 'View-only',
    timeout: 180_000,
    run: async ({ page, signInAs }) => {
      // EZD-922a Settled "View only": Convert and the cloud, arrow, text and dimension tools off; Comment works.
      const { tenant, ids, m } = await fixture(['view_projects', 'edit_model', 'add_markup']);
      const ref = await seedReadyReference(adminDb(), { tenantId: tenant, projectId: ids.P1 });
      try {
        await lockHeldElsewhere(tenant, ids.P1);
        await signInAs(m.email);
        await openDrawnReference(page, ids.P1);
        await expect(tid(page, 'markup-tool-comment')).toBeEnabled({ timeout: 15_000 });
        for (const k of ['cloud', 'arrow', 'text', 'dim'])
          await expect(tid(page, `markup-tool-${k}`)).toBeDisabled();
        await expect(tid(page, 'markup-tool-convert')).toBeDisabled();
        await tid(page, 'reference-select-A-WALL').click();
        await expect(tid(page, 'reference-convert')).toBeDisabled();
        await tid(page, 'reference-tab-files').click();
        await expect(tid(page, 'reference-convert-files')).toBeDisabled();
      } finally {
        await tidy(tenant, [ref]);
      }
    },
  },
  {
    screen: 'S11',
    row: 'Permission denied',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      // Controls the user lacks are hidden (Q-0214): no Export hides Export markup (EZD-911), no Upload references
      // hides Upload DXF (EZD-922a Settled "Empty and error").
      const { tenant, ids, m } = await fixture(['view_projects']);
      const ref = await seedReadyReference(adminDb(), { tenantId: tenant, projectId: ids.P1 });
      try {
        await signInAs(m.email);
        await openDrawnReference(page, ids.P1);
        await expect(tid(page, 'reference-panel')).toBeVisible();
        await expect(tid(page, 'send-markup-back')).toHaveCount(0);
        await expect(tid(page, 'export-markup')).toHaveCount(0);
        await openEditor(page, ids.P2);
        await pressReference(page);
        await expect(tid(page, 'reference-empty-title')).toHaveText('No architect drawing yet');
        await expect(tid(page, 'reference-empty-upload')).toHaveCount(0);
      } finally {
        await tidy(tenant, [ref]);
      }
    },
  },
  {
    screen: 'S11',
    row: 'Offline',
    timeout: 180_000,
    run: async ({ page, signInAs }) => {
      // EZD-922a Settled "Offline": Upload new version and Export markup off with "Needs connection".
      const { tenant, ids, m } = await fixture([
        'view_projects',
        'edit_model',
        'upload_references',
        'add_markup',
        'export',
      ]);
      const ref = await seedReadyReference(adminDb(), {
        tenantId: tenant,
        projectId: ids.P1,
        revLabel: 'B',
      });
      try {
        await signInAs(m.email);
        await openDrawnReference(page, ids.P1);
        await tid(page, 'reference-tab-files').click();
        await expect(tid(page, 'reference-upload-version')).toBeEnabled({ timeout: 15_000 });
        await expect(tid(page, 'send-markup-back')).toBeVisible();
        await page.context().setOffline(true);
        await expect(tid(page, 'reference-upload-version')).toBeDisabled();
        await expect(tid(page, 'reference-upload-offline')).toHaveText(NEEDS_CONNECTION);
        await expect(tid(page, 'export-markup')).toBeDisabled();
        await expect(tid(page, 'send-markup-offline')).toHaveText(NEEDS_CONNECTION);
        await page.context().setOffline(false);
        await expect(tid(page, 'reference-upload-version')).toBeEnabled();
      } finally {
        await tidy(tenant, [ref]);
      }
    },
  },
];

// ---------- S12 Supplier markup ----------

const SB36 = cabId(4);
const B21 = cabId(6);
const W1530 = cabId(7);
const W3030 = cabId(8);

async function seedSourceFile(
  tenant: string,
  project: string,
  appUserId: string,
  kind: 'image' | 'order_report',
  name: string,
): Promise<string> {
  const bytes =
    kind === 'image'
      ? await sharp({ create: { width: 240, height: 240, channels: 3, background: '#d9d4c7' } })
          .png()
          .toBuffer()
      : Buffer.from('%PDF-1.4 2020 order report');
  const fileId = randomUUID();
  const path = `${tenant}/${project}/${fileId}`;
  const up = await adminDb()
    .storage.from('sources')
    .upload(path, bytes, { contentType: kind === 'image' ? 'image/png' : 'application/pdf' });
  if (up.error) throw up.error;
  await harnessSql()`
    insert into public.source_file (id, tenant_id, project_id, kind, storage_path, original_name, content_type,
      size_bytes, uploaded_by, uploaded_at, supplier_name, supplier_contact_email)
    values (${fileId}::uuid, ${tenant}::uuid, ${project}::uuid, ${kind}, ${path}, ${name},
      ${kind === 'image' ? 'image/png' : 'application/pdf'}, ${bytes.length}, ${appUserId}::uuid, now(), '2020 Design',
      'orders@supplier.example.test')`;
  return fileId;
}

// EZD-404's board run; without W1530 when `withoutW1530` (supplier-tags seedBoardRun).
async function seedBoardRun(tenant: string, project: string, appUserId: string, withoutW1530 = false) {
  for (const [oid, v] of boardModel()) {
    if (withoutW1530 && oid === W1530) continue;
    let data = v.data as Record<string, unknown>;
    if (withoutW1530 && oid === CAB_RUN) {
      const attrs = data.attributes as { upper: string[] };
      data = { ...data, attributes: { ...attrs, upper: attrs.upper.filter((u) => u !== W1530) } };
    }
    await harnessSql()`
      insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
        updated_by, deleted)
      values (${project}::uuid, ${oid}::uuid, ${tenant}::uuid, ${v.type}, ${harnessSql().json(data as never)},
        ${v.schemaVersion}, 1, ${appUserId}::uuid, false)`;
  }
}

async function seedTag(
  tenant: string,
  project: string,
  appUserId: string,
  image: string,
  t: { code: string; status: 'linked' | 'mismatch' | 'not_in_plan'; box: string | null; line?: string },
) {
  await harnessSql()`
    insert into public.markup (tenant_id, project_id, target, target_id, kind, geometry, author_app_user_id,
      source_file_id, file_view, code, tag_status, linked_object_id, order_line_id)
    values (${tenant}::uuid, ${project}::uuid, 'supplier_image', ${image}::uuid, 'cabinet_tag',
      '{"x": 0.5, "y": 0.5}'::jsonb, ${appUserId}::uuid, ${image}::uuid, 1, ${t.code}, ${t.status},
      ${t.box}::uuid, ${t.line ?? null}::uuid)`;
}

// The board run, a rendering and a report whose B24 line is tagged on the B21 box: one open mismatch
// (supplier-states seedMismatch).
async function seedMismatch(tenant: string, project: string, appUserId: string) {
  await seedBoardRun(tenant, project, appUserId);
  const image = await seedSourceFile(tenant, project, appUserId, 'image', 'rendering.png');
  const report = await seedSourceFile(tenant, project, appUserId, 'order_report', '2020_order_report.pdf');
  const [line] = await harnessSql()<{ id: string }[]>`
    insert into public.order_line (tenant_id, project_id, source_file_id, line_no, code, width)
    values (${tenant}::uuid, ${project}::uuid, ${report}::uuid, 9, 'B24', 24)
    returning id::text`;
  await seedTag(tenant, project, appUserId, image, {
    code: 'B24',
    status: 'mismatch',
    box: B21,
    line: line!.id,
  });
  return image;
}

async function openRendering(page: Page, project: string) {
  await page.goto(`/projects/${project}/supplier`);
  await tid(page, 'supplier-file').filter({ hasText: 'rendering.png' }).click();
  await expect(tid(page, 'supplier-rendering-image')).toBeVisible();
}

const tagPill = (page: Page, code: string) => tid(page, 'supplier-tag').filter({ hasText: code });
const planBox = (page: Page, oid: string) =>
  page.locator(`[data-testid="supplier-plan-box"][data-box-id="${oid}"]`);

const SUPPLIER_EDITOR = [
  'view_projects',
  'upload_references',
  'see_company_costs',
  'edit_model',
  'add_markup',
  'flag_to_supplier',
];

const s12: Case[] = [
  {
    screen: 'S12',
    row: 'Empty',
    run: async ({ page, signInAs }) => {
      // EZD-914 panel line and EZD-922b canvas prompt (AC-EZD-922b-1).
      const { ids, m } = await fixture(['view_projects', 'upload_references', 'see_company_costs']);
      await signInAs(m.email);
      await page.goto(`/projects/${ids.P1}/supplier`);
      await expect(tid(page, 'supplier-files-empty')).toHaveText(
        "No supplier files yet. Upload the supplier's renderings, PDF drawings, DXF and order report.",
      );
      await expect(tid(page, 'supplier-canvas')).toHaveText('Upload the supplier files to start.');
      await expect(tid(page, 'supplier-upload')).toBeEnabled();
    },
  },
  {
    screen: 'S12',
    row: 'Loading',
    timeout: 90_000,
    run: async ({ page, signInAs }) => {
      // EZD-922b Open "How the order report read starts": "Reading the order report…" and a bar at the job's percent.
      const { tenant, ids, m } = await fixture([
        'view_projects',
        'upload_references',
        'see_company_costs',
        'edit_model',
      ]);
      try {
        const report = await seedSourceFile(tenant, ids.P1, m.appUserId, 'order_report', '2020_order_report.pdf');
        // Held as running at 40, leased for an hour, so no runner takes it.
        const [job] = await harnessSql()<{ id: string }[]>`
          insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, progress, run_id,
            lease_expires_at, started_at)
          values (${tenant}::uuid, ${ids.P1}::uuid, 'import', ${harnessSql().json({ sourceFileIds: [report] })},
            'running', 3, 40, gen_random_uuid(), now() + interval '1 hour', now())
          returning id::text`;
        await signInAs(m.email);
        await page.goto(`/projects/${ids.P1}/supplier`);
        await tid(page, 'supplier-file').filter({ hasText: '2020_order_report.pdf' }).click();
        await expect(tid(page, 'supplier-reading-report')).toHaveText('Reading the order report…');
        await expect(tid(page, 'supplier-report-progress')).toHaveAttribute('value', '40');
        await expect(tid(page, 'supplier-report-percent')).toHaveText('40%');
        await harnessSql()`update public.job set progress = 70 where id = ${job!.id}::uuid`;
        await expect(tid(page, 'supplier-report-progress')).toHaveAttribute('value', '70', {
          timeout: 20_000,
        });
        await expect(tid(page, 'supplier-report-percent')).toHaveText('70%');
      } finally {
        await tidy(tenant);
      }
    },
  },
  {
    screen: 'S12',
    row: 'Error',
    run: async ({ page, signInAs }) => {
      // DWG: the DXF prompt; a proprietary 2020 file: the prompt for DXF, 3D export and order report (EZD-914, en.ts).
      const { ids, m } = await fixture(['view_projects', 'upload_references', 'see_company_costs']);
      await signInAs(m.email);
      await page.goto(`/projects/${ids.P1}/supplier`);
      await expect(tid(page, 'supplier-files-empty')).toBeVisible();
      const prompt = tid(page, 'supplier-refused-message');
      await tid(page, 'supplier-upload-input').setInputFiles({
        name: 'Hendricks kitchen.kit',
        mimeType: 'application/octet-stream',
        buffer: Buffer.from('2020 design project'),
      });
      await expect(prompt).toHaveText(
        "This is a 2020 Design file, which EZ Draft can't open. From 2020, export the plan and elevations as DXF, a 3D export of the renderings, and the order report, then upload those.",
      );
      await expect(tid(page, 'supplier-staged')).toHaveCount(0);
      await tid(page, 'supplier-upload-input').setInputFiles({
        name: 'plan.dwg',
        mimeType: 'application/acad',
        buffer: Buffer.from('dwg'),
      });
      await expect(prompt).toHaveText(DXF_PROMPT);
    },
  },
  {
    screen: 'S12',
    row: 'Mismatch present',
    timeout: 90_000,
    run: async ({ page, signInAs }) => {
      // EZD-919: a tag whose code differs from its box is amber, and so is the box (board S12; Settled "Plan card").
      const { tenant, ids, m } = await fixture(SUPPLIER_EDITOR);
      try {
        await lockFree(tenant, ids.P1);
        await seedMismatch(tenant, ids.P1, m.appUserId);
        await signInAs(m.email);
        await openRendering(page, ids.P1);
        const tag = tagPill(page, 'B24');
        await expect(tag).toHaveAttribute('data-status', 'mismatch');
        await expect(tag).toHaveAttribute('data-flagged', 'true');
        await expect(tag).toHaveCSS('border-top-color', await tokenColor(page, '--ez-amber-border', 'borderTopColor'));
        const box = planBox(page, B21);
        await expect(box).toHaveAttribute('data-status', 'mismatch');
        await expect(box.locator('rect')).toHaveCSS('stroke', await tokenColor(page, '--ez-amber', 'stroke'));
        await expect(tid(page, 'supplier-tag-counts')).toHaveText('0 linked1 flagged');
      } finally {
        await tidy(tenant);
      }
    },
  },
  {
    screen: 'S12',
    row: 'Not in plan',
    timeout: 90_000,
    run: async ({ page, signInAs }) => {
      // EZD-917 Settled "Linking and status": a code with no box is "Not in plan: {code}", amber, with a dashed "?" ghost.
      const { tenant, ids, m } = await fixture(SUPPLIER_EDITOR);
      try {
        await lockFree(tenant, ids.P1);
        await seedBoardRun(tenant, ids.P1, m.appUserId, true);
        const image = await seedSourceFile(tenant, ids.P1, m.appUserId, 'image', 'rendering.png');
        // The ghost sits at the box of the nearest linked tag in the same row (EZD-917 Settled "The ghost box for Not
        // in plan"), so the upper W3030 is tagged and linked too.
        await seedTag(tenant, ids.P1, m.appUserId, image, { code: 'W3030', status: 'linked', box: W3030 });
        await seedTag(tenant, ids.P1, m.appUserId, image, { code: 'W1530', status: 'not_in_plan', box: null });
        await signInAs(m.email);
        await openRendering(page, ids.P1);
        const tag = tagPill(page, 'W1530');
        await expect(tag).toHaveText('Not in plan: W1530');
        await expect(tag).toHaveAttribute('data-flagged', 'true');
        await expect(tag).toHaveCSS('border-top-color', await tokenColor(page, '--ez-amber-border', 'borderTopColor'));
        await tag.click();
        const ghost = tid(page, 'supplier-plan-ghost');
        await expect(ghost).toHaveText('?');
        await expect(ghost.locator('rect')).not.toHaveCSS('stroke-dasharray', 'none');
        await expect(ghost.locator('rect')).toHaveCSS('stroke', await tokenColor(page, '--ez-amber', 'stroke'));
      } finally {
        await tidy(tenant);
      }
    },
  },
  {
    screen: 'S12',
    row: 'All linked',
    timeout: 90_000,
    run: async ({ page, signInAs }) => {
      // Every tag linked to a box with its own code: no flags (EZD-917; counts "{n} linked", "{n} flagged").
      const { tenant, ids, m } = await fixture(SUPPLIER_EDITOR);
      try {
        await lockFree(tenant, ids.P1);
        await seedBoardRun(tenant, ids.P1, m.appUserId);
        const image = await seedSourceFile(tenant, ids.P1, m.appUserId, 'image', 'rendering.png');
        await seedTag(tenant, ids.P1, m.appUserId, image, { code: 'SB36', status: 'linked', box: SB36 });
        await signInAs(m.email);
        await openRendering(page, ids.P1);
        await expect(tagPill(page, 'SB36')).toHaveAttribute('data-status', 'linked');
        await expect(tid(page, 'supplier-tag').and(page.locator('[data-flagged="true"]'))).toHaveCount(0);
        await expect(planBox(page, SB36)).toHaveAttribute('data-status', 'linked');
        await expect(page.locator('[data-testid="supplier-plan-box"][data-status="mismatch"]')).toHaveCount(0);
        await expect(tid(page, 'supplier-plan-ghost')).toHaveCount(0);
        await expect(tid(page, 'supplier-tag-counts')).toHaveText('1 linked0 flagged');
      } finally {
        await tidy(tenant);
      }
    },
  },
  {
    screen: 'S12',
    row: 'View-only',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      // EZD-922b Settled "View-only": with the lock held elsewhere Tag, Link, Read codes and Update plan are off;
      // Compare and selection still work; Flag needs only Flag to supplier.
      const { tenant, ids, m } = await fixture(SUPPLIER_EDITOR);
      try {
        await lockHeldElsewhere(tenant, ids.P1);
        await seedMismatch(tenant, ids.P1, m.appUserId);
        await signInAs(m.email);
        await openRendering(page, ids.P1);
        await expect(tid(page, 'supplier-tool-tag')).toBeDisabled();
        await expect(tid(page, 'supplier-tool-link')).toBeDisabled();
        await expect(tid(page, 'supplier-tool-read-codes')).toBeDisabled();
        await expect(tid(page, 'supplier-tool-hint')).toHaveText(
          'Someone else is editing this project now, so Tag and Link are off.',
        );
        await expect(tid(page, 'supplier-tool-compare')).toBeEnabled();
        await tid(page, 'supplier-tool-compare').click();
        await expect(tagPill(page, 'B24')).toHaveAttribute('data-selected', 'true');
        await expect(tid(page, 'supplier-update-plan')).toBeDisabled();
        await expect(tid(page, 'supplier-flag')).toBeEnabled();
      } finally {
        await tidy(tenant);
      }
    },
  },
  {
    screen: 'S12',
    row: 'Offline',
    timeout: 90_000,
    run: async ({ page, signInAs }) => {
      // EZD-922b Settled "Offline": Read codes and Flag off with "Needs connection"; Upload off.
      const { tenant, ids, m } = await fixture(SUPPLIER_EDITOR);
      try {
        await lockFree(tenant, ids.P1);
        await seedMismatch(tenant, ids.P1, m.appUserId);
        await signInAs(m.email);
        await openRendering(page, ids.P1);
        await tid(page, 'supplier-tool-compare').click();
        await expect(tid(page, 'supplier-tool-read-codes')).toBeEnabled();
        await expect(tid(page, 'supplier-flag')).toBeEnabled();
        await page.context().setOffline(true);
        await expect(tid(page, 'supplier-tool-read-codes')).toBeDisabled();
        await expect(tid(page, 'supplier-read-codes-offline')).toHaveText(NEEDS_CONNECTION);
        await expect(tid(page, 'supplier-flag')).toBeDisabled();
        await expect(tid(page, 'supplier-flag-note')).toHaveText(NEEDS_CONNECTION);
        await expect(tid(page, 'supplier-upload')).toBeDisabled();
        await page.context().setOffline(false);
        await expect(tid(page, 'supplier-tool-read-codes')).toBeEnabled();
      } finally {
        await tidy(tenant);
      }
    },
  },
];

// ---------- S13 Sheets ----------

const sheetsTab = (page: Page) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name: 'Sheets', exact: true });

const ISSUER = ['view_projects', 'create_projects', 'edit_model', 'issue_permit_sets', 'issue_revisions'];

async function issuerCompany() {
  const tenant = await createTenant();
  const issuer = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, issuer.membershipId, ISSUER as never);
  return { tenant, issuer };
}

async function newProject(s: Session, name: string): Promise<string> {
  const made = await s.serverDb.rpc('create_project', {
    p_name: name,
    p_address: '336 Golfview Rd',
    p_type: 'kitchen',
    p_customer_id: null as never,
    p_scope_of_work: null as never,
  });
  if (made.error) throw new Error(made.error.message);
  return (made.data as { project_id: string }[])[0]!.project_id;
}

// Saves a wall (and, with `orphanDoor`, a door with no host wall) through save_objects; with `issue`, issues Rev 0
// (issue-checklist projectWithOrphanDoor, issue-revision issuedProject).
async function projectWith(s: Session, o: { orphanDoor?: boolean; issue?: boolean }): Promise<string> {
  const project = await newProject(s, 'Sheets states 1709b');
  const floor = await s.serverDb
    .from('model_object')
    .select('object_id')
    .eq('project_id', project)
    .eq('type', 'floor')
    .limit(1)
    .single();
  if (floor.error) throw new Error(floor.error.message);
  const w = createWallData({
    start: { x: 0, y: 0 },
    end: { x: 144, y: 0 },
    level: (floor.data as { object_id: string }).object_id,
  });
  if (!w.ok) throw new Error(w.reason);
  const wall: WallObject = { id: randomUUID(), type: 'wall', data: w.data };
  const change = (oid: string, type: string, data: unknown) => ({
    id: oid,
    base_seq: 0,
    deleted: false,
    type,
    schema_version: CURRENT_SCHEMA_VERSION,
    data,
  });
  const changes = [change(wall.id, 'wall', wall.data)];
  if (o.orphanDoor) {
    const d = createOpeningData({ kind: 'door', host: wall, center: { x: 72, y: 0 } });
    const door = { ...d, geometry: { ...d.geometry, hostWallId: null, axis: { x: 1, y: 0 } } };
    changes.push(change(randomUUID(), 'opening', door));
  }
  const lock = await s.serverDb.rpc('acquire_edit_lock', { p_project: project, p_device_id: 'dev-1709b' });
  if (lock.error) throw new Error(lock.error.message);
  const saved = await s.serverDb.rpc('save_objects', {
    p_project: project,
    p_lock_epoch: Number((lock.data as { lock_epoch: number }).lock_epoch),
    p_changes: changes,
  });
  if (saved.error) throw new Error(saved.error.message);
  if (o.issue) {
    const issued = await s.serverDb.rpc('issue_permit_set', {
      p_project: project,
      p_description: null as never,
      p_electrical: null as never,
      p_ip: null as never,
      p_acknowledged: true,
    });
    if (issued.error) throw new Error(issued.error.message);
  }
  return project;
}

// Every gate passes (sheets-states PASSING).
const PASSING = {
  facts: {
    sheets: ['A0.0', 'A1.0', 'A2.0', 'A3.0'],
    titleBlockMissing: [],
    codeCheck: { state: 'run', at: '2026-09-29T14:00:00Z', open: 0, accepted: 0 },
    orphans: [],
    engineerLettersMissing: 0,
    rendersAwaiting: 0,
    edition: 'fbc9_nec2023',
  },
  checklist: { rows: [], blocked: false, gates: [] },
};

const fulfil = (route: Route, body: unknown, status = 200) =>
  route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });

async function openSheets(page: Page, project: string) {
  await page.goto(`/projects/${project}`);
  await editorReady(page);
  await sheetsTab(page).click();
  await expect(tid(page, 'sheet-preview')).toBeVisible();
}

const WATERMARK = (rev: number) => `REV ${rev} DRAFT · NOT FOR CONSTRUCTION`;

const s13: Case[] = [
  {
    screen: 'S13',
    row: 'Draft',
    run: async ({ page, signInAs }) => {
      // S13 Controls "Sheet canvas" watermark "REV n DRAFT · NOT FOR CONSTRUCTION"; EZD-702a: a set never issued reads
      // "Rev 0 draft" (set summary and status bar Revision).
      const { issuer } = await issuerCompany();
      const project = await newProject(await signIn(issuer.email), 'Sheets draft 1709b');
      await signInAs(issuer.email);
      await openSheets(page, project);
      await expect(tid(page, 'sheet-watermark')).toHaveText(WATERMARK(0));
      await expect(tid(page, 'status-sheet-revision')).toHaveText('Rev 0 draft');
      await expect(tid(page, 'sheets-set-summary')).toContainText('Rev 0 draft');
    },
  },
  {
    screen: 'S13',
    row: 'Ready to issue',
    run: async ({ page, signInAs }) => {
      // All gates pass: no blocked line, Issue enabled once the responsibility box is ticked (EZD-736).
      const { issuer } = await issuerCompany();
      const project = await newProject(await signIn(issuer.email), 'Sheets ready 1709b');
      await page.route(`**/api/projects/${project}/code-check?checklist=1`, (route) => fulfil(route, PASSING));
      await signInAs(issuer.email);
      await openSheets(page, project);
      const button = tid(page, 'issue-button');
      await expect(button).toHaveText('Issue Rev 0');
      await tid(page, 'issue-acknowledge').getByRole('checkbox').check();
      await expect(button).toBeEnabled();
      await expect(tid(page, 'issue-blocked-reason')).toHaveCount(0);
      // The checklist's note is the not-blocking line (en.ts office.issue_checklist.warnings_only), not the red one.
      await expect(tid(page, 'issue-checklist-block')).toHaveText('Warnings will not block issue.');
    },
  },
  {
    screen: 'S13',
    row: 'Blocked',
    run: async ({ page, signInAs }) => {
      // EZD-716: an orphan "Not on a wall" flag is an open gate; Issue stays off, even ticked, with the reason
      // "Blocked until done: {gates}" (en.ts office.issue.blocked_reason; gate "No red / orphan flags").
      const { issuer } = await issuerCompany();
      const project = await projectWith(await signIn(issuer.email), { orphanDoor: true });
      await signInAs(issuer.email);
      await openSheets(page, project);
      await expect(tid(page, 'issue-check-orphan_flags')).toHaveAttribute('data-status', 'gate');
      await expect(tid(page, 'issue-checklist-block')).toHaveText('Red items block issue until they are fixed.');
      await tid(page, 'issue-acknowledge').getByRole('checkbox').check();
      await expect(tid(page, 'issue-button')).toBeDisabled();
      await expect(tid(page, 'issue-blocked-reason')).toContainText('Blocked until done: ');
      await expect(tid(page, 'issue-blocked-reason')).toContainText('No red / orphan flags');
    },
  },
  {
    screen: 'S13',
    row: 'Issued',
    run: async ({ page, signInAs }) => {
      // EZD-717: Rev 0 in the revision log as Issued, the editor on the working copy, and the next changes drafting
      // Rev 1 (status bar "Rev 1 draft", watermark "REV 1 DRAFT ...", "Issue Rev 1").
      const { issuer } = await issuerCompany();
      const project = await projectWith(await signIn(issuer.email), { issue: true });
      await signInAs(issuer.email);
      await page.goto(`/projects/${project}`);
      await editorReady(page);
      await expect(tid(page, 'editor-version')).toHaveText('Working copy · Rev 0 issued');
      await sheetsTab(page).click();
      await expect(tid(page, 'revision-0')).toContainText('Rev 0');
      await expect(tid(page, 'revision-0')).toContainText('Issued');
      await expect(tid(page, 'status-sheet-revision')).toHaveText('Rev 1 draft');
      await expect(tid(page, 'sheet-watermark')).toHaveText(WATERMARK(1));
      await expect(tid(page, 'issue-button')).toHaveText('Issue Rev 1');
    },
  },
  {
    screen: 'S13',
    row: 'Generating PDF',
    run: async ({ page, signInAs }) => {
      // EZD-722: the Issue button shows the job's progress until the PDF link appears (the issue POST and the PDF job's
      // reads are stubbed, CLAUDE.md rule 5).
      const { issuer } = await issuerCompany();
      const project = await newProject(await signIn(issuer.email), 'Sheets generating 1709b');
      await page.route(`**/api/projects/${project}/code-check?checklist=1`, (route) => fulfil(route, PASSING));
      let finished = false;
      await page.route(`**/api/projects/${project}/issue`, (route) => {
        if (route.request().method() !== 'POST') return route.fallback();
        return fulfil(
          route,
          { revNo: 0, jobId: 'job-1709b', modelVersionId: '00000000-0000-4000-8000-0000000017b0' },
          201,
        );
      });
      await page.route(`**/api/projects/${project}/issue?rev=0`, (route) =>
        fulfil(route, {
          pdf: finished
            ? { revNo: 0, status: 'done', progress: 100, file: { name: '336 Golfview Rd buildingplans Rev 0.pdf' } }
            : { revNo: 0, status: 'running', progress: 40, file: null },
        }),
      );
      await signInAs(issuer.email);
      await openSheets(page, project);
      const button = tid(page, 'issue-button');
      await tid(page, 'issue-acknowledge').getByRole('checkbox').check();
      await button.click();
      await expect(tid(page, 'issue-progress')).toHaveAttribute('value', '40');
      await expect(button).toHaveText('Generating PDF · 40%');
      await expect(button).toBeDisabled();
      finished = true;
      await expect(tid(page, 'issue-pdf-link')).toHaveText('336 Golfview Rd buildingplans Rev 0.pdf');
      await expect(tid(page, 'issue-progress')).toHaveCount(0);
    },
  },
  {
    screen: 'S13',
    row: 'View-only',
    run: async ({ page, signInAs }) => {
      // Lock elsewhere: the placing tools (cloud, keynote, text, callout) paused; Select, Pan and sheet viewing work
      // (SheetRail; S13 Permissions "Edit sheets").
      const { tenant, ids, m } = await fixture(['view_projects', 'edit_model']);
      await lockHeldElsewhere(tenant, ids.P1);
      await signInAs(m.email);
      await openSheets(page, ids.P1);
      for (const k of ['cloud', 'keynote', 'text', 'callout']) {
        const b = page.locator(`[data-rail-tool="${k}"]`);
        await expect(b).toBeDisabled();
        await expect(b).toHaveAttribute('data-rail-paused', '');
      }
      await expect(page.locator('[data-rail-tool="select"]')).toBeEnabled();
      await expect(page.locator('[data-rail-tool="pan"]')).toBeEnabled();
      await tid(page, 'sheet-row-A1.0').click();
      await expect(tid(page, 'sheet-preview')).toHaveAttribute('data-sheet', 'A1.0');
    },
  },
  {
    screen: 'S13',
    row: 'Permission denied',
    run: async ({ page, signInAs }) => {
      // Without Issue permit sets the Issue button is hidden, not greyed (Q-0214; EZD-717); the sheets still show.
      const { ids, m } = await fixture(['view_projects']);
      await signInAs(m.email);
      await openSheets(page, ids.P1);
      await expect(tid(page, 'sheets-inspector')).toBeVisible();
      await expect(tid(page, 'issue-button')).toHaveCount(0);
      await expect(tid(page, 'issue-acknowledge')).toHaveCount(0);
    },
  },
  {
    screen: 'S13',
    row: 'Offline',
    run: async ({ page, signInAs }) => {
      // EZD-722: Issue disabled with "Needs connection"; back online it is enabled again.
      const { issuer } = await issuerCompany();
      const project = await newProject(await signIn(issuer.email), 'Sheets offline 1709b');
      await page.route(`**/api/projects/${project}/code-check?checklist=1`, (route) => fulfil(route, PASSING));
      await signInAs(issuer.email);
      await openSheets(page, project);
      const button = tid(page, 'issue-button');
      await tid(page, 'issue-acknowledge').getByRole('checkbox').check();
      await expect(button).toBeEnabled();
      await page.context().setOffline(true);
      await expect(tid(page, 'issue-offline')).toHaveText(NEEDS_CONNECTION);
      await expect(button).toBeDisabled();
      await page.context().setOffline(false);
      await expect(tid(page, 'issue-offline')).toHaveCount(0);
      await expect(button).toBeEnabled();
    },
  },
  {
    screen: 'S13',
    row: 'Empty',
    run: async ({ page, signInAs }) => {
      // EZD-722: the default set listed and open, with the note to draw or import first.
      const { issuer } = await issuerCompany();
      const project = await newProject(await signIn(issuer.email), 'Sheets empty 1709b');
      await signInAs(issuer.email);
      await openSheets(page, project);
      await expect(tid(page, 'sheet-preview')).toHaveAttribute('data-sheet', 'A0.0');
      await expect(tid(page, 'sheet-row-A1.0')).toBeVisible();
      await expect(tid(page, 'sheets-empty')).toHaveText(
        'Nothing drawn yet. Draw or import the plan first; the sheets fill in from it.',
      );
    },
  },
];

export const cases: Case[] = [...s11, ...s12, ...s13];

// Unbuilt empty, loading, error or offline rows (Q-0790), written for the decided result; none found in this group.
