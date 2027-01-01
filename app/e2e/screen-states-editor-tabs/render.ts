// EZD-1709b (AC-EZD-1709b-1): the States rows of S08 Render setup and S08b Photoreal render view, one case each.
// Expected values: S08 and S08b States; Q-0214 (controls the user lacks are hidden); Q-0372 (a company with no billing
// account, as tenant 1, is never limited by credits); vault/build/assumptions/EZD-1709b.md Settled "S08 Allowance used
// up" (as EZD-1117 built it: refills, owner notified, Generate stays enabled); the wording and Settled rows of
// EZD-1106, EZD-1107, EZD-1109, EZD-1110, EZD-1111, EZD-1113, EZD-1114, EZD-1115 and EZD-1117 as en.ts holds them
// (office.render_setup.*, office.render_view.*). Renders are written straight to the database and storage, and a
// running render's job is held (running, leased for an hour, so no runner takes it): no render job runs a provider
// here (CLAUDE.md rule 5). Generate presses use the stub image model on every tier (as render-generate.spec.ts).
import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import { adminDb, expect, harnessSql } from '../../test-harness/e2e/test';
import { baseObjects, roomValue } from '../../src/editor/tools/test-utils/fixtures';
import { company as baseCompany, editorReady, member, tid, type Case, type Page } from './shared';

const HEIC = 'e2e/fixtures/assistant/photo.heic';
const ALL_TIERS = ['run_fast_renders', 'run_standard_renders', 'run_photoreal_renders'];
const VIEW = ['view_projects'];

const tab = (page: Page, name: string) =>
  page.getByRole('navigation', { name: 'Views' }).getByRole('button', { name, exact: true });

type Status =
  | 'pending'
  | 'running'
  | 'failed'
  | 'needs_review'
  | 'approved'
  | 'rejected'
  | 'client_ready'
  | 'outdated'
  | 'hidden';
type Tier = 'fast' | 'standard' | 'photoreal';

const images = (async () => {
  const make = (w: number, h: number, format: 'png' | 'jpeg') => {
    const s = sharp({ create: { width: w, height: h, channels: 3, background: '#2c3e66' } });
    return (format === 'png' ? s.png() : s.jpeg()).toBuffer();
  };
  return {
    full: await make(2400, 1600, 'png'),
    preview: await make(1600, 1067, 'jpeg'),
    thumb: await make(400, 267, 'jpeg'),
  };
})();

async function upload(path: string, body: Buffer, contentType: string) {
  const r = await adminDb().storage.from('renders').upload(path, body, { contentType, upsert: true });
  if (r.error) throw r.error;
}

