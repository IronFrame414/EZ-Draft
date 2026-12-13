// EZD-1106 (CLAUDE.md rule 4; AC-EZD-1106-2; S08 Controls "Site photo drop zone / browse" "Upload JPG or HEIC ... Any
// render permission. Stores a source_file (photo)", "Uploaded photo row" "Shows date and use ('used as Before')";
// vault/build/assumptions/EZD-1106.md Settled "HEIC display copy", "Which photos are listed";
// 20261207160000_site_photo_display.sql). A member with a render permission starts a site photo: the original is a
// photo source_file, the browser's JPEG goes to media <tenant>/<project>/photo/<id>.upload.jpg, and completing queues
// the site_photo_display job, which writes <id>.jpg at most 2048 px on its long side. The media upload is refused to a
// member without a render permission, to a member who did not start the row, and to another company's member; another
// company never lists or reads the photos.
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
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
import { expectSafeToRunTwice } from '../../../test-harness/jobs/run-twice';
import { waitForStorageReady } from '../../../test-harness/storage/storage-state';
import type { Database } from '../db/database.types';
import { createSignedUpload, readObject, statObject, StorageError } from '../storage/objects';
import {
  completeSitePhoto,
  listSitePhotos,
  sitePhotoDisplayPath,
  sitePhotoUploadPath,
  startSitePhoto,
} from './site-photos';
import { holdJobQueueSharedForFile } from '../../../test-harness/jobs/queue-lock';

// EZD-2095: this file makes job rows, so it holds the shared job-queue lock from before its first row to
// after its last cleanup (job-queue-lock-coverage.test.ts).
holdJobQueueSharedForFile();

vi.mock('../jobs/kick', () => ({ kickJobRunner: vi.fn(), runJobsNow: vi.fn() }));
vi.mock('../errors/report', () => ({ reportError: vi.fn(async () => undefined) }));

const db = (s: Session) => s.serverDb as unknown as SupabaseClient<Database>;

async function jpeg(width: number, height: number): Promise<Uint8Array> {
  const out = await sharp({
    create: { width, height, channels: 3, background: { r: 180, g: 140, b: 90 } },
  })
    .jpeg({ quality: 80 })
    .toBuffer();
  return new Uint8Array(out);
}

async function put(
  s: Session,
  bucket: 'sources' | 'media',
  upload: { path: string; token: string },
  bytes: Uint8Array,
  type: string,
) {
  const r = await s.serverDb.storage
    .from(bucket)
    .uploadToSignedUrl(upload.path, upload.token, new Blob([bytes as BlobPart], { type }), {
      contentType: type,
    });
  expect(r.error).toBeNull();
}

