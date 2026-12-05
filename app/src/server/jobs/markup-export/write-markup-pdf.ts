// EZD-911 (S11 Send markup back "PDF overlay: red markups with a revision legend"; AC-EZD-911-2 "The PDF has the
// reference in gray and the markup in red"; vault/build/assumptions/EZD-911.md Settled "PDF page and scale", "Revision
// legend"): the markup PDF writer. The reference's linework, the markup and the legend in, bytes out; no database, no
// Storage. Written with PDFKit, as every PDF of the app (13b-round-26.md R7), with the two embedded drawing fonts.
//
// One 24x36 landscape page (2592 x 1728 pt). The drawing (the reference's model-space linework and the markup, both in
// file inches) is centred in the page less its margins and the legend column at the right, at the largest of
// 1/4", 3/16" or 1/8" = 1'-0" that fits; else fitted to the area and marked "Not to scale". The scale is printed at the
// lower left of the drawing.
// - The reference is stroked light gray #b4bac3 (the board's reference stroke), inside marked content /EZ_reference;
//   its TEXT and MTEXT labels are printed in the same gray at their height and rotation.
// - The markup is stroked (and its arrow heads filled) in --ez-red, oklch(0.6 0.19 28) as sRGB, inside /EZ_markup:
//   clouds as EZD-232's scallops, arrows with a filled head, dimensions with end ticks and their length, text, and
//   each comment as a numbered pin. Sizes are paper sizes, so they read the same at any scale.
// - The revision legend is a box at the lower right (its lines given by the caller), in ink, inside /EZ_legend.
// Typed text (markup text, comments, names) goes through scope-text.ts printText, so a character the font cannot embed
// is drawn as its outline.
import PDFDocument from 'pdfkit';
import { cloudScallops, REVISION_SCALLOP_PAPER_IN } from '@ezdraft/geometry';
import { fonts, PT_PER_IN, type FontName } from '../pdf-export/write-pdf';
import { printText, textWidth } from '../pdf-export/scope-text';
import { wrapScopeText } from '../pdf-export/scope-pdf';
import {
  arrowHead,
  cloudBoundary,
  dimText,
  dimTicks,
  isPt,
  MARKUP_HEAD_PAPER_IN,
  MARKUP_PIN_RADIUS_PAPER_IN,
  type ExportMarkup,
  type Pt,
} from './write-markup-dxf';

/** The page: 24x36 (ARCH D) landscape, inches. */
export const PAGE_W_IN = 36;
export const PAGE_H_IN = 24;
export const MARGIN_IN = 0.5;
/** The legend column at the right of the page, and the legend box's width inside it. */
export const LEGEND_COLUMN_IN = 6;
export const LEGEND_W_IN = 5.5;

/** The reference's stroke: the board's light gray. */
export const REFERENCE_GRAY = '#b4bac3';

/** The scales tried, largest first: paper inches per model inch, with their labels. */
export const MARKUP_SCALES: ReadonlyArray<{ factor: number; label: string }> = [
  { factor: 0.25 / 12, label: `1/4" = 1'-0"` },
  { factor: 0.1875 / 12, label: `3/16" = 1'-0"` },
  { factor: 0.125 / 12, label: `1/8" = 1'-0"` },
];

/**
 * --ez-red (tokens.css oklch(0.6 0.19 28)) as sRGB: the CSS Color 4 OKLab to linear sRGB matrices and the sRGB
 * transfer give (218, 67, 57). Server code may not read the editor's colour maths (import boundaries, EZD-020); the
 * test checks this against the token through it.
 */
export const MARKUP_RED = '#da4339';

export type Box = { x: number; y: number; width: number; height: number };

/** The drawing's area on the page (paper inches, y down): inside the margins, left of the legend column. */
export const DRAWING_AREA: Box = {
  x: MARGIN_IN,
  y: MARGIN_IN,
  width: PAGE_W_IN - 2 * MARGIN_IN - LEGEND_COLUMN_IN,
  height: PAGE_H_IN - 2 * MARGIN_IN - 0.4,
};

/** The largest listed scale the extents fit at; null when none fits (not to scale). */
export function pickMarkupScale(
  extents: { width: number; height: number },
  area: Pick<Box, 'width' | 'height'> = DRAWING_AREA,
): { factor: number; label: string } | null {
  for (const s of MARKUP_SCALES)
    if (extents.width * s.factor <= area.width + 1e-9 && extents.height * s.factor <= area.height + 1e-9) return s;
  return null;
}