// A company with fixture S (P1), a model version renders point at, the stub image model on every tier, and one
// member holding `permissions`.
async function renderCompany(permissions: string[]) {
  const c = await baseCompany(permissions);
  const sql = harnessSql();
  const projectId = c.ids.P1 as string;
  const [v] = await sql<{ id: string }[]>`
    insert into public.model_version (project_id, tenant_id, model_json, schema_version)
    values (${projectId}::uuid, ${c.tenant}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
  await sql`insert into public.render_tier_model (tenant_id, tier, provider, model_id, output_size, cost_usd_per_render)
    values (${c.tenant}::uuid, 'fast', 'stub', 'stub-image', '1k', 0.03),
           (${c.tenant}::uuid, 'standard', 'stub', 'stub-image', '1k', 0.06),
           (${c.tenant}::uuid, 'photoreal', 'stub', 'stub-image', '1k', 0.14)`;
  return { ...c, projectId, versionId: v!.id };
}
type RenderCompany = Awaited<ReturnType<typeof renderCompany>>;

// EZD-2152: `html` without its clock times with a fraction ("02:03:50.14608"), whose digits are chance, never a cost.
export const withoutClockTimes = (html: string): string => html.replace(/\d{2}:\d{2}:\d{2}\.\d+/g, '');

async function cameraView(c: RenderCompany, name: string): Promise<string> {
  const [row] = await harnessSql()<{ id: string }[]>`
    insert into public.camera_view (tenant_id, project_id, name, mode, position, target, up, fov)
    values (${c.tenant}::uuid, ${c.projectId}::uuid, ${name}, 'orbit', '{0,-240,96}', '{0,0,48}', '{0,0,1}', 60)
    returning id`;
  return row!.id;
}

// A render job held as running at `progress` (leased for an hour, so no runner takes it).
async function heldJob(c: RenderCompany, progress: number): Promise<string> {
  const [job] = await harnessSql()<{ id: string }[]>`
    insert into public.job (tenant_id, project_id, kind, payload, status, max_attempts, progress, run_id,
      lease_expires_at, started_at)
    values (${c.tenant}::uuid, ${c.projectId}::uuid, 'render', '{}'::jsonb, 'running', 3, ${progress},
      gen_random_uuid(), now() + interval '1 hour', now())
    returning id`;
  return job!.id;
}

type RenderSeed = {
  no: number;
  status: Status;
  tier?: Tier;
  cameraViewId?: string | null;
  sitePhotoId?: string | null;
  modelChanged?: boolean;
  createdBy?: string | null;
  jobId?: string | null;
  style?: string | null;
};

// One render row; a finished one (any status but pending, running, failed) gets its three files.
async function seedRender(c: RenderCompany, s: RenderSeed): Promise<string> {
  const id = randomUUID();
  const dir = `${c.tenant}/${c.projectId}/${id}`;
  const done = !['pending', 'running', 'failed'].includes(s.status);
  await harnessSql()`
    insert into public.render (id, tenant_id, project_id, model_version_id, camera_view_id, site_photo_id, tier, style,
      render_no, status, code, name, output_path, preview_path, thumb_path, model_changed, created_by, job_id,
      error_text, cost_usd)
    values (${id}::uuid, ${c.tenant}::uuid, ${c.projectId}::uuid, ${c.versionId}::uuid,
      ${s.cameraViewId ?? null}::uuid, ${s.sitePhotoId ?? null}::uuid, ${s.tier ?? 'photoreal'}, ${s.style ?? null},
      ${s.no}, ${s.status}, ${`K${String(s.no).padStart(2, '0')}`}, ${`Kitchen ${s.no}`},
      ${done ? `${dir}/full.png` : null}, ${done ? `${dir}/1600.jpg` : null}, ${done ? `${dir}/400.jpg` : null},
      ${s.modelChanged ?? false}, ${s.createdBy ?? null}::uuid, ${s.jobId ?? null}::uuid,
      ${s.status === 'failed' ? 'provider_error' : null}, ${done ? 0.14 : null})`;
  if (done) await files(dir);
  return id;
}

async function files(dir: string) {
  const i = await images;
  await upload(`${dir}/full.png`, i.full, 'image/png');
  await upload(`${dir}/1600.jpg`, i.preview, 'image/jpeg');
  await upload(`${dir}/400.jpg`, i.thumb, 'image/jpeg');
}

// Someone else holds the project's edit lock (as render-comments.spec.ts).
async function lockedByOther(c: RenderCompany) {
  const holder = await member(c.tenant, ['view_projects', 'edit_model'], 'Bea Holder');
  await harnessSql()`
    insert into public.edit_lock (project_id, tenant_id, holder_app_user_id, since)
    values (${c.projectId}::uuid, ${c.tenant}::uuid, ${holder.appUserId}::uuid, now())
    on conflict (project_id) do update set holder_app_user_id = excluded.holder_app_user_id, since = now()`;
}

async function openRender(page: Page, projectId: string) {
  // EZD-3147: the AI path (Angle, Style, site photos), kept for its tests behind render=ai.
  await page.goto(`/projects/${projectId}?render=ai`);
  await editorReady(page);
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
  await tab(page, 'Render').click();
  await expect(tid(page, 'render-angle-panel')).toBeVisible({ timeout: 30_000 });
}

async function pickView(page: Page, name: string) {
  const tile = tid(page, 'render-view-tile').filter({ hasText: name });
  await tile.click();
  await expect(tile).toHaveAttribute('aria-pressed', 'true');
}

// The site photo (EZD-1106's HEIC fixture) as the angle; Before shows it (as render-generate.spec.ts).
async function choosePhoto(page: Page) {
  await tid(page, 'render-photo-input').setInputFiles(HEIC);
  const before = tid(page, 'render-before');
  await expect(before).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(() => before.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth), {
      timeout: 15_000,
    })
    .toBeGreaterThan(0);
  await expect(tid(page, 'render-style-panel')).toBeVisible({ timeout: 15_000 });
}

const row = (page: Page, no: number) => page.locator(`[data-testid="render-row"][data-render-no="${no}"]`);

// A 12'-0" x 10'-0" kitchen on Floor 1, the room Align to model stands for (as render-preview.spec.ts).
async function seedRoom(c: RenderCompany) {
  const model = baseObjects();
  model.set(
    '44444444-4444-4444-8444-444444444444',
    roomValue(
      [
        { x: 0, y: 0 },
        { x: 144, y: 0 },
        { x: 144, y: 120 },
        { x: 0, y: 120 },
      ],
      'Kitchen',
      null,
    ),
  );
  for (const [id, v] of model) {
    await harnessSql()`
      insert into public.model_object (project_id, object_id, tenant_id, type, data, schema_version, updated_seq,
        updated_by, deleted)
      values (${c.projectId}::uuid, ${id}::uuid, ${c.tenant}::uuid, ${v.type}, ${harnessSql().json(v.data as never)},
        ${v.schemaVersion}, 1, ${c.user.appUserId}::uuid, false)`;
  }
}

async function openView(page: Page, projectId: string, renderId: string, image = true) {
  await page.goto(`/projects/${projectId}/renders/${renderId}`);
  await expect(tid(page, 'render-view')).toBeVisible({ timeout: 30_000 });
  if (!image) return;
  const img = tid(page, 'render-image');
  await expect(img).toBeVisible({ timeout: 30_000 });
  await expect
    .poll(() => img.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth), { timeout: 15_000 })
    .toBeGreaterThan(0);
}

const HIDDEN_NOTE = 'Hidden from client until marked client-ready';
const APPROVER = ['view_projects', 'approve_renders', 'mark_client_ready', 'run_photoreal_renders'];

// Presses a button the server HTML draws enabled until the page is interactive and `done` holds (as
// render-view.spec.ts).
async function press(page: Page, testId: string, done: () => Promise<void>) {
  await expect(async () => {
    await tid(page, testId).click();
    await done();
  }).toPass({ timeout: 30_000 });
}

const s08: Case[] = [
  {
    screen: 'S08',
    row: 'No angle chosen',
    run: async ({ page, signInAs }) => {
      const c = await renderCompany([...VIEW, ...ALL_TIERS]);
      await signInAs(c.user.email);
      await openRender(page, c.projectId);
      await expect(tid(page, 'render-angle-hint')).toHaveText('Pick the camera first');
      for (const s of ['style', 'generate']) {
        await expect(tid(page, `render-step-${s}`)).toHaveAttribute('aria-disabled', 'true');
        await expect(tid(page, `render-step-${s}`)).toHaveAttribute('data-state', 'locked');
      }
      // Built (EZD-1109): with no angle the inspector with Generate is not drawn, so nothing can be generated.
      await expect(tid(page, 'render-generate')).toHaveCount(0);
    },
  },
  {
    screen: 'S08',
    row: 'No saved views and no photos',
    run: async ({ page, signInAs }) => {
      const c = await renderCompany([...VIEW, 'run_fast_renders']);
      await signInAs(c.user.email);
      await openRender(page, c.projectId);
      await expect(tid(page, 'render-angle-empty')).toHaveText('Save a view in 3D or add a site photo');
      await expect(tid(page, 'render-view-tile')).toHaveCount(0);
    },
  },
  {
    screen: 'S08',
    row: 'Photo uploading',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany([...VIEW, 'run_fast_renders']);
      await seedRoom(c);
      await signInAs(c.user.email);
      await openRender(page, c.projectId);
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route('**/api/projects/*/site-photos', async (route) => {
        if (route.request().method() === 'POST') await gate;
        await route.continue();
      });
      await tid(page, 'render-photo-input').setInputFiles(HEIC);
      const uploading = tid(page, 'render-photo-uploading');
      await expect(uploading).toContainText('Uploading photo…', { timeout: 30_000 });
      await expect(uploading.locator('progress')).toBeAttached();
      release();
      await expect(uploading).toHaveCount(0, { timeout: 30_000 });
      await expect(tid(page, 'render-before')).toBeVisible({ timeout: 30_000 });
      // Optional Align to model (EZD-1107): offered, and the photo works unaligned.
      await expect(tid(page, 'render-align')).toHaveText('Align to model');
      await expect(tid(page, 'render-align-state')).toHaveText('Not aligned · placement is approximate');
      await expect(tid(page, 'render-step-style')).toHaveAttribute('aria-current', 'step');
    },
  },
  {
    screen: 'S08',
    row: 'Render pending (queued / running)',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany(['view_projects', 'edit_model', ...ALL_TIERS]);
      const view = await cameraView(c, 'Kitchen, fam rm');
      await seedRender(c, { no: 1, status: 'pending', tier: 'standard', cameraViewId: view });
      await seedRender(c, { no: 2, status: 'running', tier: 'photoreal', cameraViewId: view, jobId: await heldJob(c, 40) });
      await signInAs(c.user.email);
      await openRender(page, c.projectId);
      await pickView(page, 'Kitchen, fam rm');
      await expect(row(page, 1).getByTestId('render-pill')).toHaveText('Queued · ~2 min', { timeout: 30_000 });
      await expect(row(page, 2).getByTestId('render-pill')).toHaveText('Rendering 40% · ~6 min');
      await expect(row(page, 2).getByTestId('render-pill')).toHaveAttribute('data-tone', 'running');
      // The editor stays usable: the Plan tab opens and its drawing tools work.
      await tab(page, 'Plan').click();
      await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready');
      await expect(page.locator('[data-rail-tool="wall"]')).toBeEnabled();
    },
  },
  {
    screen: 'S08',
    row: 'Render finished',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany([...VIEW, ...ALL_TIERS]);
      const view = await cameraView(c, 'Kitchen, fam rm');
      const job = await heldJob(c, 80);
      const id = await seedRender(c, {
        no: 1,
        status: 'running',
        tier: 'photoreal',
        cameraViewId: view,
        jobId: job,
        createdBy: c.user.appUserId,
      });
      await signInAs(c.user.email);
      await openRender(page, c.projectId);
      await pickView(page, 'Kitchen, fam rm');
      await expect(row(page, 1).getByTestId('render-pill')).toHaveText('Rendering 80% · ~6 min', { timeout: 30_000 });
      // The render job finishes (as the job writes it): the row turns Needs review without a reload.
      const dir = `${c.tenant}/${c.projectId}/${id}`;
      await files(dir);
      await harnessSql()`
        update public.job set status = 'done', progress = 100, finished_at = now(), run_id = null,
          lease_expires_at = null where id = ${job}::uuid`;
      await harnessSql()`
        update public.render set status = 'needs_review', output_path = ${`${dir}/full.png`},
          preview_path = ${`${dir}/1600.jpg`}, thumb_path = ${`${dir}/400.jpg`}, cost_usd = 0.14
        where id = ${id}::uuid`;
      await expect(row(page, 1).getByTestId('render-pill')).toHaveText('Needs review', { timeout: 20_000 });
      // Photoreal: the requester is notified in app and by email (EZD-1110 Settled "Who is notified").
      const notes = await harnessSql()<{ id: string; in_app: boolean }[]>`
        select id, in_app from public.notification
        where user_id = ${c.user.appUserId}::uuid and kind = 'render_finished'`;
      expect(notes.map((n) => n.in_app)).toEqual([true]);
      const emails = await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.job
        where kind = 'notification_email' and payload ->> 'notificationId' = ${notes[0]!.id}`;
      expect(emails[0]!.n).toBe(1);
    },
  },
  {
    screen: 'S08',
    row: 'Render failed',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany([...VIEW, ...ALL_TIERS]);
      await harnessSql()`
        insert into public.render_allowance (tenant_id, amount_usd, balance_usd, refill_amount_usd)
        values (${c.tenant}::uuid, 50.00, 12.50, 50.00)`;
      const view = await cameraView(c, 'Kitchen, fam rm');
      const job = await heldJob(c, 30);
      const id = await seedRender(c, { no: 1, status: 'running', tier: 'standard', cameraViewId: view, jobId: job });
      // The job fails the render (as job_render_failed does): never charged (S08 Decision 11).
      await harnessSql()`
        update public.render set status = 'failed', error_text = 'provider_error' where id = ${id}::uuid`;
      await signInAs(c.user.email);
      await openRender(page, c.projectId);
      await pickView(page, 'Kitchen, fam rm');
      const r = row(page, 1);
      await expect(r.getByTestId('render-pill')).toHaveText('Failed', { timeout: 30_000 });
      await expect(r).toContainText("Didn't finish. Not charged.");
      const [a] = await harnessSql()<{ balance: string }[]>`
        select balance_usd::text as balance from public.render_allowance where tenant_id = ${c.tenant}::uuid`;
      expect(a!.balance).toBe('12.50');
      const retried = page.waitForResponse(
        (res) => res.url().endsWith(`/renders/${id}/retry`) && res.request().method() === 'POST',
      );
      await r.getByTestId('render-retry').click();
      expect((await retried).status()).toBe(202);
      const [after] = await harnessSql()<{ status: string; job_id: string | null }[]>`
        select status, job_id from public.render where id = ${id}::uuid`;
      expect(after!.job_id).not.toBe(job);
    },
  },
  {
    screen: 'S08',
    row: 'Approved / client-ready / model changed / outdated / hidden',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany([...VIEW, ...ALL_TIERS]);
      const view = await cameraView(c, 'Kitchen, fam rm');
      await seedRender(c, { no: 1, status: 'approved', cameraViewId: view });
      await seedRender(c, { no: 2, status: 'client_ready', cameraViewId: view });
      await seedRender(c, { no: 3, status: 'needs_review', cameraViewId: view, modelChanged: true });
      await seedRender(c, { no: 4, status: 'outdated', cameraViewId: view });
      await seedRender(c, { no: 5, status: 'hidden', cameraViewId: view });
      await signInAs(c.user.email);
      await openRender(page, c.projectId);
      await pickView(page, 'Kitchen, fam rm');
      await expect(row(page, 1).getByTestId('render-pill')).toHaveText('Approved', { timeout: 30_000 });
      await expect(row(page, 2).getByTestId('render-pill')).toHaveText('Client-ready');
      await expect(row(page, 3).getByTestId('render-model-changed')).toHaveText('Model changed');
      await expect(row(page, 4).getByTestId('render-pill')).toHaveText('Outdated');
      await expect(row(page, 5).getByTestId('render-pill')).toHaveText('Hidden');
      for (const n of [1, 2, 4, 5]) await expect(row(page, n).getByTestId('render-model-changed')).toHaveCount(0);
    },
  },
  {
    screen: 'S08',
    row: 'Locked / view-only',
    timeout: 180_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany(['view_projects', 'edit_model', ...ALL_TIERS]);
      await lockedByOther(c);
      await signInAs(c.user.email);
      await openRender(page, c.projectId);
      await page.mouse.move(800, 500);
      await page.mouse.move(810, 510);
      await expect(tid(page, 'lock-banner')).toBeVisible({ timeout: 30_000 });
      await choosePhoto(page);
      // Renders run normally: Generate is on and queues the render, with no edit lock.
      await expect(tid(page, 'render-generate')).toBeEnabled();
      await tid(page, 'render-generate').click();
      await expect(tid(page, 'render-generate-queued')).toBeVisible({ timeout: 30_000 });
      const rows = await harnessSql()<{ n: number }[]>`
        select count(*)::int as n from public.render where project_id = ${c.projectId}::uuid`;
      expect(rows[0]!.n).toBe(1);
    },
  },
  {
    screen: 'S08',
    row: 'Offline',
    timeout: 120_000,
    run: async ({ page, signInAs, network }) => {
      const c = await renderCompany([...VIEW, ...ALL_TIERS]);
      await signInAs(c.user.email);
      await openRender(page, c.projectId);
      await choosePhoto(page);
      await expect(tid(page, 'render-generate')).toBeEnabled();
      await network.set(page, 'off');
      await expect(tid(page, 'render-generate')).toBeDisabled();
      await expect(tid(page, 'render-generate-offline')).toHaveText(
        "You're offline. Generate works again when you're back online.",
      );
      // The setup stays viewable.
      await expect(tid(page, 'render-angle-panel')).toBeVisible();
      await expect(tid(page, 'render-quality')).toBeVisible();
      await network.set(page, 'on');
      await expect(tid(page, 'render-generate')).toBeEnabled();
    },
  },
  {
    screen: 'S08',
    row: 'Permission-denied',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany([...VIEW, 'run_fast_renders', 'run_standard_renders']);
      const view = await cameraView(c, 'Kitchen, fam rm');
      await seedRender(c, { no: 1, status: 'failed', tier: 'photoreal', cameraViewId: view });
      await seedRender(c, { no: 2, status: 'failed', tier: 'standard', cameraViewId: view });
      await signInAs(c.user.email);
      await openRender(page, c.projectId);
      await pickView(page, 'Kitchen, fam rm');
      // EZD-3145: a saved view is a bundle render, whose quality is Preview or Final (no tier cards, no dollars).
      await expect(tid(page, 'render-quality-final')).toBeVisible({ timeout: 30_000 });
      await expect(tid(page, 'render-quality-preview')).toBeVisible();
      await expect(tid(page, 'render-quality').locator('[data-testid^="render-tier-"]')).toHaveCount(0);
      await expect(tid(page, 'render-generate')).toHaveText('Generate');
      // Actions the user lacks are hidden: Retry only on the tier the user may run.
      await expect(row(page, 2).getByTestId('render-retry')).toBeVisible();
      await expect(row(page, 1).getByTestId('render-pill')).toHaveText('Failed');
      await expect(row(page, 1).getByTestId('render-retry')).toHaveCount(0);
    },
  },
  {
    screen: 'S08',
    row: 'Allowance used up',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany([...VIEW, ...ALL_TIERS]);
      const owner = await member(c.tenant, ['settings_render_models', 'see_company_costs'], 'Josh Bishop');
      await harnessSql()`update public.app_user set role_preset = 'owner' where id = ${owner.appUserId}::uuid`;
      await harnessSql()`
        insert into public.render_allowance (tenant_id, amount_usd, balance_usd, refill_amount_usd)
        values (${c.tenant}::uuid, 50.00, 0.04, 50.00)`;
      // A $0.06 render charged at $0.04 left (EZD-1117 Settled worked example): it refills to $49.98.
      await harnessSql()`select private.charge_render_allowance(${c.tenant}::uuid, 0.06, gen_random_uuid())`;
      const [a] = await harnessSql()<{ balance: string }[]>`
        select balance_usd::text as balance from public.render_allowance where tenant_id = ${c.tenant}::uuid`;
      expect(a!.balance).toBe('49.98');
      const notes = await harnessSql()<{ link: string }[]>`
        select link from public.notification
        where user_id = ${owner.appUserId}::uuid and kind = 'render_allowance_refilled'`;
      expect(notes).toEqual([{ link: '/settings/render-models' }]);
      // No credit limit (Q-0372: a company with no billing account, as tenant 1): Generate stays enabled.
      await signInAs(c.user.email);
      await openRender(page, c.projectId);
      await choosePhoto(page);
      await expect(tid(page, 'render-generate')).toBeEnabled();
      await expect(tid(page, 'render-generate')).toHaveText('Generate');
    },
  },
];