describe('EZD-1106 site photos', () => {
  let tA = '';
  let tB = '';
  let pA = '';
  let photographer: Member;
  let other: Member;
  let viewer: Member;
  let stranger: Member;
  let sPhoto: Session;
  let sOther: Session;
  let sViewer: Session;
  let sStranger: Session;
  const media: string[] = [];

  beforeAll(async () => {
    tA = await createTenant();
    tB = await createTenant();
    [pA] = await createProjects(tA, 1);
    photographer = await createMember({ tenantId: tA, scope: 'all' });
    other = await createMember({ tenantId: tA, scope: 'all' });
    viewer = await createMember({ tenantId: tA, scope: 'all' });
    stranger = await createMember({ tenantId: tB, scope: 'all' });
    await harnessSql()`
      insert into public.user_permission (tenant_id, membership_id, permission_key, granted)
      values (${tA}::uuid, ${photographer.membershipId}::uuid, 'run_fast_renders', true),
             (${tA}::uuid, ${other.membershipId}::uuid, 'run_photoreal_renders', true),
             (${tA}::uuid, ${viewer.membershipId}::uuid, 'run_fast_renders', false),
             (${tA}::uuid, ${viewer.membershipId}::uuid, 'run_standard_renders', false),
             (${tA}::uuid, ${viewer.membershipId}::uuid, 'run_photoreal_renders', false)`;
    await harnessSql()`
      insert into public.user_permission (tenant_id, membership_id, permission_key, granted)
      values (${tB}::uuid, ${stranger.membershipId}::uuid, 'run_fast_renders', true)`;
    sPhoto = await signIn(photographer.email);
    sOther = await signIn(other.email);
    sViewer = await signIn(viewer.email);
    sStranger = await signIn(stranger.email);
    await waitForStorageReady({ withinMs: 5000 });
  });

  afterAll(async () => {
    try {
      if (media.length > 0) await adminDb().storage.from('media').remove(media);
      await harnessSql()`delete from public.job where tenant_id = ${tA}::uuid`;
      await cleanup();
    } finally {
      await closeHarness();
    }
  });

  let firstId = '';

  it('AC-EZD-1106-2 a HEIC original is kept as a photo source_file and its JPEG display copy is written at most 2048 px', async () => {
    const heic = new Uint8Array(64).fill(7);
    heic.set([0, 0, 0, 24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63], 0);
    const started = await startSitePhoto(db(sPhoto), {
      projectId: pA,
      originalName: 'IMG_2041.HEIC',
      contentType: 'image/heic',
      size: heic.length,
      uploadedBy: photographer.appUserId,
    });
    const id = started.sourceFile.id;
    firstId = id;
    expect(started.sourceFile.kind).toBe('photo');
    expect(started.sourceFile.contentType).toBe('image/heic');
    expect(started.displayUpload.bucket).toBe('media');
    expect(started.displayUpload.path).toBe(`${tA}/${pA}/photo/${id}.upload.jpg`);
    media.push(sitePhotoUploadPath(tA, pA, id), sitePhotoDisplayPath(tA, pA, id));

    await put(sPhoto, 'sources', started.upload, heic, 'image/heic');
    // Until the browser's JPEG is there, the upload is not completed.
    expect(await completeSitePhoto(db(sPhoto), pA, id)).toEqual({
      ok: false,
      code: 'display_missing',
    });
    // The browser's JPEG: 2048 px on its long side (the worker's size for a 4032 x 3024 photo).
    await put(sPhoto, 'media', started.displayUpload, await jpeg(2048, 1536), 'image/jpeg');
    const done = await completeSitePhoto(db(sPhoto), pA, id);
    if (!done.ok) throw new Error(done.code);
    const [job] = await harnessSql()<{ kind: string; payload: unknown; project_id: string }[]>`
      select kind, payload, project_id from public.job where id = ${done.value.jobId}::uuid`;
    expect(job).toEqual({
      kind: 'site_photo_display',
      payload: { sourceFileId: id },
      project_id: pA,
    });

    await expectSafeToRunTwice('site_photo_display', {
      payload: { sourceFileId: id },
      job: { id: done.value.jobId, tenant_id: tA, project_id: pA },
    });
    const copy = await readObject(db(sPhoto), {
      bucket: 'media',
      path: sitePhotoDisplayPath(tA, pA, id),
    });
    if (copy === null) throw new Error('no display copy');
    const meta = await sharp(copy).metadata();
    expect(meta.format).toBe('jpeg');
    expect([meta.width, meta.height]).toEqual([2048, 1536]);
    expect(
      await statObject(db(sPhoto), { bucket: 'media', path: sitePhotoUploadPath(tA, pA, id) }),
    ).toBeNull();
    // The original is unchanged.
    expect(
      await readObject(db(sPhoto), { bucket: 'sources', path: started.sourceFile.storagePath }),
    ).toEqual(heic);
  });

  it('lists the photos newest first, with "used as Before" once a render uses one, and a link to the display copy', async () => {
    const started = await startSitePhoto(db(sOther), {
      projectId: pA,
      originalName: 'IMG_2050.JPG',
      contentType: 'image/jpeg',
      size: 3,
      uploadedBy: other.appUserId,
    });
    media.push(sitePhotoUploadPath(tA, pA, started.sourceFile.id));
    await put(sOther, 'sources', started.upload, new Uint8Array([0xff, 0xd8, 0xff]), 'image/jpeg');
    await put(sOther, 'media', started.displayUpload, await jpeg(400, 300), 'image/jpeg');
    expect((await completeSitePhoto(db(sOther), pA, started.sourceFile.id)).ok).toBe(true);
    const [v] = await harnessSql()<{ id: string }[]>`
      insert into public.model_version (project_id, tenant_id, model_json, schema_version)
      values (${pA}::uuid, ${tA}::uuid, '{"objects":[]}'::jsonb, 1) returning id`;
    await harnessSql()`
      insert into public.render (tenant_id, project_id, model_version_id, site_photo_id, tier, render_no)
      values (${tA}::uuid, ${pA}::uuid, ${v!.id}::uuid, ${firstId}::uuid, 'fast', 1)`;

    const list = await listSitePhotos(db(sViewer), pA);
    if (!list.ok) throw new Error(list.code);
    expect(list.value.map((p) => [p.name, p.usedAsBefore])).toEqual([
      ['IMG_2050.JPG', false],
      ['IMG_2041.HEIC', true],
    ]);
    // The first photo's job has run (its display copy); the second's has not (the browser's JPEG until then).
    expect(list.value[1]!.displayUrl).toContain(`/photo/${firstId}.jpg`);
    expect(list.value[0]!.displayUrl).toContain(`/photo/${started.sourceFile.id}.upload.jpg`);
  });

  it('refuses the media upload to a member without a render permission, to another starter and to another company (rule 4)', async () => {
    const started = await startSitePhoto(db(sPhoto), {
      projectId: pA,
      originalName: 'IMG_3000.JPG',
      contentType: 'image/jpeg',
      size: 3,
      uploadedBy: photographer.appUserId,
    });
    const path = sitePhotoUploadPath(tA, pA, started.sourceFile.id);
    for (const s of [sViewer, sOther, sStranger]) {
      await expect(createSignedUpload(db(s), { bucket: 'media', path })).rejects.toBeInstanceOf(
        StorageError,
      );
    }
    // A path that is not a photo source_file is refused to the starter too.
    await expect(
      createSignedUpload(db(sPhoto), {
        bucket: 'media',
        path: `${tA}/${pA}/photo/${pA}.upload.jpg`,
      }),
    ).rejects.toBeInstanceOf(StorageError);
    // A member without a render permission starts no row either (the route refuses first; the start still needs a
    // media upload it cannot sign).
    await expect(
      startSitePhoto(db(sViewer), {
        projectId: pA,
        originalName: 'IMG_3001.JPG',
        contentType: 'image/jpeg',
        size: 3,
        uploadedBy: viewer.appUserId,
      }),
    ).rejects.toBeInstanceOf(StorageError);
  });

  it('another company never lists, reads or completes the photos (rule 4)', async () => {
    expect(await listSitePhotos(db(sStranger), pA)).toEqual({
      ok: false,
      code: 'project_not_found',
    });
    expect(
      await readObject(db(sStranger), {
        bucket: 'media',
        path: sitePhotoDisplayPath(tA, pA, firstId),
      }),
    ).toBeNull();
    expect(await completeSitePhoto(db(sStranger), pA, firstId)).toEqual({
      ok: false,
      code: 'source_file_not_found',
    });
    const [n] = await harnessSql()<{ n: number }[]>`
      select count(*)::int as n from storage.objects
      where bucket_id = 'media' and name like ${`${tB}/%/photo/%`}`;
    expect(n!.n).toBe(0);
  });
});
