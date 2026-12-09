// EZD-735 (Q-0190 "a downloadable Scope PDF (written scope plus before/after drawings ...)"; 00 job stories "Josh
// downloads a Scope PDF ... and attaches it to an estimate or change order"; vault/build/assumptions/EZD-735.md Settled
// rows "What the Scope PDF holds", "Page size and scale"): the Scope PDF writer. Pages in, bytes out; no database.
//
// 11x17 landscape (1224 x 792 pt, 08 Exports "11x17 for client ... copies"). The first page heads with the project
// name, address, and the version label with the date; then SCOPE OF WORK and its text (the project's scope of work,
// then the revision's description); then BEFORE and AFTER side by side, each at the largest of 1/4", 3/16", 1/8" =
// 1'-0" that fits both, else NTS (09h), with its print marks and a caption naming what it shows and its scale. Text
// that does not fit above the drawings runs onto more pages and the drawings take a page of their own after it.
//
// The After drawing's items are tinted through write-pdf's drawViewport: what is removed red and dashed, what is new
// or changed in amber (Q-0703's diff look, printed; vault/build/assumptions/EZD-735.md Open). Only the two embedded
// drawing fonts are used, with no OpenType features, as on every sheet; typed text goes through scope-text.ts, so a
// character PDFKit cannot embed is drawn as its outline instead of failing the run.
//
// EZD-737 (AC-EZD-737-1; Q-0190 "before/after drawings or renders"; vault/build/assumptions/EZD-737.md Settled "Which
// renders can be picked": "the 1600 px preview prints with the label, no cost"): either column may be a render instead
// of a drawing. Its 1600 px preview (a JPEG) is fitted to the column's area, centred, with the render's caption above
// it and the EZD-1111 label ("AI rendering · For illustration; drawings govern") under it. The scale is picked from the
// drawings only; a render column prints no scale.
import PDFDocument from 'pdfkit';
import {
  drawingListBounds,
  splitPrintMarkBand,
  type DrawingList,
  type SheetArea,
  type ViewportScale,
} from '@ezdraft/geometry';
import { viewportScaleFactor, viewportScaleLabel } from '../../../lib/sheets/viewport';
import { printText, textWidth } from './scope-text';
import { drawViewport, fonts, pagePoints, PT_PER_IN, type FontName, type TintOf } from './write-pdf';

export const SCOPE_HEADING = 'SCOPE OF WORK';
export const BEFORE_HEADING = 'BEFORE';
export const AFTER_HEADING = 'AFTER';
// The Before drawing's caption when no version was sent before the picked one: the existing plan (A1.0 "Existing").
export const EXISTING_CAPTION = 'Existing';

// The page, in paper inches (17 x 11), and its layout.
const W = 17;
const H = 11;
const MARGIN = 0.5;
export const BODY_PT = 10;
// One line of scope text: 14 pt.
export const LINE_IN = 14 / 72;
const NAME_BASELINE = 0.8;
const ADDRESS_BASELINE = 1.1;
const VERSION_BASELINE = 1.35;
const SCOPE_HEADING_BASELINE = 1.8;
// The first text baseline on the first page and on a later page, and the lowest text baseline on any page.
const FIRST_TEXT_BASELINE = 2.1;
const LATER_TEXT_BASELINE = MARGIN + 0.3;
const LAST_TEXT_BASELINE = H - MARGIN - 0.2;
// The drawings' band on the first page (under the text) and on a page of their own.
const FIRST_PAGE_DRAWINGS_TOP = 4.5;
const DRAWINGS_PAGE_TOP = MARGIN;
const DRAWINGS_BOTTOM = H - MARGIN;
// The lowest text baseline when the drawings share the first page.
const FIRST_PAGE_SHARED_LAST_BASELINE = FIRST_PAGE_DRAWINGS_TOP - 0.3;
const COLUMN_GAP = 0.5;
// Above each drawing: its heading and its caption.
const LABEL_BAND = 0.55;

// The text width: the page inside its margins.
export const TEXT_WIDTH_IN = W - 2 * MARGIN;

