// EZD-917 (S12 View chips "Switch the view within the supplier file"; vault/build/assumptions/EZD-917.md Settled "Views
// in file": one view per page of a supplier PDF, labelled "View {n}"): a supplier PDF opened in the rendering card, its
// page count and each page drawn as an image. pdf.js runs in the browser only through this lazy module, loaded when a
// supplier PDF is first opened (11 Performance rule 7; CLAUDE.md rule 11), with the app's pdf.js worker.
import { getDocument, GlobalWorkerOptions, type PDFDocumentProxy } from 'pdfjs-dist';

/** The longest side of a drawn page, the board's 2400 px rendering. */
export const SUPPLIER_PAGE_PX = 2400;

export type SupplierPdf = {
  pages: number;
  /** Page `n` (1-based) drawn on white as a PNG data URL, longest side SUPPLIER_PAGE_PX. */
  drawPage(n: number): Promise<string>;
  close(): Promise<void>;
};

function ensureWorker(): void {
  if (GlobalWorkerOptions.workerPort) return;
  GlobalWorkerOptions.workerPort = new Worker(new URL('../../workers/pdf.worker.ts', import.meta.url), {
    type: 'module',
  });
}

/** Opens a supplier PDF from its signed link; rejects for a file pdf.js cannot read. */
export async function openSupplierPdf(url: string): Promise<SupplierPdf> {
  ensureWorker();
  const res = await fetch(url);
  if (!res.ok) throw new Error(`pdf fetch ${res.status}`);
  const data = new Uint8Array(await res.arrayBuffer());
  const task = getDocument({ data, verbosity: 0 });
  let doc: PDFDocumentProxy;
  try {
    doc = await task.promise;
  } catch (e) {
    await task.destroy().catch(() => {});
    throw e;
  }
  return {
    pages: doc.numPages,
    async drawPage(n) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      const viewport = page.getViewport({ scale: SUPPLIER_PAGE_PX / Math.max(base.width, base.height) });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.floor(viewport.width));
      canvas.height = Math.max(1, Math.floor(viewport.height));
      const context = canvas.getContext('2d');
      if (context === null) throw new Error('no 2d context');
      context.fillStyle = '#ffffff';
      context.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: context, viewport }).promise;
      return canvas.toDataURL('image/png');
    },
    async close() {
      await task.destroy().catch(() => {});
    },
  };
}
