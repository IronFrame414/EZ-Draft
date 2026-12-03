// EZD-812 (AC-EZD-812-1; S10 Entry points "photo or PDF underlay"; vault/build/assumptions/EZD-812.md Settled
// "Underlay file and scale"): the Underlay start's file, in the browser. The kind is read from the first bytes
// (underlayKindOf). A photo is decoded and kept to 4,096 px in the underlay-image worker (as EZD-5603b decodes); a
// PDF's page 1 is drawn by the pdf-underlay module (pdf.js, loaded on first use) at 4,096 px on its longest side.
// Either way the image is sent as JPEG, a source_file of kind `photo` (the pin photo upload, EZD-220), so the plan's
// PDF list and underlay never see it. The stored image is read back through its signed link. Browser only.
import { sniffPhotoKind } from '../../lib/assistant/photo-rules';
import { lazyModule } from '../../lib/lazy/lazy-module';
import { SOURCE_MAX_BYTES } from '../../lib/storage/source-file-kinds';
import type { PdfPage } from '../../lazy/pdf-underlay';
import type { UnderlayImageJob, UnderlayImageResult } from '../../workers/underlay-image.worker';
import { uploadPinPhoto, type PhotoAttempt } from '../inspector/pin-photo';
import { underlayKindOf, type ImageSize } from './detail-underlay';

export const pdfUnderlayModule = lazyModule(() => import('../../lazy/pdf-underlay'));

/** The file picker's accept list: the photo kinds and PDF (a hint only; the bytes decide). */
export const UNDERLAY_ACCEPT =
  'image/jpeg,image/png,image/heic,image/heif,image/webp,application/pdf,.jpg,.jpeg,.png,.heic,.heif,.webp,.pdf';

export type UnderlayProblem = 'type' | 'size' | 'unreadable' | 'upload_failed' | 'not_authorized';

export type PreparedUnderlay = { jpeg: Blob; image: HTMLCanvasElement };

function photoInWorker(job: UnderlayImageJob): Promise<UnderlayImageResult> {
  return new Promise((resolve) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL('../../workers/underlay-image.worker.ts', import.meta.url), {
        type: 'module',
      });
    } catch {
      resolve({ ok: false });
      return;
    }
    const done = (r: UnderlayImageResult) => {
      worker.terminate();
      resolve(r);
    };
    worker.onmessage = (e: MessageEvent<UnderlayImageResult>) => done(e.data);
    worker.onerror = () => done({ ok: false });
    worker.onmessageerror = () => done({ ok: false });
    worker.postMessage(job);
  });
}

/** A canvas holding the image `blob` (decoded in the page; a JPEG the browser always reads). */
export async function canvasOf(blob: Blob): Promise<HTMLCanvasElement> {
  const bitmap = await createImageBitmap(blob);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('no 2d context');
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return canvas;
}

function jpegOf(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) =>
    canvas.toBlob(
      (b) => (b === null ? reject(new Error('encode')) : resolve(b)),
      'image/jpeg',
      0.9,
    ),
  );
}

/** The picked file as the image the detail keeps, or why it cannot be. */
export async function prepareUnderlay(
  file: Blob,
): Promise<{ ok: true; value: PreparedUnderlay } | { ok: false; problem: UnderlayProblem }> {
  const kind = underlayKindOf(
    new Uint8Array(await file.slice(0, 16).arrayBuffer()),
    sniffPhotoKind,
  );
  if (kind === null) return { ok: false, problem: 'type' };
  if (file.size > SOURCE_MAX_BYTES) return { ok: false, problem: 'size' };
  try {
    if (kind === 'pdf') {
      const mod = await pdfUnderlayModule.load();
      const image = await mod.drawPdfPageImage(file);
      return { ok: true, value: { jpeg: await jpegOf(image), image } };
    }
    const r = await photoInWorker({ file, kind });
    if (!r.ok) return { ok: false, problem: 'unreadable' };
    return { ok: true, value: { jpeg: r.jpeg, image: await canvasOf(r.jpeg) } };
  } catch {
    return { ok: false, problem: 'unreadable' };
  }
}

/** Sends the prepared image as a `photo` source file; answers its id. `attempt` lets a retry send only what is left. */
export async function uploadUnderlay(
  projectId: string,
  name: string,
  jpeg: Blob,
  attempt: { current: PhotoAttempt },
  fetchImpl?: typeof fetch,
): Promise<string> {
  return uploadPinPhoto(
    projectId,
    { name: name.trim() === '' ? 'underlay.jpg' : name, blob: jpeg, contentType: 'image/jpeg' },
    attempt,
    { kind: 'photo', ...(fetchImpl === undefined ? {} : { fetchImpl }) },
  );
}

/** The stored underlay image, read through its short-lived signed link (api/source-files/[id]/link). */
export async function loadUnderlayImage(
  sourceFileId: string,
  fetchImpl: typeof fetch = fetch,
): Promise<HTMLCanvasElement> {
  const res = await fetchImpl(`/api/source-files/${encodeURIComponent(sourceFileId)}/link`, {
    credentials: 'same-origin',
  });
  if (res.status !== 200) throw new Error('underlay link');
  const body = (await res.json()) as { url?: unknown };
  if (typeof body.url !== 'string') throw new Error('underlay link');
  const image = await fetchImpl(body.url);
  if (!image.ok) throw new Error('underlay image');
  return canvasOf(await image.blob());
}

/**
 * The prepared image as the set-scale step's page: one image pixel is one page point and points count from the
 * top-left, so the calibration it answers is in image pixels (detail-underlay.ts calibrationOfImage).
 */
export function imagePage(image: HTMLCanvasElement): PdfPage {
  const size: ImageSize = { width: image.width, height: image.height };
  return {
    pageNumber: 1,
    widthPt: size.width,
    heightPt: size.height,
    async draw(canvas, scale) {
      canvas.width = Math.max(1, Math.floor(size.width * scale));
      canvas.height = Math.max(1, Math.floor(size.height * scale));
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('no 2d context');
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
    },
    toPdf: (scale, x, y) => [x / scale, y / scale],
    toImage: (scale, p) => ({ x: p[0] * scale, y: p[1] * scale }),
    async close() {},
  };
}
