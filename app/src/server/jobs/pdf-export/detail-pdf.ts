// EZD-815 (08 Exports "Detail | On sheet A5.0 and as PDF | Print preview at 24×36, 11×17, phone | Export"; S10 Place
// on sheet "Opens print preview at actual size on 24x36, 11x17 and phone"; vault/build/assumptions/EZD-815.md Settled
// "Export entry and job": "The EZD-715 job writes it from the same drawing list as the preview ... 11x17 is 1224 × 792
// pt"; AC-EZD-815-1): the detail PDF writer. Parts in, bytes out; no database, no Storage.
//
// One page, the print preview's page (lib/sheets/detail-sheet.ts detailPreviewParts): 24x36 is 2592 × 1728 pt, 11x17
// is 1224 × 792 pt (paper inches × 72), phone 390 × 844 pt. On a sheet page the sheet border, then the detail's
// drawing at its scale and its paper items (bubble, Keynotes and Steps, check row) exactly where the preview draws
// them, through the permit set writer's drawing code (write-pdf.ts drawViewport), so pens, poché and text sizes are
// the sheet's. The check row's parts carry the permit set's marked-content tags (/EZ_check_dimension,
// /EZ_check_dimension_ends, /EZ_check_dimension_label, /EZ_scale_bar), so the check dimension can be measured in the
// file as on a sheet. Not encrypted: it opens without a password and may be marked up.
import PDFDocument from 'pdfkit';
import { drawingListBounds, type DrawingItem, type Point, type SheetArea } from '@ezdraft/geometry';
import type { PreviewParts } from '../../../lib/sheets/detail-sheet';
import { FRAME_PEN_IN, PT_PER_IN, drawViewport, fonts, tagged, type SheetDoc } from './write-pdf';

export type DetailPdfInput = {
  // The document title (the file name without ".pdf").
  title: string;
  parts: PreviewParts;
};

/** The page in PDF points: paper inches × 72. */
export function detailPagePoints(parts: Pick<PreviewParts, 'width' | 'height'>): {
  width: number;
  height: number;
} {
  return { width: parts.width * PT_PER_IN, height: parts.height * PT_PER_IN };
}

const EPS_IN = 1e-6;
// The check line's end ticks reach half a tick (1/32") past the row's left edge.
const TICK_REACH_IN = 1 / 16;

// Paper items are written y up (paper y = -item y); a point is in the check row when its paper point is in the rect.
const inside = (r: SheetArea, p: Point): boolean =>
  p.x >= r.x - TICK_REACH_IN &&
  p.x <= r.x + r.width + TICK_REACH_IN &&
  -p.y >= r.y - EPS_IN &&
  -p.y <= r.y + r.height + EPS_IN;

function pointsOf(item: DrawingItem): Point[] {
  switch (item.kind) {
    case 'line':
      return [item.from, item.to];
    case 'text':
      return [item.at];
    case 'arc':
      return [item.center];
    case 'fill':
      return item.points;
    case 'hatch':
      return item.boundary;
  }
}

type CheckPart = 'check-dimension' | 'check-dimension-ends' | 'check-dimension-label' | 'scale-bar';

// The check row's part an item is: the dimension line (the one horizontal dimension line), its end ticks, its label,
// or the scale bar beside it; null outside the row.
function checkPart(item: DrawingItem, check: SheetArea | null): CheckPart | null {
  if (check === null || !pointsOf(item).every((p) => inside(check, p))) return null;
  if (item.kind === 'text') return 'check-dimension-label';
  if (item.kind === 'line' && item.role === 'dimension')
    return Math.abs(item.from.y - item.to.y) < EPS_IN ? 'check-dimension' : 'check-dimension-ends';
  return 'scale-bar';
}

// Paper items at scale 1, in the area their own bounds make, so each lands where it was written (as sheetSvg places
// the paper list).
function drawPaper(doc: SheetDoc, items: readonly DrawingItem[]): void {
  const list = { level: '', items: [...items], omitted: [] };
  const b = drawingListBounds(list);
  if (b === null) return;
  drawViewport(doc, {
    list,
    scale: 1,
    area: { x: b.minX, y: -b.maxY, width: b.maxX - b.minX, height: b.maxY - b.minY },
    marks: false,
  });
}

/** Draws the detail page (no page added here). */
export function drawDetailPage(doc: SheetDoc, parts: PreviewParts): void {
  const pt = (inches: number) => inches * PT_PER_IN;
  const b = parts.border;
  if (b !== null)
    tagged(doc, 'frame', () => {
      doc.lineWidth(pt(FRAME_PEN_IN)).undash().strokeColor('#000000');
      doc.rect(pt(b.x), pt(b.y), pt(b.width), pt(b.height)).stroke();
    });
  drawViewport(doc, { ...parts.drawing, marks: false });
  const groups = new Map<CheckPart | null, DrawingItem[]>();
  for (const item of parts.paper.list.items) {
    const part = checkPart(item, parts.check);
    groups.set(part, [...(groups.get(part) ?? []), item]);
  }
  for (const [part, items] of groups) {
    if (part === null) drawPaper(doc, items);
    else tagged(doc, part, () => drawPaper(doc, items));
  }
}

export function writeDetailPdf(input: DetailPdfInput): Promise<Uint8Array> {
  const page = detailPagePoints(input.parts);
  // As writePdf: no default Helvetica, no password options.
  const doc = new PDFDocument({
    size: [page.width, page.height],
    margin: 0,
    font: null,
    autoFirstPage: false,
    info: { Title: input.title, Creator: 'EZ Draft', Producer: 'EZ Draft' },
  });
  for (const [name, bytes] of Object.entries(fonts())) doc.registerFont(name, bytes);
  const chunks: Buffer[] = [];
  const done = new Promise<Uint8Array>((resolve, reject) => {
    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.on('error', reject);
  });
  doc.addPage({ size: [page.width, page.height], margin: 0 });
  drawDetailPage(doc, input.parts);
  doc.end();
  return done;
}
