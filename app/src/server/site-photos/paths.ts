// EZD-1106 (vault/build/assumptions/EZD-1106.md Settled "HEIC display copy"): the site photo's display size and its
// media paths. A file with no imports, so the job handler and the display copy read them without importing
// site-photos.ts (which imports the job queue, which imports the handlers: an import cycle that broke the build).
/** Settled "HEIC display copy": the display copy's longest side. */
export const SITE_PHOTO_DISPLAY_EDGE = 2048;

export const MEDIA_BUCKET = 'media';

// The display copy's and the browser upload's names after the source_file id.
export const DISPLAY_SUFFIX = '.jpg';
export const UPLOAD_SUFFIX = '.upload.jpg';

export const photoDir = (tenantId: string, projectId: string) => [tenantId, projectId, 'photo'].join('/');

export function sitePhotoDisplayPath(tenantId: string, projectId: string, id: string): string {
  return `${photoDir(tenantId, projectId)}/${id}` + DISPLAY_SUFFIX;
}

export function sitePhotoUploadPath(tenantId: string, projectId: string, id: string): string {
  return `${photoDir(tenantId, projectId)}/${id}` + UPLOAD_SUFFIX;
}
