// EZD-3073 (2.5D build spec "Starting a model" item 2; AC-EZD-3073-2 "the scale survives reload"; AC-EZD-3073-4 "A user
// of another company gets no row and no file link for the underlay"; CLAUDE.md rule 4): a plan image (kind plan_image,
// JPEG or PNG) in the same source_file table and private sources bucket as the PDF underlay, through members' own
// clients so RLS decides. Expected: the member's project lists it as an underlay of kind plan_image; its scale (the
// AC's example: two points 1000 px apart on a 2000 px wide image, 10' typed = 120 in) is stored and read back on a new
// read; another company lists no row, cannot read or change its scale, gets no signed link, and cannot download the
// stored object.
import { randomBytes } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  adminDb,
  cleanup,
  closeHarness,
  createMember,
  createProjects,
  createTenant,
  harnessSql,
  signIn,
  type Member,
  type Session,
} from '../../../test-harness/rls/fixtures';
import { uploadFile } from '../../lib/storage/upload';
import {
  completeSourceFileUpload,
  listProjectPdfs,
  readPdfScale,
  setPdfScale,
  startSourceFileUpload,
  StorageError,
  type DbClient,
  type SourceFileView,
} from './index';

const db = (s: Session) => s.serverDb as unknown as DbClient;
// Image pixels, y up from the bottom edge of a 2000 x 1000 px image: 1000 px apart, 10' between them.
const CAL = { page: 1, a: [500, 500], b: [1500, 500], lengthIn: 120 };

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
    return 'resolved';
  } catch (e) {
    return e instanceof StorageError ? e.code : String(e);
  }
}

describe('EZD-3073 plan image underlay in source_file', () => {
  const objects: string[] = [];
  let pA = '';
  let a: Member;
  let sA: Session;
  let sB: Session;

  beforeAll(async () => {
    const tA = await createTenant();
    const tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    a = await createMember({ tenantId: tA, scope: 'all' });
    const b = await createMember({ tenantId: tB, scope: 'all' });
    sA = await signIn(a.email);
    sB = await signIn(b.email);
  });

  afterAll(async () => {
    try {
      if (objects.length > 0) await adminDb().storage.from('sources').remove(objects);
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  async function upload(contentType: 'image/png' | 'image/jpeg'): Promise<SourceFileView> {
    const ext = contentType === 'image/png' ? 'png' : 'jpg';
    const { sourceFile, upload: signed } = await startSourceFileUpload(db(sA), {
      projectId: pA,
      kind: 'plan_image',
      originalName: `sketch.${ext}`,
      contentType,
      size: 512,
      uploadedBy: a.appUserId,
    });
    await uploadFile(signed, new Blob([new Uint8Array(randomBytes(512))]), { contentType });
    objects.push(sourceFile.storagePath);
    return completeSourceFileUpload(db(sA), sourceFile.id);
  }

  it('AC-EZD-3073-1 a PNG and a JPEG are stored as plan images; a PDF type is refused for the kind', async () => {
    const png = await upload('image/png');
    const jpg = await upload('image/jpeg');
    expect([png.kind, jpg.kind]).toEqual(['plan_image', 'plan_image']);
    expect(
      await code(
        startSourceFileUpload(db(sA), {
          projectId: pA,
          kind: 'plan_image',
          originalName: 'plan.pdf',
          contentType: 'application/pdf',
          size: 512,
          uploadedBy: a.appUserId,
        }),
      ),
    ).not.toBe('resolved');
  });

  it('AC-EZD-3073-2 the scale of a plan image is stored and survives a new read', async () => {
    const img = await upload('image/png');
    const set = await setPdfScale(db(sA), img.id, CAL);
    expect(set).toMatchObject({ id: img.id, kind: 'plan_image', scaleCalibration: CAL });
    const [row] = await harnessSql()<{ scale_calibration: unknown }[]>`
      select scale_calibration from public.source_file where id = ${img.id}::uuid`;
    expect(row.scale_calibration).toEqual(CAL);
    // A reload reads the project's underlays again: the newest is this image, with its scale.
    const [newest] = await listProjectPdfs(db(sA), pA);
    expect(newest).toMatchObject({ id: img.id, kind: 'plan_image', originalName: 'sketch.png' });
    expect(newest.scaleCalibration).toEqual(CAL);
    const read = await readPdfScale(db(sA), img.id);
    expect(read.scaleCalibration).toEqual(CAL);
    expect(read.url).toMatch(/^https?:\/\//);
  });

  it('AC-EZD-3073-4 another company gets no row and no file link, and cannot change the scale', async () => {
    const img = await upload('image/jpeg');
    await setPdfScale(db(sA), img.id, CAL);
    expect(await listProjectPdfs(db(sB), pA)).toEqual([]);
    expect(await code(readPdfScale(db(sB), img.id))).toBe('source_file_not_found');
    expect(await code(setPdfScale(db(sB), img.id, { ...CAL, lengthIn: 12 }))).toBe(
      'source_file_not_found',
    );
    const { data: rows } = await sB.serverDb.from('source_file').select('id').eq('id', img.id);
    expect(rows ?? []).toEqual([]);
    const [row] = await harnessSql()<{ storage_path: string; scale_calibration: unknown }[]>`
      select storage_path, scale_calibration from public.source_file where id = ${img.id}::uuid`;
    expect(row.scale_calibration).toEqual(CAL);
    const signed = await sB.serverDb.storage.from('sources').createSignedUrl(row.storage_path, 60);
    expect(signed.data?.signedUrl ?? null).toBeNull();
    const download = await sB.serverDb.storage.from('sources').download(row.storage_path);
    expect(download.data).toBeNull();
  });
});
