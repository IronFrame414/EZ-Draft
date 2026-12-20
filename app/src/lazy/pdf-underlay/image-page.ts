// EZD-3073 (2.5D build spec "Starting a model" item 2: "The image or PDF is placed under the plan at a scale the user
// sets from one known dimension"; AC-EZD-3073-2): a scanned plan image (JPEG or PNG) as a PdfPage, so the EZD-304
// set-scale step and the plan underlay take it unchanged. One "point" is one image pixel: widthPt and heightPt are the
// image's own size, and a point is counted from the bottom-left, y up, as PDF user space is, so the stored calibration
// reads as a PDF page's does (scale-calibration.ts). The browser decodes the image (createImageBitmap); nothing is
// encoded. Browser only; rides in the pdf-underlay lazy module (11 Performance rule 7).
import type { PdfPoint } from '../../lib/imports/scale-calibration';
import { openPdfPage, type PdfPage } from './pdf-page';

/** The bitmap the page draws from: its size in pixels, drawn with drawImage and closed when the page closes. */
export type ImageSource = CanvasImageSource & { width: number; height: number; close?: () => void };

/** A page over a decoded image `width` x `height` pixels. */
export function imagePage(bitmap: ImageSource): PdfPage {
  const w = bitmap.width;
  const h = bitmap.height;
  return {
    pageNumber: 1,
    widthPt: w,
    heightPt: h,
    maxDrawScale: 1,
    async draw(canvas, scale) {
      canvas.width = Math.max(1, Math.round(w * scale));
      canvas.height = Math.max(1, Math.round(h * scale));
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('no 2d context');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    },
    toPdf(scale, x, y): PdfPoint {
      return [x / scale, h - y / scale];
    },
    toImage(scale, p) {
      return { x: p[0] * scale, y: (h - p[1]) * scale };
    },
    async close() {
      bitmap.close?.();
    },
  };
}

async function blobOf(source: Blob | string): Promise<Blob> {
  if (typeof source !== 'string') return source;
  const res = await fetch(source);
  if (!res.ok) throw new Error(`image fetch ${res.status}`);
  return res.blob();
}

/** The underlay kinds the editor lists (server/storage/source-files.ts UNDERLAY_KINDS). */
export type UnderlayFileKind = 'pdf' | 'plan_image';

/** Opens a JPEG or PNG plan image; rejects for a file the browser cannot decode. */
export async function openImagePage(source: Blob | string): Promise<PdfPage> {
  const bitmap = await createImageBitmap(await blobOf(source), { imageOrientation: 'from-image' });
  return imagePage(bitmap);
}

/** Page 1 of a plan PDF (pdf.js) or a plan image (browser decode). */
export async function openUnderlayPage(
  source: Blob | string,
  kind: UnderlayFileKind,
  pageNumber = 1,
): Promise<PdfPage> {
  if (kind === 'plan_image') return openImagePage(source);
  return openPdfPage(source, pageNumber);
}
