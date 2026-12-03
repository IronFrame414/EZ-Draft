// EZD-812 (AC-EZD-812-1 "A new detail opens with the photo or PDF as an underlay to trace over."; S10 Entry points
// "photo or PDF underlay"; S10 Decision 10; vault/build/assumptions/EZD-812.md Settled "Underlay file and scale").
// Local stack, real sign-in, desktop. A member with Edit model makes a detail from the Underlay start:
// - PDF: fixtures/synthetic/room-12x10-vector.pdf (1224 x 792 pt sheet at 1/4" = 1'-0", 1.5 pt per inch; its south
//   interior face (504, 300)-(720, 300) is 12' 0"; fixtures .expected.json). Page 1 is sent as a `photo` source file
//   (never in the plan's PDF list), the set-scale step runs on it, and the detail opens with the page under the
//   drawing: calibrated on the 12' 0" face, the 1224 pt sheet is 816" wide. A click lands on a whole screen pixel, so
//   each point may be off by half a pixel; the tolerance carries that through the 216 pt calibration, plus one image
//   pixel for the page drawn to whole pixels. The reloaded detail shows it again; the Layers eye hides it.
// - Photo: a 96 x 48 PNG made here, Skip for now: one image pixel is one screen pixel at 100% zoom, 1 1/2" = 1'-0"
//   draws 12 px per inch, so it is 96 / 12 = 8" wide.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { deflateSync } from 'node:zlib';
import type { Locator, Page } from '@playwright/test';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createTenant,
  expect,
  setPermissions,
  test,
} from '../test-harness/e2e/test';
import { seedFixtureS } from '../test-harness/projects-fixture';

const tid = (page: Page, id: string) => page.getByTestId(id);
const EDITOR = ['view_projects', 'edit_model'];
const FIXTURE = path.resolve(__dirname, '../../fixtures/synthetic/room-12x10-vector.pdf');
type Expected = {
  view: [number, number, number, number];
  mapping: { ptPerIn: number };
  calibration: {
    from: [number, number];
    to: [number, number];
    lengthPt: number;
    lengthIn: number;
  }[];
};
const expected = JSON.parse(readFileSync(`${FIXTURE}.expected.json`, 'utf8')) as Expected;
const [south] = expected.calibration;
const [, , W, H] = expected.view;

// A page point on the drawn page: x across, y up from the bottom. Returns half a screen pixel in page points.
async function clickPagePoint(canvas: Locator, page: Page, p: [number, number]): Promise<number> {
  const box = await canvas.boundingBox();
  if (box === null) throw new Error('page not drawn');
  await page.mouse.click(box.x + (p[0] / W) * box.width, box.y + ((H - p[1]) / H) * box.height);
  return Math.max(W / box.width, H / box.height) / 2;
}

// A plain PNG (8-bit RGB, one colour), written by hand: signature, IHDR, IDAT, IEND (PNG spec 5.2-5.6).
function png(width: number, height: number): Buffer {
  const table = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (b: Buffer) => {
    let c = 0xffffffff;
    for (const x of b) c = table[(c ^ x) & 0xff]! ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type: string, data: Buffer) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const sum = Buffer.alloc(4);
    sum.writeUInt32BE(crc(body));
    return Buffer.concat([len, body, sum]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3, 0x80)]);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

type DetailRow = {
  data: {
    title: string;
    start: string;
    underlay: {
      sourceFileId: string;
      page: number;
      calibration: {
        a: { x: number; y: number };
        b: { x: number; y: number };
        length: number;
      } | null;
    } | null;
  };
};

async function savedDetails(projectId: string): Promise<DetailRow[]> {
  const { data, error } = await adminDb()
    .from('model_object')
    .select('data')
    .eq('project_id', projectId)
    .eq('type', 'detail')
    .eq('deleted', false);
  if (error) throw new Error(`model_object read failed: ${error.code}`);
  return data as DetailRow[];
}