const s08b: Case[] = [
  {
    screen: 'S08b',
    row: 'Loading',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany(APPROVER);
      const id = await seedRender(c, { no: 1, status: 'needs_review' });
      await signInAs(c.user.email);
      await openView(page, c.projectId, id);
      let release: () => void = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      await page.route(
        (url) => url.search.includes('file=full'),
        async (route) => {
          await gate;
          await route.continue();
        },
      );
      // Above 100% the full file loads: the preview shows with "Loading full image…" until it is there.
      await tid(page, 'render-zoom-in').click();
      await expect(tid(page, 'render-zoom-value')).toHaveText('125%');
      await expect(tid(page, 'render-loading-full')).toHaveText('Loading full image…');
      await expect(tid(page, 'render-image')).toHaveAttribute('src', /\/1600\.jpg/);
      release();
      await expect(tid(page, 'render-image')).toHaveAttribute('src', /\/full\.png/, { timeout: 30_000 });
      await expect(tid(page, 'render-loading-full')).toHaveCount(0);
    },
  },
  {
    screen: 'S08b',
    row: 'Render running',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany([...APPROVER, 'export']);
      const id = await seedRender(c, { no: 1, status: 'running', jobId: await heldJob(c, 40) });
      await signInAs(c.user.email);
      await openView(page, c.projectId, id, false);
      // EZD-1111 Settled "Running, pending and failed renders": "Rendering…" with every control off.
      await expect(tid(page, 'render-view-state')).toHaveText('Rendering…');
      await expect(tid(page, 'render-image')).toHaveCount(0);
      await expect(tid(page, 'render-approval')).toHaveCount(0);
      await expect(tid(page, 'render-regenerate')).toBeDisabled();
      await expect(tid(page, 'render-fix')).toBeDisabled();
      await expect(tid(page, 'render-rerun')).toHaveCount(0);
      await expect(tid(page, 'render-add-pin')).toBeDisabled();
      await expect(tid(page, 'render-download')).toBeDisabled();
    },
  },
  {
    screen: 'S08b',
    row: 'Render failed',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany(APPROVER);
      const id = await seedRender(c, { no: 1, status: 'failed' });
      await signInAs(c.user.email);
      await openView(page, c.projectId, id, false);
      const state = tid(page, 'render-view-state');
      await expect(state).toContainText("Didn't finish. Not charged.");
      await expect(tid(page, 'render-view-retry')).toHaveText('Retry');
      await expect(async () => {
        const retried = page.waitForResponse(
          (res) => res.url().endsWith(`/renders/${id}/retry`) && res.request().method() === 'POST',
          { timeout: 2_000 },
        );
        await tid(page, 'render-view-retry').click();
        expect((await retried).status()).toBe(202);
      }).toPass({ timeout: 30_000 });
    },
  },
  {
    screen: 'S08b',
    row: 'Needs review',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany(APPROVER);
      const id = await seedRender(c, { no: 1, status: 'needs_review' });
      await signInAs(c.user.email);
      await openView(page, c.projectId, id);
      await expect(tid(page, 'render-status')).toHaveText('Needs review');
      await expect(tid(page, 'render-visibility')).toHaveText(HIDDEN_NOTE);
      await expect(tid(page, 'render-approve')).toBeEnabled();
      await expect(tid(page, 'render-reject')).toBeVisible();
    },
  },
  {
    screen: 'S08b',
    row: 'Approved',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany(APPROVER);
      const id = await seedRender(c, { no: 1, status: 'approved' });
      await signInAs(c.user.email);
      await openView(page, c.projectId, id);
      await expect(tid(page, 'render-status')).toHaveText('Approved');
      await expect(tid(page, 'render-visibility')).toHaveText(HIDDEN_NOTE);
      await expect(tid(page, 'render-mark-ready')).toBeEnabled();
    },
  },
  {
    screen: 'S08b',
    row: 'Client-ready',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany(APPROVER);
      const id = await seedRender(c, { no: 1, status: 'client_ready' });
      await signInAs(c.user.email);
      await openView(page, c.projectId, id);
      await expect(tid(page, 'render-status')).toHaveText('Client-ready');
      await expect(tid(page, 'render-status')).toHaveAttribute('data-tone', 'good');
      await expect(tid(page, 'render-visibility')).toHaveText('Visible to client');
    },
  },
  {
    screen: 'S08b',
    row: 'Rejected',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany(APPROVER);
      const id = await seedRender(c, { no: 1, status: 'rejected' });
      await signInAs(c.user.email);
      await openView(page, c.projectId, id);
      await expect(tid(page, 'render-status')).toHaveText('Rejected');
      await expect(tid(page, 'render-visibility')).toHaveText(HIDDEN_NOTE);
      await expect(tid(page, 'render-regenerate')).toHaveText('Regenerate');
      await expect(tid(page, 'render-regenerate')).toBeEnabled();
    },
  },
  {
    screen: 'S08b',
    row: 'Model changed',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany(APPROVER);
      const id = await seedRender(c, { no: 1, status: 'approved', modelChanged: true });
      await signInAs(c.user.email);
      await openView(page, c.projectId, id);
      await expect(tid(page, 'render-model-changed')).toHaveText('Model changed');
      await expect(tid(page, 'render-model-change')).toContainText(
        'An object or finish in this view changed since this render was made.',
      );
      await expect(tid(page, 'render-model-change-keep')).toHaveText('Keep as-is');
      await expect(tid(page, 'render-model-change-outdated')).toHaveText('Mark outdated');
      await expect(tid(page, 'render-model-change-hide')).toHaveText('Hide from client until re-rendered');
    },
  },
  {
    screen: 'S08b',
    row: 'Locked / view-only',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany(APPROVER);
      await lockedByOther(c);
      const id = await seedRender(c, { no: 1, status: 'needs_review' });
      await signInAs(c.user.email);
      await openView(page, c.projectId, id);
      // No effect: commenting, approving and rendering need no edit lock.
      await expect(tid(page, 'render-add-pin')).toBeEnabled();
      await expect(tid(page, 'render-regenerate')).toBeEnabled();
      await press(page, 'render-approve', () =>
        expect(tid(page, 'render-status')).toHaveText('Approved', { timeout: 2_000 }),
      );
    },
  },
  {
    screen: 'S08b',
    row: 'Offline',
    timeout: 120_000,
    run: async ({ page, signInAs, network }) => {
      const c = await renderCompany(APPROVER);
      const id = await seedRender(c, { no: 1, status: 'needs_review' });
      await signInAs(c.user.email);
      await openView(page, c.projectId, id);
      await expect(tid(page, 'render-approve')).toBeEnabled();
      await network.set(page, 'off');
      // The image already shown stays; every action is off.
      const img = tid(page, 'render-image');
      await expect(img).toBeVisible();
      expect(await img.evaluate((el: HTMLImageElement) => el.naturalWidth)).toBeGreaterThan(0);
      await expect(tid(page, 'render-approve')).toBeDisabled();
      await expect(tid(page, 'render-regenerate')).toBeDisabled();
      await expect(tid(page, 'render-rerun')).toHaveCount(0);
      await expect(tid(page, 'render-add-pin')).toBeDisabled();
      await expect(tid(page, 'render-edit-label')).toBeDisabled();
    },
  },
  {
    screen: 'S08b',
    row: 'Permission-denied',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany(VIEW);
      const id = await seedRender(c, { no: 1, status: 'needs_review' });
      await signInAs(c.user.email);
      await openView(page, c.projectId, id);
      // Hidden, not greyed (Q-0214): no cost without See company costs, no approval, no actions, no download.
      await expect(tid(page, 'render-meta-generated')).toBeVisible();
      await expect(tid(page, 'render-meta-cost')).toHaveCount(0);
      await expect(tid(page, 'render-approve')).toHaveCount(0);
      await expect(tid(page, 'render-reject')).toHaveCount(0);
      await expect(tid(page, 'render-actions')).toHaveCount(0);
      await expect(tid(page, 'render-edit-label')).toHaveCount(0);
      await expect(tid(page, 'render-new')).toHaveCount(0);
      await expect(tid(page, 'render-download')).toHaveCount(0);
      // EZD-2152: clock times are taken out first. The page holds the render's created time, and one whose seconds
      // read "…0.14…" (02:03:50.14608 on the EZD-2137 lane gate) is not the cost.
      expect(withoutClockTimes(await page.content())).not.toContain('0.14');
    },
  },
  {
    screen: 'S08b',
    row: 'No site photo',
    timeout: 120_000,
    run: async ({ page, signInAs }) => {
      const c = await renderCompany(APPROVER);
      const id = await seedRender(c, { no: 1, status: 'needs_review' });
      await signInAs(c.user.email);
      await openView(page, c.projectId, id);
      await expect(tid(page, 'render-mode-render')).toHaveAttribute('aria-checked', 'true');
      await expect(tid(page, 'render-mode-before')).toBeDisabled();
      await expect(tid(page, 'render-mode-split')).toBeDisabled();
    },
  },
];

export const cases: Case[] = [...s08, ...s08b];
// No S08 or S08b empty, loading, error or offline row is unbuilt.