export type MarkupPdfInput = {
  // The document title (the file name without ".pdf").
  title: string;
  // The reference's model-space segments, x0 y0 x1 y1 each, in file inches.
  segs: ArrayLike<number>;
  // Its TEXT and MTEXT labels: the insertion point and height in file inches, the rotation in degrees.
  texts?: readonly ReferenceText[];
  // Markup as stored (the file's units), and the file's inches per unit.
  markups: readonly ExportMarkup[];
  inchesPerUnit: number;
  // The legend's lines, first the heading line.
  legend: readonly string[];
  // "Not to scale" in the caller's words.
  notToScale: string;
};

export type ReferenceText = { at: Pt; heightIn: number; rotationDeg: number; value: string };

type Extents = { minX: number; minY: number; maxX: number; maxY: number };

function markupPointsIn(m: ExportMarkup, k: number): Pt[] {
  const g = m.geometry;
  return [g.a, g.b, g.from, g.to, g.at].filter(isPt).map((p) => ({ x: p.x * k, y: p.y * k }));
}

function extentsOf(segs: ArrayLike<number>, markups: readonly ExportMarkup[], k: number): Extents | null {
  let [minX, minY, maxX, maxY] = [Infinity, Infinity, -Infinity, -Infinity];
  const add = (x: number, y: number) => {
    if (!Number.isFinite(x) || !Number.isFinite(y)) return;
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  };
  for (let i = 0; i + 3 < segs.length; i += 4) {
    add(segs[i]!, segs[i + 1]!);
    add(segs[i + 2]!, segs[i + 3]!);
  }
  for (const m of markups) for (const p of markupPointsIn(m, k)) add(p.x, p.y);
  return minX === Infinity ? null : { minX, minY, maxX, maxY };
}

/** How the drawing sits on the page: file inches to page points, and its scale (null: not to scale). */
export function markupPlacement(
  segs: ArrayLike<number>,
  markups: readonly ExportMarkup[],
  inchesPerUnit: number,
): { toPage: (p: Pt) => Pt; scale: { factor: number; label: string } | null; factor: number } {
  const e = extentsOf(segs, markups, inchesPerUnit) ?? { minX: 0, minY: 0, maxX: 0, maxY: 0 };
  const w = e.maxX - e.minX;
  const h = e.maxY - e.minY;
  const scale = pickMarkupScale({ width: w, height: h });
  const factor =
    scale?.factor ??
    Math.min(DRAWING_AREA.width / Math.max(w, 1e-9), DRAWING_AREA.height / Math.max(h, 1e-9));
  const cx = (e.minX + e.maxX) / 2;
  const cy = (e.minY + e.maxY) / 2;
  const ax = DRAWING_AREA.x + DRAWING_AREA.width / 2;
  const ay = DRAWING_AREA.y + DRAWING_AREA.height / 2;
  // The PDF is y down; the drawing y up.
  const toPage = (p: Pt): Pt => ({
    x: (ax + (p.x - cx) * factor) * PT_PER_IN,
    y: (ay - (p.y - cy) * factor) * PT_PER_IN,
  });
  return { toPage, scale, factor };
}

// Degrees between two points of a scallop drawn as short lines.
const ARC_STEP_DEG = 15;
const REFERENCE_WIDTH_PT = 0.5;
const MARKUP_WIDTH_PT = 1.5;
// Text sizes in points: markup text and dimension labels 1/8" (9 pt); the legend 9 pt under a 11 pt heading.
const MARKUP_TEXT_PT = 9;
// Reference labels smaller than this on the page are left out (they would print as a smudge).
const MIN_REFERENCE_TEXT_PT = 1;
const LEGEND_PT = 9;
const LEGEND_HEAD_PT = 11;
const LEGEND_LINE_IN = 0.2;
const LEGEND_PAD_IN = 0.15;
const INK = '#000000';
const FONT: FontName = 'dm-mono-400';
const HEAD_FONT: FontName = 'instrument-sans-600';

