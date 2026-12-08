// EZD-1106 (vault/build/assumptions/EZD-1106.md Settled "HEIC display copy": "The browser decodes HEIC with heic-to in
// a Web Worker (as EZD-5603b) and uploads a JPEG beside the unchanged original"): the site photo's JPEG, off the main
// thread. Native decode with the image's orientation first; the HEIC decoder (heic-to, LGPL-3.0, unmodified, Q-0660)
// is loaded only when a HEIC photo fails the native decode (Chrome cannot read HEIC). The long side is kept to
// SITE_PHOTO_EDGE on a white fill. Every throw is { ok: false }.
import {
  SITE_PHOTO_MAX_JPEG_BYTES,
  SITE_PHOTO_QUALITIES,
  sitePhotoSize,
  type SitePhotoJob,
  type SitePhotoJobResult,
} from './site-photo-rules';

const scope = self as unknown as {
  onmessage: ((e: MessageEvent<SitePhotoJob>) => void) | null;
  postMessage(m: SitePhotoJobResult): void;
};

async function decode(file: Blob, kind: SitePhotoJob['kind']): Promise<ImageBitmap> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (e) {
    if (kind !== 'heic') throw e;
    const { heicTo } = await import('heic-to/next');
    return heicTo({ blob: file, type: 'bitmap' });
  }
}

async function prepare(job: SitePhotoJob): Promise<SitePhotoJobResult> {
  const bitmap = await decode(job.file, job.kind);
  const { width, height } = sitePhotoSize(bitmap.width, bitmap.height);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (context === null) {
    bitmap.close();
    return { ok: false };
  }
  context.fillStyle = '#fff';
  context.fillRect(0, 0, width, height);
  context.drawImage(bitmap, 0, 0, width, height);
  bitmap.close();
  for (const quality of SITE_PHOTO_QUALITIES) {
    const jpeg = await canvas.convertToBlob({ type: 'image/jpeg', quality });
    if (jpeg.size <= SITE_PHOTO_MAX_JPEG_BYTES) return { ok: true, jpeg };
  }
  return { ok: false };
}

scope.onmessage = (e) => {
  prepare(e.data).then(
    (result) => scope.postMessage(result),
    () => scope.postMessage({ ok: false }),
  );
};
