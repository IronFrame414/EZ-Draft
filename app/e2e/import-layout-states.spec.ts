// EZD-3155 (decision "Spec Q3. Layout import"; AC-EZD-3155-1, -2). Untagged, so desktop 1600 x 1000. Each test makes its
// own company (never tenant 1). The layout import is written directly as the import job leaves it (job and
// import_session rows, as import-layout-review.spec.ts does), so no model is called (CLAUDE.md rule 5). The plan image
// is a 2000 x 1000 px PNG made here with Node's zlib, stored in the sources bucket with a scale (two points 1000 px
// apart are 10'), so it is the plan's underlay.
import { randomUUID } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  expect,
  harnessSql,
  setPermissions,
  test,
} from '../test-harness/e2e/test';

const tid = (page: Page, id: string) => page.getByTestId(id);
const W = 2000;
const H = 1000;

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** A W x H grayscale PNG, white with a black row across the middle. */
function planPng(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  const raw = Buffer.alloc((W + 1) * H, 0xff);
  for (let y = 0; y < H; y += 1) {
    raw[y * (W + 1)] = 0;
    if (y === H / 2) raw.fill(0, y * (W + 1) + 1, (y + 1) * (W + 1));
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const tenants: string[] = [];
const paths: string[] = [];

async function setup() {
  const tenant = await createTenant();
  tenants.push(tenant);
  const [project] = await createProjects(tenant, 1);
  const m = await createMember({ tenantId: tenant, scope: 'all' });
  await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model']);
  const fileId = randomUUID();
  const path = `${tenant}/${project}/${fileId}`;
  const up = await adminDb().storage.from('sources').upload(path, planPng(), { contentType: 'image/png' });
  if (up.error) throw up.error;
  paths.push(path);
  const file = await adminDb()
    .from('source_file')
    .insert({
      id: fileId,
      tenant_id: tenant,
      project_id: project!,
      kind: 'plan_image',
      storage_path: path,
      original_name: 'kitchen-sketch.png',
      content_type: 'image/png',
      size_bytes: planPng().length,
      uploaded_at: new Date().toISOString(),
      scale_calibration: { page: 1, a: [500, 500], b: [1500, 500], lengthIn: 120 },
    });
  if (file.error) throw file.error;
  return { tenant, project: project!, m, fileId };
}

/** A failed layout import: the job's error (a provider failure) or a failed session's (an unreadable read). */
async function failedLayout(
  s: { tenant: string; project: string; m: { appUserId: string }; fileId: string },
  failure: { job: string } | { session: string },
) {
  const job = await adminDb()
    .from('job')
    .insert({
      tenant_id: s.tenant,
      project_id: s.project,
      kind: 'import',
      payload: { sourceFileIds: [s.fileId] },
      status: 'job' in failure ? 'failed' : 'done',
      attempts: 3,
      max_attempts: 3,
      error: 'job' in failure ? failure.job : null,
      run_after: '2099-01-01T00:00:00Z',
      created_by: s.m.appUserId,
      finished_at: new Date().toISOString(),
    })
    .select('id')
    .single();
  if (job.error) throw job.error;
  const jobId = (job.data as { id: string }).id;
  if ('session' in failure) {
    const r = await adminDb().from('import_session').insert({
      tenant_id: s.tenant,
      project_id: s.project,
      source_file_id: s.fileId,
      job_id: jobId,
      source_kind: 'layout',
      status: 'failed',
      items: [],
      summary: {},
      error: failure.session,
    });
    if (r.error) throw r.error;
  }
  return jobId;
}

const objectCount = async (project: string) =>
  (await harnessSql()`select object_id from public.model_object where project_id = ${project}::uuid and not deleted`)
    .length;

async function traceByHand(page: Page, project: string) {
  await expect(tid(page, 'layout-review')).toHaveCount(0);
  await expect(tid(page, 'import-review-trace')).toHaveText('Trace by hand');
  await tid(page, 'import-review-trace').click();
  await expect(page).toHaveURL(new RegExp(`/projects/${project}\\?tool=wall$`), { timeout: 30_000 });
  await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', { timeout: 60_000 });
  await expect(page.locator('[data-rail-tool="wall"]')).toHaveAttribute('aria-pressed', 'true', {
    timeout: 30_000,
  });
  // The plan image is still the underlay, shown.
  await expect(tid(page, 'layer-row-underlay')).toBeVisible({ timeout: 60_000 });
  await expect(tid(page, 'layer-eye-underlay')).toHaveAttribute('data-on', 'true');
}

test.describe('EZD-3155 Layout import states', () => {
  test.afterAll(async () => {
    try {
      if (paths.length > 0) await adminDb().storage.from('sources').remove(paths);
      for (const tenant of tenants) {
        await harnessSql()`delete from public.import_session where tenant_id = ${tenant}::uuid`;
        await harnessSql()`delete from public.job where tenant_id = ${tenant}::uuid`;
      }
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3155-1: an unreadable drawing offers Trace by hand, which closes the import and opens the Wall tool over the underlay', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(150_000);
    const s = await setup();
    const jobId = await failedLayout(s, { session: 'sketch_unreadable' });
    const before = await objectCount(s.project);
    await signInAs(s.m.email);
    await page.goto(`/projects/${s.project}/import/${jobId}`);
    await expect(tid(page, 'import-review-failed')).toHaveText(
      'Nothing could be read from kitchen-sketch.png. Trace the walls by hand with the Wall tool over the drawing.',
      { timeout: 60_000 },
    );
    await expect(tid(page, 'import-review-retry')).toHaveCount(0);
    await traceByHand(page, s.project);
    expect(await objectCount(s.project)).toBe(before);
    const sessions = await harnessSql()<{ status: string }[]>`
      select status from public.import_session where job_id = ${jobId}::uuid`;
    expect(sessions.map((r) => r.status)).toEqual(['cancelled']);
  });

  test('AC-EZD-3155-2: no AI key shows the no-key message and Trace by hand still works', async ({ page, signInAs }) => {
    test.setTimeout(150_000);
    const s = await setup();
    const jobId = await failedLayout(s, { job: 'ai_key_not_set' });
    const before = await objectCount(s.project);
    await signInAs(s.m.email);
    await page.goto(`/projects/${s.project}/import/${jobId}`);
    await expect(tid(page, 'import-review-failed')).toHaveText(
      'An AI key is needed to read the drawing. Your EZ Draft administrator can add one. You can still trace the walls by hand.',
      { timeout: 60_000 },
    );
    await traceByHand(page, s.project);
    expect(await objectCount(s.project)).toBe(before);
  });

  test('AC-EZD-3155-2: a rate limit shows a retry that queues the read once more', async ({ page, signInAs }) => {
    test.setTimeout(150_000);
    const s = await setup();
    const jobId = await failedLayout(s, { job: 'ai_rate_limited' });
    await signInAs(s.m.email);
    await page.goto(`/projects/${s.project}/import/${jobId}`);
    await expect(tid(page, 'import-review-failed')).toHaveText(
      "Couldn't read kitchen-sketch.png right now. The AI service is busy. Try again.",
      { timeout: 60_000 },
    );
    await expect(tid(page, 'import-review-trace')).toHaveCount(0);
    const queuedBefore = await harnessSql()`select id from public.job
      where project_id = ${s.project}::uuid and kind = 'import' and status = 'queued'`;
    expect(queuedBefore).toHaveLength(0);
    const retried = page.waitForResponse(
      (r) => r.url().endsWith(`/imports/${jobId}/retry`) && r.request().method() === 'POST',
    );
    await tid(page, 'import-review-retry').click();
    expect((await retried).status()).toBe(200);
    // One import job for the project, back on the queue (or already taken by a runner): its failure is cleared.
    const jobs = await harnessSql()<{ id: string; error: string | null; attempts: number }[]>`
      select id, error, attempts from public.job where project_id = ${s.project}::uuid and kind = 'import'`;
    expect(jobs).toHaveLength(1);
    expect(jobs[0]!.id).toBe(jobId);
    expect(jobs[0]!.error === 'ai_rate_limited' && jobs[0]!.attempts === 3).toBe(false);
  });
});