export async function writeMarkupPdf(input: MarkupPdfInput): Promise<Uint8Array> {
  const red = MARKUP_RED;
  const doc = new PDFDocument({
    size: [PAGE_W_IN * PT_PER_IN, PAGE_H_IN * PT_PER_IN],
    margin: 0,
    font: null,
    autoFirstPage: false,
    info: { Title: input.title, Creator: 'EZ Draft', Producer: 'EZ Draft' },
  });
  for (const [name, bytes] of Object.entries(fonts())) doc.registerFont(name, bytes);
  const chunks: Buffer[] = [];
  const done = new Promise<Uint8Array>((resolve, reject) => {
    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(new Uint8Array(Buffer.concat(chunks))));
    doc.on('error', reject);
  });
  doc.addPage({ size: [PAGE_W_IN * PT_PER_IN, PAGE_H_IN * PT_PER_IN], margin: 0 });

  const k = input.inchesPerUnit > 0 ? input.inchesPerUnit : 1;
  const { toPage, scale, factor } = markupPlacement(input.segs, input.markups, k);
  const P = (p: Pt) => toPage({ x: p.x * k, y: p.y * k });

  // The reference, gray.
  doc.addContent('/EZ_reference BMC');
  doc.save().lineWidth(REFERENCE_WIDTH_PT).strokeColor(REFERENCE_GRAY);
  let open = 0;
  for (let i = 0; i + 3 < input.segs.length; i += 4) {
    const a = toPage({ x: input.segs[i]!, y: input.segs[i + 1]! });
    const b = toPage({ x: input.segs[i + 2]!, y: input.segs[i + 3]! });
    doc.moveTo(a.x, a.y).lineTo(b.x, b.y);
    if (++open === 2000) {
      doc.stroke();
      open = 0;
    }
  }
  if (open > 0) doc.stroke();
  for (const label of input.texts ?? []) {
    const sizePt = label.heightIn * factor * PT_PER_IN;
    if (!(sizePt >= MIN_REFERENCE_TEXT_PT) || label.value.trim() === '') continue;
    const at = toPage(label.at);
    doc.save().rotate(-label.rotationDeg, { origin: [at.x, at.y] });
    printText(doc, FONT, sizePt, label.value, at.x, at.y, REFERENCE_GRAY);
    doc.restore();
  }
  doc.restore();
  doc.addContent('EMC');

  // The markup, red: each shape is placed on the page first, then sized in points (paper sizes).
  doc.addContent('/EZ_markup BMC');
  doc.save().lineWidth(MARKUP_WIDTH_PT).strokeColor(red).fillColor(red);
  const chordPt = REVISION_SCALLOP_PAPER_IN * PT_PER_IN;
  const headPt = MARKUP_HEAD_PAPER_IN * PT_PER_IN;
  const pinPt = MARKUP_PIN_RADIUS_PAPER_IN * PT_PER_IN;
  for (const m of input.markups) {
    const g = m.geometry;
    if (m.kind === 'cloud' && isPt(g.a) && isPt(g.b)) {
      // Page y runs down, so the outline is turned back to counter-clockwise in drawing terms.
      const a = P(g.a);
      const b = P(g.b);
      const flip = (p: Pt) => ({ x: p.x, y: -p.y });
      for (const s of cloudScallops(cloudBoundary(flip(a), flip(b)), chordPt)) {
        const steps = Math.max(2, Math.ceil(Math.abs(s.endAngle - s.startAngle) / ARC_STEP_DEG));
        for (let i = 0; i <= steps; i++) {
          const r = ((s.startAngle + ((s.endAngle - s.startAngle) * i) / steps) * Math.PI) / 180;
          const x = s.center.x + s.radius * Math.cos(r);
          const y = -(s.center.y + s.radius * Math.sin(r));
          if (i === 0) doc.moveTo(x, y);
          else doc.lineTo(x, y);
        }
      }
      doc.stroke();
    } else if (m.kind === 'arrow' && isPt(g.from) && isPt(g.to)) {
      const from = P(g.from);
      const to = P(g.to);
      doc.moveTo(from.x, from.y).lineTo(to.x, to.y).stroke();
      const head = arrowHead(from, to, headPt);
      if (head !== null) {
        const [tip, l, r] = head;
        doc.moveTo(tip.x, tip.y).lineTo(l.x, l.y).lineTo(r.x, r.y).closePath().fill();
      }
    } else if (m.kind === 'dim' && isPt(g.from) && isPt(g.to)) {
      const from = P(g.from);
      const to = P(g.to);
      doc.moveTo(from.x, from.y).lineTo(to.x, to.y);
      for (const [a, b] of dimTicks(from, to, headPt)) doc.moveTo(a.x, a.y).lineTo(b.x, b.y);
      doc.stroke();
      const length =
        typeof g.length === 'number' && Number.isFinite(g.length)
          ? g.length
          : Math.hypot(g.to.x - g.from.x, g.to.y - g.from.y);
      const label = dimText(length * k);
      const w = textWidth(doc, FONT, MARKUP_TEXT_PT, label);
      printText(doc, FONT, MARKUP_TEXT_PT, label, (from.x + to.x) / 2 - w / 2, (from.y + to.y) / 2 - 3, red);
    } else if (m.kind === 'text' && isPt(g.at) && m.text) {
      const at = P(g.at);
      printText(doc, FONT, MARKUP_TEXT_PT, m.text, at.x, at.y, red);
    } else if (m.kind === 'comment' && isPt(g.at)) {
      const at = P(g.at);
      // The pin's circle as four Bézier quarters (k = 0.5523, the usual circle constant).
      const c = pinPt * 0.5523;
      doc
        .moveTo(at.x + pinPt, at.y)
        .bezierCurveTo(at.x + pinPt, at.y + c, at.x + c, at.y + pinPt, at.x, at.y + pinPt)
        .bezierCurveTo(at.x - c, at.y + pinPt, at.x - pinPt, at.y + c, at.x - pinPt, at.y)
        .bezierCurveTo(at.x - pinPt, at.y - c, at.x - c, at.y - pinPt, at.x, at.y - pinPt)
        .bezierCurveTo(at.x + c, at.y - pinPt, at.x + pinPt, at.y - c, at.x + pinPt, at.y)
        .closePath()
        .stroke();
      if (m.number !== null) {
        const n = String(m.number);
        const w = textWidth(doc, FONT, 7, n);
        printText(doc, FONT, 7, n, at.x - w / 2, at.y + 2.5, red);
      }
    }
  }
  doc.restore();
  doc.addContent('EMC');

  // The scale, at the lower left of the drawing.
  const scaleText = scale?.label ?? input.notToScale;
  printText(doc, FONT, LEGEND_PT, scaleText, MARGIN_IN * PT_PER_IN, (PAGE_H_IN - MARGIN_IN) * PT_PER_IN, INK);

  // The legend, at the lower right.
  doc.addContent('/EZ_legend BMC');
  const innerW = (LEGEND_W_IN - 2 * LEGEND_PAD_IN) * PT_PER_IN;
  const [head = '', ...rest] = input.legend;
  const heads = wrapScopeText([head], innerW, (s) => textWidth(doc, HEAD_FONT, LEGEND_HEAD_PT, s));
  const body = wrapScopeText(rest, innerW, (s) => textWidth(doc, FONT, LEGEND_PT, s)).filter((l) => l !== '');
  const maxLines = Math.floor((PAGE_H_IN - 2 * MARGIN_IN - 2 * LEGEND_PAD_IN) / LEGEND_LINE_IN) - heads.length;
  const lines = body.length > maxLines ? [...body.slice(0, maxLines - 1), '…'] : body;
  const boxH = 2 * LEGEND_PAD_IN + (heads.length + lines.length) * LEGEND_LINE_IN + 0.05;
  const boxX = PAGE_W_IN - MARGIN_IN - LEGEND_W_IN;
  const boxY = PAGE_H_IN - MARGIN_IN - boxH;
  doc
    .save()
    .lineWidth(0.75)
    .strokeColor(INK)
    .rect(boxX * PT_PER_IN, boxY * PT_PER_IN, LEGEND_W_IN * PT_PER_IN, boxH * PT_PER_IN)
    .stroke()
    .restore();
  let baseline = boxY + LEGEND_PAD_IN;
  for (const line of heads) {
    baseline += LEGEND_LINE_IN;
    printText(doc, HEAD_FONT, LEGEND_HEAD_PT, line, (boxX + LEGEND_PAD_IN) * PT_PER_IN, baseline * PT_PER_IN, INK);
  }
  for (const line of lines) {
    baseline += LEGEND_LINE_IN;
    printText(doc, FONT, LEGEND_PT, line, (boxX + LEGEND_PAD_IN) * PT_PER_IN, baseline * PT_PER_IN, INK);
  }
  doc.addContent('EMC');

  doc.end();
  return done;
}
