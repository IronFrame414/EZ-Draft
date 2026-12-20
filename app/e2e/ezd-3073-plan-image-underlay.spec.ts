// EZD-3073 (2.5D build spec "Starting a model" item 2: "The image or PDF is placed under the plan at a scale the user
// sets from one known dimension"; AC-EZD-3073-1, -2, -3). Untagged, so desktop 1600 x 1000. The test makes its own
// company (never tenant 1). The image is a 2000 x 1000 px PNG made here with Node's zlib (white, one black line), so no
// fixture file or live service is used. Expected values are the AC's: two points 1000 px apart and 10' typed set
// 0.12" per px, so the 2000 px image draws 240" wide (and 1000 px = 120" tall). A click lands on a whole screen pixel,
// so each point may be off by half a screen pixel; the tolerance is that, in image pixels, over the 1000 px line.
import { crc32, deflateSync } from 'node:zlib';
import type { Locator, Page } from '@playwright/test';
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
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale
  const raw = Buffer.alloc((W + 1) * H, 0xff);
  for (let y = 0; y < H; y += 1) {
    raw[y * (W + 1)] = 0; // filter: none
    if (y === H / 2) raw.fill(0, y * (W + 1) + 1, (y + 1) * (W + 1));
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

type Corner = { x: number; y: number };
type Cal = { page: number; a: [number, number]; b: [number, number]; lengthIn: number };
type Window2 = { __ezdraftPlan?: { underlay(): Corner[] | null } };
const underlay = (page: Page) =>
  page.evaluate(() => (window as unknown as Window2).__ezdraftPlan?.underlay() ?? null);

// An image pixel (from the top-left) on the drawn image; returns half a screen pixel in image pixels.
async function clickImagePixel(canvas: Locator, page: Page, x: number, y: number): Promise<number> {
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('image not drawn');
  await page.mouse.click(box.x + (x / W) * box.width, box.y + (y / H) * box.height);
  return Math.max(W / box.width, H / box.height) / 2;
}

test.describe('EZD-3073 plan image underlay', () => {
  const paths: string[] = [];

  test.afterAll(async () => {
    try {
      if (paths.length > 0) await adminDb().storage.from('sources').remove(paths);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  test('AC-EZD-3073-1/2/3 a PNG tagged Plan image is scaled from one known length, draws 240" wide, survives reload and hides with the Underlay eye', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const tenant = await createTenant();
    const m = await createMember({ tenantId: tenant, scope: 'all' });
    await setPermissions(tenant, m.membershipId, ['view_projects', 'edit_model']);
    const [project] = await createProjects(tenant, 1);
    await signInAs(m.email);

    await page.goto(`/projects/${project}`);
    await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
      timeout: 60_000,
    });
    await expect(tid(page, 'layer-row-underlay')).toHaveCount(0);
    await tid(page, 'editor-upload-files').click();
    await expect(tid(page, 'upload-files-dialog')).toBeVisible();

    // AC-1: another type is refused with the upload's existing message.
    await tid(page, 'upload-input').setInputFiles({
      name: 'sketch.gif',
      mimeType: 'image/gif',
      buffer: Buffer.from('GIF89a'),
    });
    await expect(tid(page, 'upload-refused-message')).toHaveText(
      "This file can't be imported. Use DXF, GLB, PDF, JPG, PNG or HEIC.",
    );
    await expect(tid(page, 'upload-file')).toHaveCount(0);

    // AC-1: a PNG can be chosen as the underlay.
    await tid(page, 'upload-input').setInputFiles({
      name: 'sketch.png',
      mimeType: 'image/png',
      buffer: planPng(),
    });
    await expect(tid(page, 'upload-file')).toHaveCount(1);
    await tid(page, 'upload-file-tag').selectOption({ label: 'Plan image' });
    await expect(tid(page, 'upload-file')).toHaveAttribute('data-kind', 'plan_image');
    await tid(page, 'upload-files-continue').click();

    // AC-2: the set-scale step on the image.
    await expect(tid(page, 'pdf-scale')).toBeVisible({ timeout: 60_000 });
    await expect(tid(page, 'pdf-scale')).toContainText('Set the scale of sketch.png');
    const canvas = tid(page, 'pdf-scale-page');
    await expect(canvas).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
    await expect(canvas).toHaveAttribute('data-width-pt', String(W));
    await expect(canvas).toHaveAttribute('data-height-pt', String(H));
    const halfPx = await clickImagePixel(canvas, page, 500, 500);
    await clickImagePixel(canvas, page, 1500, 500);
    await expect(tid(page, 'pdf-scale-point')).toHaveCount(2);
    await tid(page, 'pdf-scale-distance').fill(`10'`);
    await tid(page, 'pdf-scale-save').click();
    await expect(tid(page, 'pdf-scale')).toHaveCount(0, { timeout: 30_000 });
    await expect(tid(page, 'upload-files-dialog')).toHaveCount(0, { timeout: 60_000 });
    // Nothing is imported from a plan image: the editor stays open.
    await expect(page).toHaveURL(new RegExp(`/projects/${project}$`));

    const rows = await harnessSql()<{ kind: string; storage_path: string; scale_calibration: Cal | null }[]>`
      select kind, storage_path, scale_calibration from public.source_file where project_id = ${project}::uuid`;
    for (const r of rows) paths.push(r.storage_path);
    expect(rows.map((r) => r.kind)).toEqual(['plan_image']);
    const cal = rows[0].scale_calibration;
    expect(cal?.lengthIn).toBe(120);
    if (!cal) return;
    const clicked = Math.hypot(cal.b[0] - cal.a[0], cal.b[1] - cal.a[1]);
    expect(Math.abs(clicked - 1000)).toBeLessThanOrEqual(2 * halfPx);
    // The width the AC's numbers give, within the click tolerance carried through 1000 px.
    const relTol = (2 * halfPx) / (1000 - 2 * halfPx);

    const sized = async () => {
      await expect.poll(() => underlay(page), { timeout: 60_000 }).not.toBeNull();
      const c = (await underlay(page)) as Corner[];
      return { width: c[1].x - c[0].x, height: c[0].y - c[3].y, corners: c };
    };
    const first = await sized();
    expect(Math.abs(first.width - 240)).toBeLessThanOrEqual(240 * relTol);
    expect(Math.abs(first.height - 120)).toBeLessThanOrEqual(120 * relTol);
    // Exactly what the stored scale gives: 2000 px x (120" over the clicked distance).
    expect(first.width).toBeCloseTo((W * 120) / clicked, 6);
    await expect(tid(page, 'pdf-scale-banner')).toHaveCount(0);

    // AC-2: the scale survives reload.
    await page.reload();
    await expect(tid(page, 'plan-canvas')).toHaveAttribute('data-plan-state', 'ready', {
      timeout: 60_000,
    });
    const again = await sized();
    expect(again.corners).toEqual(first.corners);

    // AC-3: the Underlay eye hides and shows it.
    await expect(tid(page, 'layer-row-underlay')).toContainText('Underlay');
    await expect(tid(page, 'layer-eye-underlay')).toHaveAttribute('data-on', 'true');
    await tid(page, 'layer-eye-underlay').click();
    await expect(tid(page, 'layer-eye-underlay')).toHaveAttribute('data-on', 'false');
    await expect.poll(() => underlay(page)).toBeNull();
    await tid(page, 'layer-eye-underlay').click();
    await expect.poll(() => underlay(page)).toEqual(first.corners);
  });
});