const linesBetween = (first: number, last: number) => Math.floor((last - first) / LINE_IN + 1e-9) + 1;
// How many lines of scope text a page holds: the first page with the drawings under it, the first page alone, a later
// page.
export const FIRST_PAGE_SHARED_LINES = linesBetween(FIRST_TEXT_BASELINE, FIRST_PAGE_SHARED_LAST_BASELINE);
export const FIRST_PAGE_LINES = linesBetween(FIRST_TEXT_BASELINE, LAST_TEXT_BASELINE);
export const LATER_PAGE_LINES = linesBetween(LATER_TEXT_BASELINE, LAST_TEXT_BASELINE);

export type ScopeRegion = { x: number; y: number; width: number; height: number };
export type ScopePage = {
  // The lines of text this page prints, [from, to).
  lines: [number, number];
  // The drawings' band on this page; null when the page holds text only.
  drawings: ScopeRegion | null;
};

const region = (top: number): ScopeRegion => ({
  x: MARGIN,
  y: top,
  width: W - 2 * MARGIN,
  height: DRAWINGS_BOTTOM - top,
});

// The pages for `lineCount` lines of scope text: one page when the text fits above the drawings; else the text on as
// many pages as it needs, then the drawings on a page of their own.
export function scopePages(lineCount: number): ScopePage[] {
  if (lineCount <= FIRST_PAGE_SHARED_LINES) return [{ lines: [0, lineCount], drawings: region(FIRST_PAGE_DRAWINGS_TOP) }];
  const pages: ScopePage[] = [];
  let from = 0;
  let room = FIRST_PAGE_LINES;
  while (from < lineCount) {
    const to = Math.min(lineCount, from + room);
    pages.push({ lines: [from, to], drawings: null });
    from = to;
    room = LATER_PAGE_LINES;
  }
  pages.push({ lines: [lineCount, lineCount], drawings: region(DRAWINGS_PAGE_TOP) });
  return pages;
}

// The scope text as printed lines: each paragraph (and each line break within one) wrapped to `width` by words, a
// word wider than the line broken by characters; a blank line between paragraphs.
export function wrapScopeText(
  paragraphs: readonly string[],
  width: number,
  measure: (text: string) => number,
): string[] {
  const out: string[] = [];
  paragraphs.forEach((para, p) => {
    if (p > 0) out.push('');
    for (const raw of para.split(/\r?\n/)) {
      const words = raw.split(/\s+/).filter((w) => w !== '');
      let line = '';
      for (const word of words) {
        const joined = line === '' ? word : `${line} ${word}`;
        if (measure(joined) <= width) {
          line = joined;
          continue;
        }
        if (line !== '') out.push(line);
        line = '';
        let rest = word;
        while (measure(rest) > width && rest.length > 1) {
          let n = rest.length - 1;
          while (n > 1 && measure(rest.slice(0, n)) > width) n--;
          out.push(rest.slice(0, n));
          rest = rest.slice(n);
        }
        line = rest;
      }
      out.push(line);
    }
  });
  return out;
}

// The scales tried, largest first (assumptions EZD-735 Settled "the largest of 1/4\", 3/16\", 1/8\" = 1'-0\" that fits,
// else NTS").
export const SCOPE_SCALES: readonly ViewportScale[] = ['1/4', '3/16', '1/8'];

// The largest scale at which every drawing (its model width and height, inches) fits the drawing area; else NTS.
export function pickScopeScale(
  drawings: readonly { width: number; height: number }[],
  area: { width: number; height: number },
): ViewportScale {
  for (const scale of SCOPE_SCALES) {
    const f = viewportScaleFactor(scale)!;
    if (drawings.every((d) => d.width * f <= area.width + 1e-9 && d.height * f <= area.height + 1e-9)) return scale;
  }
  return 'nts';
}

// The two drawing columns of a band: each a label strip then the viewport area (print mark strip included).
export function scopeColumns(band: ScopeRegion): { label: ScopeRegion; area: SheetArea }[] {
  const width = (band.width - COLUMN_GAP) / 2;
  return [band.x, band.x + width + COLUMN_GAP].map((x) => ({
    label: { x, y: band.y, width, height: LABEL_BAND },
    area: { x, y: band.y + LABEL_BAND, width, height: band.height - LABEL_BAND },
  }));
}

export type ScopeDrawing = {
  list: DrawingList;
  // What it shows: "Existing", "Version 1", "Rev 0", "Working copy".
  caption: string;
  tintOf?: TintOf;
};

// A render printed in place of a drawing: its 1600 px preview (JPEG bytes) and its caption ("K-01 · Kitchen").
export type ScopeImage = {
  image: Uint8Array;
  caption: string;
  // The words printed under the image (scope-renders SCOPE_RENDER_LABEL).
  label: string;
};

