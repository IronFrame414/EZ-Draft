// EZD-3153 (2.5D build spec "Starting a model" item 2: walls "detected automatically and then confirmed. The user
// then sets wall heights"; AC-EZD-3153-1, -2, -4). Untagged, so desktop 1600 x 1000. The test makes its own company
// (never tenant 1); the layout import is written directly (job and import_session rows, as import-layout-review.spec.ts
// does), on a plan image set to scale as the underlay (a PNG made here with Node's zlib; no fixture file or live
// service). Items: the 120 in. x 96 in. rectangle with a door on its top wall, its top and right sides written 10' and
// 8'. Expected values: 10' x 8' makes four walls and one room; walls start at the default 96 in. (8' 0"); 9' is 108 in.
// and 8' is 96 in.
import { randomUUID } from 'node:crypto';
import { crc32, deflateSync } from 'node:zlib';
import type { Page } from '@playwright/test';
import { layoutItems } from '../src/lib/imports/layout-review';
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
const W = 480;
const H = 400;

function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** A W x H white grayscale PNG. */
function planPng(): Buffer {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0);
  ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8;
  ihdr[9] = 0;
  const raw = Buffer.alloc((W + 1) * H, 0xff);
  for (let y = 0; y < H; y += 1) raw[y * (W + 1)] = 0;
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const ITEMS = layoutItems({
  corners: [
    { id: 'a', x: 40, y: 40 },
    { id: 'b', x: 440, y: 40 },
    { id: 'c', x: 440, y: 360 },
    { id: 'd', x: 40, y: 360 },
  ],
  walls: [
    { id: 'top', from: 'a', to: 'b' },
    { id: 'right', from: 'b', to: 'c' },
    { id: 'bottom', from: 'c', to: 'd' },
    { id: 'left', from: 'd', to: 'a' },
  ],
  openings: [{ kind: 'door', wall: 'top', at: 0.5, widthText: null, widthIn: null }],
  dimensions: [
    { text: "10'", inches: 120, measures: { wall: 'top' } },
    { text: "8'", inches: 96, measures: { wall: 'right' } },
  ],
});

type Obj = { id: string; type: string; data: { attributes?: { height?: number } } };
type Window2 = {
  __ezdraftEditor?: { objects(): Obj[] };
  __ezdraftPlan?: { underlay(): unknown[] | null };
};
const wallHeights = (page: Page) =>
  page.evaluate(() =>
    ((window as unknown as Window2).__ezdraftEditor?.objects() ?? [])
      .filter((o) => o.type === 'wall')
      .map((o) => o.data.attributes?.height ?? null)
      .sort(),
  );
const rowHeights = (page: Page) =>
  page
    .locator('[data-testid="wall-heights-row"]')
    .evaluateAll((rows) => rows.map((r) => r.getAttribute('data-height')));

const tenants: string[] = [];
const paths: string[] = [];