test.describe('EZD-812 Underlay start', () => {
  const paths: string[] = [];

  test.afterAll(async () => {
    try {
      if (paths.length > 0) await adminDb().storage.from('sources').remove(paths);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  async function startUnderlay(page: Page, projectId: string, title: string) {
    await page.goto(`/projects/${projectId}/details/new`);
    await expect(tid(page, 'detail-empty')).toBeVisible({ timeout: 60_000 });
    await tid(page, 'detail-empty').getByRole('button', { name: '+ New detail' }).click();
    const dialog = page.getByRole('dialog', { name: 'New detail' });
    await dialog.getByRole('radio', { name: 'Underlay' }).click();
    await tid(page, 'new-detail-title').fill(title);
    // Create needs a file.
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(tid(page, 'new-detail-file-error')).toHaveText('Choose a photo or PDF.');
    return dialog;
  }

  test('AC-EZD-812-1 a PDF start opens the detail with page 1 under it, at the set scale', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(180_000);
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, EDITOR as never);
    await signInAs(user.email);

    const dialog = await startUnderlay(page, ids.P1, 'Kitchen wall from the plan');
    await tid(page, 'new-detail-file').setInputFiles({
      name: 'existing-plan.pdf',
      mimeType: 'application/pdf',
      buffer: readFileSync(FIXTURE),
    });
    await dialog.getByRole('button', { name: 'Create' }).click();

    // The EZD-304 set-scale step on the sent page.
    await expect(tid(page, 'pdf-scale')).toBeVisible({ timeout: 60_000 });
    await expect(tid(page, 'pdf-scale')).toContainText('Set the scale of existing-plan.pdf');
    await expect(dialog).toHaveCount(0);
    const canvas = tid(page, 'pdf-scale-page');
    await expect(canvas).toHaveAttribute('data-state', 'ready', { timeout: 30_000 });
    const halfPx = await clickPagePoint(canvas, page, south.from);
    await clickPagePoint(canvas, page, south.to);
    await expect(tid(page, 'pdf-scale-point')).toHaveCount(2);
    await tid(page, 'pdf-scale-distance').fill(`12' 0"`);
    await tid(page, 'pdf-scale-save').click();
    await expect(tid(page, 'pdf-scale')).toHaveCount(0);

    // The new detail opens with the page as its underlay.
    await expect(tid(page, 'detail-title')).toHaveValue('Kitchen wall from the plan');
    const drawing = tid(page, 'detail-drawing');
    await expect(drawing).toHaveAttribute('data-underlay', 'shown', { timeout: 60_000 });
    const relTol = (2 * halfPx) / (south.lengthPt - 2 * halfPx) + 1 / 4096;
    const sheetIn = W / expected.mapping.ptPerIn; // 816"
    const widthIn = Number(await drawing.getAttribute('data-underlay-width-in'));
    expect(Math.abs(widthIn - sheetIn)).toBeLessThanOrEqual(sheetIn * relTol);

    // Saved: start underlay, page 1, the calibration's typed length; the file is a finished `photo` source file,
    // so the plan's PDF list never sees it.
    await expect.poll(async () => (await savedDetails(ids.P1)).length, { timeout: 15_000 }).toBe(1);
    const [row] = await savedDetails(ids.P1);
    expect(row!.data.start).toBe('underlay');
    expect(row!.data.underlay?.page).toBe(1);
    expect(row!.data.underlay?.calibration?.length).toBe(south.lengthIn);
    const { data: files, error } = await adminDb()
      .from('source_file')
      .select('id, kind, content_type, uploaded_at, storage_path')
      .eq('project_id', ids.P1);
    if (error) throw new Error(`source_file read failed: ${error.code}`);
    for (const f of files) paths.push(f.storage_path as string);
    expect(files.map((f) => [f.id, f.kind, f.content_type])).toEqual([
      [row!.data.underlay?.sourceFileId, 'photo', 'image/jpeg'],
    ]);
    expect(files[0]!.uploaded_at).not.toBeNull();
    const listed = await page.request.get(`/api/projects/${ids.P1}/source-files`);
    expect(((await listed.json()) as { pdfs: unknown[] }).pdfs).toEqual([]);

    // Reopened, the underlay is read back; the Layers eye hides it on this screen.
    await page.reload();
    await expect(tid(page, 'detail-drawing')).toHaveAttribute('data-underlay', 'shown', {
      timeout: 60_000,
    });
    const panel = tid(page, 'detail-left-panel');
    await panel.getByRole('tab', { name: 'Layers' }).click();
    await panel.getByRole('checkbox', { name: 'Show underlay' }).uncheck();
    await expect(tid(page, 'detail-drawing')).not.toHaveAttribute('data-underlay', 'shown');
    await panel.getByRole('checkbox', { name: 'Show underlay' }).check();
    await expect(tid(page, 'detail-drawing')).toHaveAttribute('data-underlay', 'shown');
  });

  test('AC-EZD-812-1 a photo start with the scale skipped opens with the photo under the detail', async ({
    page,
    signInAs,
  }) => {
    test.setTimeout(120_000);
    const tenant = await createTenant();
    const ids = await seedFixtureS(tenant);
    const user = await createMember({ tenantId: tenant, scope: 'all', listed: [] });
    await setPermissions(tenant, user.membershipId, EDITOR as never);
    await signInAs(user.email);

    const dialog = await startUnderlay(page, ids.P1, 'Soffit at range hood');
    // Not a photo or PDF: refused by its bytes, the dialog stays open.
    await tid(page, 'new-detail-file').setInputFiles({
      name: 'notes.png',
      mimeType: 'image/png',
      buffer: Buffer.from('not really a picture'),
    });
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(tid(page, 'new-detail-file-error')).toHaveText(
      'That file is not a photo or PDF. Choose a JPG, PNG, HEIC, WebP or PDF.',
    );
    await tid(page, 'new-detail-file').setInputFiles({
      name: 'soffit.png',
      mimeType: 'image/png',
      buffer: png(96, 48),
    });
    await dialog.getByRole('button', { name: 'Create' }).click();
    await expect(tid(page, 'pdf-scale')).toBeVisible({ timeout: 60_000 });
    await tid(page, 'pdf-scale-skip').click();

    await expect(tid(page, 'detail-title')).toHaveValue('Soffit at range hood');
    const drawing = tid(page, 'detail-drawing');
    await expect(drawing).toHaveAttribute('data-underlay', 'shown', { timeout: 60_000 });
    expect(Number(await drawing.getAttribute('data-underlay-width-in'))).toBeCloseTo(8, 6);
    await expect
      .poll(async () => (await savedDetails(ids.P1))[0]?.data.underlay?.calibration, {
        timeout: 15_000,
      })
      .toBeNull();
    const { data: files } = await adminDb()
      .from('source_file')
      .select('kind, storage_path')
      .eq('project_id', ids.P1);
    for (const f of files ?? []) paths.push(f.storage_path as string);
    expect((files ?? []).map((f) => f.kind)).toEqual(['photo']);
  });
});