export type ScopeColumn = ScopeDrawing | ScopeImage;

const isImage = (c: ScopeColumn): c is ScopeImage => 'image' in c;

// Under a render: the band its label prints in.
const IMAGE_LABEL_BAND = 0.3;

export type ScopePdfInput = {
  // The document title (the file name without ".pdf").
  title: string;
  projectName: string;
  address: string;
  // "Rev 1 · 2026-11-26".
  versionLine: string;
  // The scope of work, then the revision's description; empty ones are left out by the caller.
  paragraphs: readonly string[];
  before: ScopeColumn;
  after: ScopeColumn;
};

const pt = (inches: number) => inches * PT_PER_IN;
const INK = '#000000';

const size = (list: DrawingList) => {
  const b = drawingListBounds(list);
  return b === null ? { width: 0, height: 0 } : { width: b.maxX - b.minX, height: b.maxY - b.minY };
};

export function writeScopePdf(input: ScopePdfInput): Promise<Uint8Array> {
  const page = pagePoints('11x17');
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

  const text = (s: string, font: FontName, sizePt: number, x: number, y: number) =>
    printText(doc, font, sizePt, s, pt(x), pt(y), INK);
  const lines = wrapScopeText(input.paragraphs, pt(TEXT_WIDTH_IN), (s) => textWidth(doc, 'dm-mono-400', BODY_PT, s));

  scopePages(lines.length).forEach((p, i) => {
    doc.addPage({ size: [page.width, page.height], margin: 0 });
    let baseline = LATER_TEXT_BASELINE;
    if (i === 0) {
      text(input.projectName, 'instrument-sans-600', 18, MARGIN, NAME_BASELINE);
      text(input.address, 'dm-mono-400', 11, MARGIN, ADDRESS_BASELINE);
      text(input.versionLine, 'dm-mono-400', 11, MARGIN, VERSION_BASELINE);
      text(SCOPE_HEADING, 'instrument-sans-600', 12, MARGIN, SCOPE_HEADING_BASELINE);
      baseline = FIRST_TEXT_BASELINE;
    }
    doc.addContent('/EZ_scope_text BMC');
    for (let n = p.lines[0]; n < p.lines[1]; n++) {
      text(lines[n]!, 'dm-mono-400', BODY_PT, MARGIN, baseline);
      baseline += LINE_IN;
    }
    doc.addContent('EMC');
    if (p.drawings === null) return;
    const columns = scopeColumns(p.drawings);
    const drawingArea = splitPrintMarkBand(columns[0]!.area).drawing;
    const drawn = [input.before, input.after].filter((c): c is ScopeDrawing => !isImage(c));
    const scale = pickScopeScale(
      drawn.map((d) => size(d.list)),
      drawingArea,
    );
    const factor = viewportScaleFactor(scale);
    (
      [
        [BEFORE_HEADING, input.before, 'before'],
        [AFTER_HEADING, input.after, 'after'],
      ] as const
    ).forEach(([heading, drawing, tag], c) => {
      const col = columns[c]!;
      text(heading, 'instrument-sans-600', 12, col.label.x, col.label.y + 0.2);
      if (isImage(drawing)) {
        text(drawing.caption, 'dm-mono-400', 9, col.label.x, col.label.y + 0.42);
        const a = col.area;
        doc.addContent(`/EZ_scope_${tag} BMC`);
        doc.image(Buffer.from(drawing.image), pt(a.x), pt(a.y), {
          fit: [pt(a.width), pt(a.height - IMAGE_LABEL_BAND)],
          align: 'center',
          valign: 'top',
        });
        doc.addContent('EMC');
        doc.addContent(`/EZ_scope_${tag}_label BMC`);
        text(drawing.label, 'dm-mono-400', 9, a.x, a.y + a.height - IMAGE_LABEL_BAND / 2);
        doc.addContent('EMC');
        return;
      }
      text(`${drawing.caption} · ${viewportScaleLabel(scale)}`, 'dm-mono-400', 9, col.label.x, col.label.y + 0.42);
      doc.addContent(`/EZ_scope_${tag} BMC`);
      drawViewport(doc, { list: drawing.list, scale: factor, area: col.area }, drawing.tintOf);
      doc.addContent('EMC');
    });
  });
  doc.end();
  return done;
}
