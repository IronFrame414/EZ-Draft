// EZD-1106 (vault/build/assumptions/EZD-1106.md Settled "HEIC display copy": "a background job re-encodes it with
// sharp to at most 2048 px long edge into media/<tenant>/<project>/photo/<source_file_id>.jpg"; 20261207160000
// _site_photo_display.sql): the site_photo_display job, payload { sourceFileId }, queued when a site photo's upload is
// completed (server/site-photos/site-photos.ts). It reads the browser's JPEG (media .../photo/<id>.upload.jpg), writes
// the display copy (site-photos/display-copy.ts) at the fixed path with upsert and then removes the upload. The
// original in `sources` is never read or changed.
//
// With the secret key, so every query is filtered by the job's tenant and project. Safe to run twice: a run that
// finds the display copy already written and the upload gone answers the same result without writing.
import { z } from 'zod';
import { sitePhotoDisplayCopy } from '../../site-photos/display-copy';
import {
  MEDIA_BUCKET,
  sitePhotoDisplayPath,
  sitePhotoUploadPath,
} from '../../site-photos/paths';
import { readObject, removeObject, statObject } from '../../storage/objects';
import { readJobSourceFiles } from '../../storage/source-files';
import { createJobsDbClient } from '../db';
import { JobError } from '../errors';
import type { JobHandler } from '../registry';

export type SitePhotoDisplayPayload = { sourceFileId: string };
export type SitePhotoDisplayResult = { sourceFileId: string; path: string };

export const sitePhotoDisplayHandler: JobHandler<
  SitePhotoDisplayPayload,
  never,
  SitePhotoDisplayResult
> = {
  kind: 'site_photo_display',
  payload: z.strictObject({ sourceFileId: z.uuid() }),
  result: z.object({ sourceFileId: z.uuid(), path: z.string() }),
  async run(ctx) {
    const projectId = ctx.job.project_id;
    if (!projectId) throw new JobError('invalid_payload', { retry: false });
    const tenantId = ctx.job.tenant_id;
    const id = ctx.payload.sourceFileId;
    const db = createJobsDbClient();

    const [file] = await readJobSourceFiles(db, { tenantId, projectId }, [id]);
    if (file?.kind !== 'photo') throw new JobError('source_file_not_found', { retry: false });

    const path = sitePhotoDisplayPath(tenantId, projectId, id);
    const uploadPath = sitePhotoUploadPath(tenantId, projectId, id);
    const done = { done: { sourceFileId: id, path } };
    const upload = await readObject(db, { bucket: MEDIA_BUCKET, path: uploadPath });
    if (upload === null) {
      if ((await statObject(db, { bucket: MEDIA_BUCKET, path })) !== null) return done;
      throw new JobError('display_missing', { retry: false });
    }
    const copy = await sitePhotoDisplayCopy(upload);
    if (copy === null) throw new JobError('photo_unreadable', { retry: false });
    await ctx.progress(60);
    const written = await db.storage
      .from(MEDIA_BUCKET)
      .upload(path, copy.bytes, { contentType: 'image/jpeg', upsert: true });
    if (written.error) throw written.error;
    await removeObject(db, { bucket: MEDIA_BUCKET, path: uploadPath });
    return done;
  },
};
