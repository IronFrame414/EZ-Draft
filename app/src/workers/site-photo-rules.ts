// EZD-1106 (S08 Controls "Site photo drop zone / browse" "Upload JPG or HEIC"; vault/build/assumptions/EZD-1106.md
// Settled "HEIC display copy": the browser decodes the photo, HEIC with heic-to in a Web Worker as EZD-5603b, and
// uploads a JPEG of at most 2048 px long edge beside the unchanged original): the site photo's rules, pure, shared by
// the worker (site-photo.worker.ts) and the Render setup's drop zone (lazy/render-setup). The kind is read from the file's first bytes, as the
// assistant photo's (lib/assistant/photo-rules.ts).
import { sniffPhotoKind, type PhotoKind } from '../lib/assistant/photo-rules';

/** The display copy's longest side (server/site-photos SITE_PHOTO_DISPLAY_EDGE). */
export const SITE_PHOTO_EDGE = 2048;
/** The browser's JPEG stays inside the media bucket's 4,000,000 bytes. */
export const SITE_PHOTO_MAX_JPEG_BYTES = 3_500_000;
export const SITE_PHOTO_QUALITIES: readonly number[] = [0.9, 0.8, 0.7, 0.6, 0.5];
/** The sources bucket's largest file (SOURCE_MAX_BYTES). */
export const SITE_PHOTO_MAX_FILE_BYTES = 52_428_800;
export const SITE_PHOTO_ACCEPT = 'image/jpeg,image/heic,image/heif,.jpg,.jpeg,.heic,.heif';

/** The kinds a site photo may be: JPG or HEIC (S08). */
export type SitePhotoKind = Extract<PhotoKind, 'jpeg' | 'heic'>;

export function sitePhotoKind(head: Uint8Array): SitePhotoKind | null {
  const kind = sniffPhotoKind(head);
  return kind === 'jpeg' || kind === 'heic' ? kind : null;
}

/** The original's content type in `sources`. */
export function sitePhotoContentType(kind: SitePhotoKind): 'image/jpeg' | 'image/heic' {
  return kind === 'heic' ? 'image/heic' : 'image/jpeg';
}

/** The size inside SITE_PHOTO_EDGE on the longest side, never enlarged. */
export function sitePhotoSize(width: number, height: number): { width: number; height: number } {
  const s = Math.min(1, SITE_PHOTO_EDGE / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * s)),
    height: Math.max(1, Math.round(height * s)),
  };
}

export type SitePhotoJob = { file: Blob; kind: SitePhotoKind };
export type SitePhotoJobResult = { ok: true; jpeg: Blob } | { ok: false };
