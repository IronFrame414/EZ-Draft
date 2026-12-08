// EZD-1106 (S08 Controls "Site photo drop zone / browse" "Upload JPG or HEIC ... Any render permission. Stores a
// source_file (photo)", "Uploaded photo row" "Shows date and use ('used as Before')"; S08 Data shown "site photos
// (source_file, type photo) with date and usage"; vault/build/assumptions/EZD-1106.md Settled "HEIC display copy",
// "Which photos are listed"; 20261207160000_site_photo_display.sql): a project's site photos with the member's
// client. The original goes to `sources` as a source_file of kind photo (startSourceFileUpload, never changed); the
// browser's JPEG goes to media/<tenant>/<project>/photo/<id>.upload.jpg through an upload URL signed here (the
// storage_media_site_photo_insert policy checks the signer again); completing queues the site_photo_display job, which
// writes the display copy media/<tenant>/<project>/photo/<id>.jpg (at most 2048 px long edge) and removes the upload.
import { z } from 'zod';
import type { SignedUpload } from '../../lib/storage/upload';
import { enqueueJob } from '../jobs/enqueue';
import {
  completeSourceFileUpload,
  listSitePhotoFiles,
  readSourceFileRefs,
  startSourceFileUpload,
  type SourceFileView,
} from '../storage/source-files';
import {
  DISPLAY_SUFFIX,
  MEDIA_BUCKET,
  photoDir,
  sitePhotoDisplayPath,
  sitePhotoUploadPath,
  UPLOAD_SUFFIX,
} from './paths';
import {
  createSignedUpload,
  SIGNED_DOWNLOAD_SECONDS,
  statObject,
  StorageError,
  type DbClient,
} from '../storage/objects';

/** S08 "Upload JPG or HEIC": the original's content types. */
export const SITE_PHOTO_CONTENT_TYPES = ['image/jpeg', 'image/heic'] as const;
export type SitePhotoContentType = (typeof SITE_PHOTO_CONTENT_TYPES)[number];

export {
  MEDIA_BUCKET,
  SITE_PHOTO_DISPLAY_EDGE,
  sitePhotoDisplayPath,
  sitePhotoUploadPath,
} from './paths';

export type SitePhoto = {
  id: string;
  name: string;
  createdAt: string;
  /** A render uses it as its site photo (S08 "used as Before"). */
  usedAsBefore: boolean;
  /** A 900 s link to the display copy (or, until the job has written it, the browser's JPEG); null without one. */
  displayUrl: string | null;
};

type Refusal = 'project_not_found' | 'source_file_not_found' | 'display_missing';
export type SitePhotoResult<T> = { ok: true; value: T } | { ok: false; code: Refusal };

async function projectTenant(client: DbClient, projectId: string): Promise<string | null> {
  const r = await client.from('project').select('tenant_id').eq('id', projectId).maybeSingle();
  if (r.error) throw new StorageError('storage_unavailable', { cause: r.error });
  return r.data?.tenant_id ?? null;
}

/** The project's uploaded site photos, newest first (Settled "Which photos are listed"). */
export async function listSitePhotos(
  client: DbClient,
  projectId: string,
): Promise<SitePhotoResult<SitePhoto[]>> {
  const tenantId = await projectTenant(client, projectId);
  if (tenantId === null) return { ok: false, code: 'project_not_found' };
  const [files, renders, objects] = await Promise.all([
    listSitePhotoFiles(client, projectId),
    client
      .from('render')
      .select('site_photo_id')
      .eq('project_id', projectId)
      .not('site_photo_id', 'is', null),
    client.storage.from(MEDIA_BUCKET).list(photoDir(tenantId, projectId), { limit: 1000 }),
  ]);
  if (renders.error) throw new StorageError('storage_unavailable', { cause: renders.error });
  const used = new Set(renders.data.map((r) => r.site_photo_id));
  const present = new Set((objects.data ?? []).map((o) => o.name));
  const shown = new Map<string, string>();
  for (const f of files) {
    const ready = f.id + DISPLAY_SUFFIX;
    const upload = f.id + UPLOAD_SUFFIX;
    if (present.has(ready)) shown.set(f.id, sitePhotoDisplayPath(tenantId, projectId, f.id));
    else if (present.has(upload)) shown.set(f.id, sitePhotoUploadPath(tenantId, projectId, f.id));
  }
  const urls = new Map<string, string>();
  if (shown.size > 0) {
    const signed = await client.storage
      .from(MEDIA_BUCKET)
      .createSignedUrls([...shown.values()], SIGNED_DOWNLOAD_SECONDS);
    if (signed.error) throw new StorageError('storage_unavailable', { cause: signed.error });
    for (const s of signed.data) if (s.path && s.signedUrl) urls.set(s.path, s.signedUrl);
  }
  return {
    ok: true,
    value: files.map((f) => {
      const path = shown.get(f.id);
      return {
        id: f.id,
        name: f.originalName,
        createdAt: f.createdAt,
        usedAsBefore: used.has(f.id),
        displayUrl: path === undefined ? null : (urls.get(path) ?? null),
      };
    }),
  };
}

export const startSitePhotoSchema = z.strictObject({
  originalName: z.string().min(1).max(255),
  contentType: z.enum(SITE_PHOTO_CONTENT_TYPES),
  size: z.number().int().min(1),
});

export type StartSitePhoto = z.infer<typeof startSitePhotoSchema>;

/** The original's source_file and its upload, and the upload of the browser's JPEG. */
export async function startSitePhoto(
  client: DbClient,
  input: StartSitePhoto & { projectId: string; uploadedBy: string },
): Promise<{ sourceFile: SourceFileView; upload: SignedUpload; displayUpload: SignedUpload }> {
  const { sourceFile, upload } = await startSourceFileUpload(client, {
    projectId: input.projectId,
    kind: 'photo',
    originalName: input.originalName,
    contentType: input.contentType,
    size: input.size,
    uploadedBy: input.uploadedBy,
  });
  const tenantId = sourceFile.storagePath.split('/')[0]!;
  const displayUpload = await createSignedUpload(client, {
    bucket: MEDIA_BUCKET,
    path: sitePhotoUploadPath(tenantId, input.projectId, sourceFile.id),
  });
  return { sourceFile, upload, displayUpload };
}

/** Stamps the original uploaded and queues the display copy's job (the browser's JPEG must be there). */
export async function completeSitePhoto(
  client: DbClient,
  projectId: string,
  sourceFileId: string,
): Promise<SitePhotoResult<{ sourceFile: SourceFileView; jobId: string }>> {
  const [refs, tenantId] = await Promise.all([
    readSourceFileRefs(client, [sourceFileId]).catch((cause: unknown) => {
      throw new StorageError('storage_unavailable', { cause });
    }),
    projectTenant(client, projectId),
  ]);
  const found = refs.get(sourceFileId.toLowerCase());
  if (!found || tenantId === null || found.projectId !== projectId || found.kind !== 'photo')
    return { ok: false, code: 'source_file_not_found' };
  const upload = sitePhotoUploadPath(tenantId, projectId, sourceFileId);
  if ((await statObject(client, { bucket: MEDIA_BUCKET, path: upload })) === null) {
    return { ok: false, code: 'display_missing' };
  }
  const sourceFile = await completeSourceFileUpload(client, sourceFileId);
  const job = await enqueueJob(client, {
    kind: 'site_photo_display',
    projectId,
    payload: { sourceFileId },
  });
  return { ok: true, value: { sourceFile, jobId: job.id } };
}