test.describe('EZD-3153 Confirmed layout becomes the model, then wall heights', () => {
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

  test("AC-EZD-3153-1, -2, -4: Confirm writes the layout; 9' sets every wall, 8' one wall, a bad value is refused; the underlay stays", async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const tenant = await createTenant();
    tenants.push(tenant);
    const [project] = await createProjects(tenant, 1);
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model']);

    const fileId = randomUUID();
    const path = `${tenant}/${project}/${fileId}`;
    const up = await adminDb()
      .storage.from('sources')
      .upload(path, planPng(), { contentType: 'image/png' });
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
        scale_calibration: { page: 1, a: [40, 40], b: [440, 40], lengthIn: 120 },
      });
    if (file.error) throw file.error;
    const job = await adminDb()
      .from('job')
      .insert({
        tenant_id: tenant,
        project_id: project!,
        kind: 'import',
        payload: { sourceFileIds: [fileId] },
        status: 'done',
        max_attempts: 3,
        run_after: '2099-01-01T00:00:00Z',
        created_by: m.appUserId,
        finished_at: new Date().toISOString(),
      })
      .select('id')
      .single();
    if (job.error) throw job.error;
    const jobId = (job.data as { id: string }).id;
    const s = await adminDb()
      .from('import_session')
      .insert({
        tenant_id: tenant,
        project_id: project!,
        source_file_id: fileId,
        job_id: jobId,
        source_kind: 'layout',
        status: 'ready',
        items: ITEMS as never,
        summary: { walls: 4, openings: 1, rooms: 0 },
      });
    if (s.error) throw s.error;

    await signInAs(m.email);
    await page.goto(`/projects/${project}/import/${jobId}`);
    await expect(tid(page, 'layout-review')).toBeVisible({ timeout: 60_000 });
    const confirm = tid(page, 'import-review-finish');
    await expect(confirm).toBeEnabled();
    await confirm.click();

    // AC-1: Plan opens on the model the layout made, with the Wall heights step.
    await expect(page).toHaveURL(new RegExp(`/projects/${project}\\?.*heights=1`), {
      timeout: 60_000,
    });
    await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
      timeout: 60_000,
    });
    const types = await harnessSql()<{ type: string }[]>`
      select type from public.model_object where project_id = ${project!}::uuid and not deleted order by type`;
    expect(types.map((r) => r.type).filter((t) => t !== 'floor' && t !== 'dimension')).toEqual([
      'opening',
      'room',
      'wall',
      'wall',
      'wall',
      'wall',
    ]);
    const step = tid(page, 'wall-heights');
    await expect(step).toBeVisible({ timeout: 30_000 });
    await expect(step).toContainText('Wall heights');
    await expect(tid(page, 'wall-heights-row')).toHaveCount(4);
    await expect(tid(page, 'wall-heights-all')).toHaveValue(`8' 0"`);
    expect(await rowHeights(page)).toEqual(['96', '96', '96', '96']);

    // AC-4: the plan image is still the underlay under the plan.
    await expect
      .poll(
        () => page.evaluate(() => (window as unknown as Window2).__ezdraftPlan?.underlay() ?? null),
        {
          timeout: 60_000,
        },
      )
      .not.toBeNull();

    // AC-2: a value that is not feet and inches is refused with a message and changes nothing.
    await tid(page, 'wall-heights-all').fill('tall');
    await tid(page, 'wall-heights-all-set').click();
    await expect(tid(page, 'wall-heights-all-refused')).toHaveText(
      `Use 12'6", 12' 6 1/2", 150" or 12.5'`,
    );
    expect(await wallHeights(page)).toEqual([96, 96, 96, 96]);

    // AC-2: 9' sets every wall to 108 in.
    await tid(page, 'wall-heights-all').fill(`9'`);
    await tid(page, 'wall-heights-all-set').click();
    await expect.poll(() => rowHeights(page)).toEqual(['108', '108', '108', '108']);
    await expect(tid(page, 'wall-heights-all-refused')).toHaveCount(0);

    // AC-2: then 8' on the second wall changes only that wall.
    const second = page.locator('[data-testid="wall-heights-row"]').nth(1);
    await second.getByTestId('wall-heights-input').fill(`8'`);
    await second.getByTestId('wall-heights-set').click();
    await expect.poll(() => rowHeights(page)).toEqual(['108', '96', '108', '108']);

    // Done closes the step and takes it off the address.
    await tid(page, 'wall-heights-done').click();
    await expect(step).toHaveCount(0);
    await expect(page).not.toHaveURL(/heights=1/);

    // AC-2: one Undo takes back the one wall; the next takes back all four at once (one undo step).
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => wallHeights(page)).toEqual([108, 108, 108, 108]);
    await page.keyboard.press('ControlOrMeta+z');
    await expect.poll(() => wallHeights(page)).toEqual([96, 96, 96, 96]);
  });
});
