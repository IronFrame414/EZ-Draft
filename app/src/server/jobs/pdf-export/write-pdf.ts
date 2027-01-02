// EZD-715 (08 Exports "Permit set": one vector PDF per set, true scale, 24x36 (ARCH D) or 11x17, one bookmark per
// sheet, blank stamp area, not password-locked, markup allowed, scale bar and check dimension on each sheet; S13
// Validation "Every sheet gets a scale bar and a printed check dimension", "Text and symbols print at fixed paper size
// at any scale"; 02 PDF out; R26 R7 one drawing list feeds the plan, the sheet and the PDF; EZD-028 spike): the PDF
// writer. Pages in, bytes out; no database, no Storage. PDFKit is imported only under app/src/server/jobs/.
//
// Each page is one sheet: the border, the title block column with its blank seal box and department approval stamp
// area (permit sets), the sheet number and title, and each plan viewport's drawing list drawn straight from its items
// at the viewport's scale, centred in its area above the print mark strip, with the scale bar and check dimension (or
// NTS) of packages/geometry drawing/print-marks.ts. The placement, pens, poché and text sizes are the sheet preview's
// (sheet-svg.ts), so the PDF and the screen match. Paper inches x 72 = PDF points; PDFKit's space is top-left, y down,
// as the sheet's paper inches are.
//
// Each drawing is wrapped in a marked-content sequence (/EZ_<part> BMC … EMC, the EZD-028 carry-over) so tests find
// the check dimension without relying on draw order. No encryption is written, so the file opens without a password
// and Bluebeam and Acrobat may mark it up and stamp it.
//
// EZD-718 (09h Revision rules "Changed objects clouded with delta tag automatically"; AC-EZD-718-1): a sheet may carry
// revision clouds (paper inches), drawn over its viewports as the sheet preview draws them: the scalloped outline and
// the delta tag with the revision number (lib/sheets/revision-clouds.ts). viewportObjectRects gives each object's
// paper bounds in a viewport, placed exactly as drawViewport places the drawing.
import type { SheetPlanSymbols } from '../../../lib/sheets/catalog-symbols';
import { readFileSync } from 'node:fs';
import PDFDocument from 'pdfkit';
import {
  SHEET_DIMENSION_PT,
  SHEET_HIDDEN_DASH_IN,
  SHEET_NOTE_PT,
  SHEET_PEN_IN,
  SHEET_REFERENCE_INK,
  SHEET_GRAY_INK,
  sheetDash,
  SHEET_TEXT_MIN_PT,
  REVISION_SCALLOP_PAPER_IN,
  cloudScallops,
  drawingListBounds,
  printMarks,
  splitPrintMarkBand,
  titleBlockItems,
  titleBlockScale,
  type DrawingItem,
  type DrawingLayer,
  type DrawingList,
  type LineWeightRole,
  type PrintMarks,
  type SheetArea,
  type SheetSize,
  type TitleBlockItem,
  type TitleBlockValues,
} from '@ezdraft/geometry';
import type { Point } from '@ezdraft/geometry';
import { paperInches, sheetFrame } from '../../../lib/sheets/sheet-set';
import { deltaTriangle, type PaperRect, type SheetCloud } from '../../../lib/sheets/revision-clouds';
import { ntsScale } from '../../../workers/sheet-job';
import { VIEW3D_INK, VIEW3D_PEN_IN, type SheetLine } from '../../../lib/sheets/viewport-3d';
import { printText, textWidth } from './scope-text';
import { drawCover, drawSymbolKey, type PdfCover, type PdfSymbolKey } from './cover-pdf';
import { drawSheetNotes, type PdfSheetNotes } from './sheet-notes-pdf';

export const PT_PER_IN = 72;

// The PDF page of a set size in points, landscape: 24x36 is 2592 x 1728 pt, 11x17 is 1224 x 792 pt, letter
// (EZD-3088b) 792 x 612 pt
// (vault/build/assumptions/EZD-715.md).
export function pagePoints(size: SheetSize): { width: number; height: number } {
  const { width, height } = paperInches(size);
  return { width: width * PT_PER_IN, height: height * PT_PER_IN };
}

export type PdfViewport = {
  list: DrawingList;
  // Paper inches per model inch; null is not to scale (fitted to the area and stamped NTS).
  scale: number | null;
  // The viewport's whole area in paper inches (y down), the print mark strip included.
  area: SheetArea;
  // EZD-707: false for a table (the cabinet schedule): drawn in its whole area with no scale bar or check dimension.
  marks?: false;
  // EZD-718: objects removed by the revision, drawn as they were; never printed, only placed (as `list` places its own
  // items) so their revision clouds stand where they were.
  removed?: DrawingList;
};

export type PdfSheet = {
  number: string;
  title: string;
  // The title block's scale text ("1/4\" = 1'-0\"", "AS NOTED").
  scaleLabel: string;
  // The seal box and department approval stamp area (permit sets only, S13 Decisions 5, 10).
  stampAreas: boolean;
  // EZD-727 (S15c Stamp box size and position): the submittal profile's stamp box in paper inches when it is not the
  // default 3" x 3" bottom right; drawn there instead of in the title block. Absent or null: the title block's.
  stampBox?: SheetArea | null;
  viewports: readonly PdfViewport[];
  // EZD-718: the revision's clouds on this sheet; none when absent.
  clouds?: readonly SheetCloud[];
  // EZD-1119: images placed on the sheet (R1.0's renders); none when absent.
  images?: readonly PdfImage[];
  // EZD-3096 (AC-EZD-3096-1): the sheet's 3D line drawings, each its saved view's hidden-line segments fitted to its
  // viewport's column (paper inches, y down; pdf-export/sheet-3d-lines.ts); stroked as vector paths, never an image.
  views3d?: readonly PdfView3d[];
  // EZD-2109 (AC-EZD-2109-1 to -4): the title block's values, as the Sheets preview builds them
  // (lib/title-block/sheet-title-block.ts sheetTitleBlockValues), and the company logo's bytes (PNG or JPEG; null with
  // no logo). Absent, the block prints the number, title, scale and stamp areas above with every other value blank.
  titleBlock?: PdfTitleBlock;
  // EZD-2110 (AC-EZD-2110-1 to -3): A0.0's blocks (project block, scope of work, sheet index, notes, work-area plan) as
  // the Sheets preview lays them out (lazy/sheets-screen/cover-sheet.ts coverLayout), and the sheet's symbol key with its
  // place (the notes column), when the set puts one on this sheet (sheet-key.ts sheetSymbolKey). Absent, neither prints.
  // (pdf-export/cover-print.ts withCoverSheet).
  cover?: PdfCover;
  symbolKey?: PdfSymbolKey;
  // EZD-2244: the plan symbols of the catalog items the model links, as the page's plan drawings were drawn with them
  // (set-pages.ts); its symbol key counts what they printed. Absent: none. Not printed itself.
  planSymbols?: SheetPlanSymbols;
  // EZD-2111 (AC-EZD-2111-1 to -4): the text, keynotes and callouts placed on the sheet with the sheet rail and its
  // KEYNOTES box, as the Sheets preview draws them (pdf-export/sheet-notes-pdf.ts); absent, the sheet has none.
  notes?: PdfSheetNotes;
};

export type PdfView3d = { savedView: string; lines: readonly SheetLine[] };

export type PdfTitleBlock = { values: TitleBlockValues; logo: Uint8Array | null };

// EZD-1119 (assumptions EZD-1119 Settled "The drawing list has no image item"): an image's bytes (JPEG or PNG) and its
// box in paper inches (y down); it is fitted inside the box keeping its proportions and centred.
export type PdfImage = { id: string; box: SheetArea; bytes: Uint8Array };

export type PdfInput = {
  size: SheetSize;
  // The document title (the file name without ".pdf").
  title: string;
  sheets: readonly PdfSheet[];
  // One bookmark per sheet (S15c Bookmarks, on by default).
  bookmarks: boolean;
  // EZD-727 (S15c Bookmarks / TOC sheet; 08 Fort Lauderdale "multi-page PDFs need TOC and bookmarks"): a first page
  // listing the file's sheets, written when the file holds more than one sheet. `title` is its heading.
  toc?: { title: string } | null;
};

// The two drawing fonts, the faces the geometry package measures text with (EZD-238 font table), read from the
// committed files (EZD-010c: woff2 files live only in app/src/styles/fonts/) and embedded as subsets.
const FONT_FILES = {
  'dm-mono-400': new URL('../../../styles/fonts/dm-mono-latin-400-normal.woff2', import.meta.url),
  'instrument-sans-600': new URL('../../../styles/fonts/instrument-sans-latin-600-normal.woff2', import.meta.url),
} as const;
export type FontName = keyof typeof FONT_FILES;

let fontCache: Record<FontName, Buffer> | null = null;
// EZD-2032: also read by the client sheet images (glyph outlines).
export function fonts(): Record<FontName, Buffer> {
  fontCache ??= {
    'dm-mono-400': readFileSync(FONT_FILES['dm-mono-400']),
    'instrument-sans-600': readFileSync(FONT_FILES['instrument-sans-600']),
  };
  return fontCache;
}

const INK = '#000000';
const PAPER = '#ffffff';
const POCHE = '#c8c8c8';
// As the sheet preview: what is removed is drawn dashed with no poché (EZD-703).
const FILLED: ReadonlySet<DrawingLayer> = new Set(['existing', 'new']);
export const FRAME_PEN_IN = 0.35 / 25.4;
const BOX_PEN_IN = 0.18 / 25.4;
// EZD-718: a revision cloud's pen, the sheet preview's .noteCloud stroke (0.015").
const CLOUD_PEN_IN = 0.015;
const EXTENSION_IN = 0.1;
const TICK_HALF_IN = ((4 / 7) * SHEET_DIMENSION_PT) / 72;

// EZD-2032: the drawing calls a sheet page makes. PDFKit's document has them; the client sheet images draw the same
// page through an SVG document with the same calls (client-sheet-images/svg-doc.ts), so the image matches the PDF.
type TextOptions = {
  lineBreak?: boolean;
  baseline?: 'alphabetic' | 'middle' | 'bottom';
  characterSpacing?: number;
  features?: readonly string[];
};
export interface SheetDoc {
  font(name: FontName): this;
  fontSize(size: number): this;
  widthOfString(text: string, options?: TextOptions): number;
  text(text: string, x: number, y: number, options?: TextOptions): this;
  addContent(data: string): this;
  save(): this;
  restore(): this;
  rotate(angle: number, options?: { origin?: [number, number] }): this;
  lineWidth(w: number): this;
  lineCap(c: 'round'): this;
  dash(length: number | number[], options?: { space?: number }): this;
  undash(): this;
  moveTo(x: number, y: number): this;
  lineTo(x: number, y: number): this;
  bezierCurveTo(c1x: number, c1y: number, c2x: number, c2y: number, x: number, y: number): this;
  closePath(): this;
  rect(x: number, y: number, w: number, h: number): this;
  stroke(color?: string): this;
  fill(color?: string): this;
  fillAndStroke(fill?: string, stroke?: string): this;
  fillColor(color: string): this;
  strokeColor(color: string): this;
  // EZD-1119: an image fitted in a box (PDFKit's image with fit and centring).
  image(
    src: Buffer,
    x: number,
    y: number,
    options: { fit: [number, number]; align: 'center'; valign: 'center' },
  ): this;
}
type Doc = SheetDoc;
type Xy = [number, number];

const pt = (inches: number) => inches * PT_PER_IN;
// No line breaking, and no OpenType substitutions: DM Mono's contextual alternates swap the prime and quote glyphs
// for ones with no Unicode mapping, so the printed 4'-0" would not read back or search as text.
const TEXT = { lineBreak: false, features: [] as string[] } as const;

// EZD-815: also the detail PDF's (detail-pdf.ts), so its check dimension carries the same tags.
export function tagged(doc: SheetDoc, tag: string, draw: () => void): void {
  doc.addContent(`/EZ_${tag.replace(/-/g, '_')} BMC`);
  draw();
  doc.addContent('EMC');
}

// EZD-735: a colour (and dashing) laid over one item of a drawing, as the Scope PDF's After drawing marks what is
// removed (red dashed) and what is new or changed. Absent, items print in black as on every sheet.
export type ItemTint = { color: string; dashed: boolean };
export type TintOf = (item: DrawingItem) => ItemTint | null;

function pen(doc: Doc, role: LineWeightRole, layer?: DrawingLayer, tint?: ItemTint | null, gray?: 'gray'): void {
  // EZD-912: the architect reference copy in a detail prints light gray. EZD-3074: a visible layer that is not dark
  // on its sheet prints in the gray pen.
  const ink = gray === 'gray' ? SHEET_GRAY_INK : layer === 'reference' ? SHEET_REFERENCE_INK : INK;
  doc.lineWidth(pt(SHEET_PEN_IN[role])).lineCap('round').strokeColor(tint?.color ?? ink);
  // EZD-804: the role's dash pattern (hidden, center; demo as hidden); a tinted removed item dashes as hidden.
  const pattern = tint?.dashed ? SHEET_HIDDEN_DASH_IN : sheetDash(role, layer);
  if (pattern !== null) doc.dash(pattern.map(pt));
  else doc.undash();
}

// Text centred on `at` (points); `baseline` as the sheet preview: dimensions sit on the point, other text is centred.
function centredText(
  doc: Doc,
  text: string,
  at: Xy,
  o: {
    font: FontName;
    sizePt: number;
    baseline: 'middle' | 'bottom';
    spacingPt?: number;
    rotationDeg?: number;
    color?: string;
  },
): void {
  doc.font(o.font).fontSize(o.sizePt).fillColor(o.color ?? INK);
  const opts = { ...TEXT, baseline: o.baseline, characterSpacing: o.spacingPt ?? 0 } as const;
  const w = doc.widthOfString(text, opts);
  const rotate = (o.rotationDeg ?? 0) !== 0;
  if (rotate) doc.save().rotate(-(o.rotationDeg ?? 0), { origin: at });
  doc.text(text, at[0] - w / 2, at[1], opts);
  if (rotate) doc.restore();
}

function drawList(doc: Doc, list: DrawingList, scale: number, area: SheetArea, tintOf?: TintOf): void {
  const b = drawingListBounds(list);
  if (b === null) return;
  // As sheetSvg: the drawing's centre goes to the area's centre; model y up becomes paper y down.
  const mx = (b.minX + b.maxX) / 2;
  const my = (b.minY + b.maxY) / 2;
  const cx = area.x + area.width / 2;
  const cy = area.y + area.height / 2;
  const P = (p: Point): Xy => [pt(cx + (p.x - mx) * scale), pt(cy - (p.y - my) * scale)];

  for (const item of list.items) {
    tagged(doc, item.layer, () => drawItem(doc, item, P, tintOf?.(item) ?? null));
  }
}

function drawItem(doc: Doc, item: DrawingItem, P: (p: Point) => Xy, tint: ItemTint | null): void {
  switch (item.kind) {
    case 'line':
      pen(doc, item.role, item.layer, tint, item.pen);
      doc.moveTo(...P(item.from)).lineTo(...P(item.to)).stroke();
      return;
    case 'arc':
      pen(doc, item.role, item.layer, tint, item.pen);
      drawArc(doc, item, P);
      doc.stroke();
      return;
    case 'fill': {
      // A dashed (removed) item is drawn as an outline only, with no poché, as demo is.
      if (!FILLED.has(item.layer) || item.points.length < 3 || tint?.dashed) return;
      const [first, ...rest] = item.points;
      doc.moveTo(...P(first!));
      for (const p of rest) doc.lineTo(...P(p));
      doc.closePath().fill(POCHE);
      return;
    }
    case 'hatch':
      if (item.segments.length === 0) return;
      pen(doc, item.role, item.layer, tint, item.pen);
      for (const s of item.segments) doc.moveTo(...P(s.from)).lineTo(...P(s.to));
      doc.stroke();
      return;
    case 'text':
      // Text keeps its printed size at any scale, never under 3/32".
      centredText(doc, item.text, P(item.at), {
        font: item.font,
        sizePt: Math.max(item.sizePt, SHEET_TEXT_MIN_PT),
        baseline: item.layer === 'dimensions' ? 'bottom' : 'middle',
        spacingPt: item.font === 'instrument-sans-600' ? item.letterSpacingPt : 0,
        rotationDeg: item.rotationDeg,
        // EZD-912: the architect reference copy's text prints light gray.
        // EZD-3074: and a gray-pen item's text prints in the gray pen.
        color:
          tint?.color ??
          (item.pen === 'gray' ? SHEET_GRAY_INK : item.layer === 'reference' ? SHEET_REFERENCE_INK : undefined),
      });
      return;
  }
}

// A counter-clockwise model arc as cubic Béziers of at most 90° each, computed in model space and mapped point by
// point (EZD-028 spike).
function drawArc(doc: Doc, arc: Extract<DrawingItem, { kind: 'arc' }>, P: (p: Point) => Xy): void {
  const rad = (deg: number) => (deg * Math.PI) / 180;
  let sweep = arc.endAngle - arc.startAngle;
  while (sweep <= 0) sweep += 360;
  const parts = Math.max(1, Math.ceil(sweep / 90 - 1e-9));
  const step = sweep / parts;
  const at = (deg: number): Point => ({
    x: arc.center.x + arc.radius * Math.cos(rad(deg)),
    y: arc.center.y + arc.radius * Math.sin(rad(deg)),
  });
  doc.moveTo(...P(at(arc.startAngle)));
  for (let i = 0; i < parts; i++) {
    const a0 = arc.startAngle + i * step;
    const a1 = a0 + step;
    const h = (4 / 3) * Math.tan(rad(step) / 4) * arc.radius;
    const p0 = at(a0);
    const p3 = at(a1);
    const c1 = { x: p0.x - h * Math.sin(rad(a0)), y: p0.y + h * Math.cos(rad(a0)) };
    const c2 = { x: p3.x + h * Math.sin(rad(a1)), y: p3.y - h * Math.cos(rad(a1)) };
    doc.bezierCurveTo(...P(c1), ...P(c2), ...P(p3));
  }
}

const paper = (p: { x: number; y: number }): Xy => [pt(p.x), pt(p.y)];

function drawPrintMarks(doc: Doc, marks: PrintMarks): void {
  if (marks.kind === 'nts') {
    tagged(doc, 'nts', () => {
      doc.font('dm-mono-400').fontSize(SHEET_DIMENSION_PT).fillColor(INK);
      doc.text(marks.label, pt(marks.labelAt.x), pt(marks.labelAt.y), { ...TEXT, baseline: 'middle' });
    });
    return;
  }
  tagged(doc, 'scale-bar', () => {
    doc.lineWidth(pt(SHEET_PEN_IN.dimension)).undash();
    for (const s of marks.scaleBar.segments) {
      doc.rect(pt(s.x), pt(s.y), pt(s.width), pt(s.height)).fillAndStroke(s.filled ? INK : PAPER, INK);
    }
    for (const l of marks.scaleBar.labels)
      centredText(doc, l.text, paper(l.at), { font: 'dm-mono-400', sizePt: SHEET_NOTE_PT, baseline: 'middle' });
  });
  const c = marks.check;
  tagged(doc, 'check-dimension', () => {
    doc.lineWidth(pt(SHEET_PEN_IN.dimension)).lineCap('round').undash().strokeColor(INK);
    doc.moveTo(...paper(c.from)).lineTo(...paper(c.to)).stroke();
  });
  tagged(doc, 'check-dimension-ends', () => {
    for (const end of [c.from, c.to]) {
      doc.moveTo(pt(end.x), pt(end.y - EXTENSION_IN)).lineTo(pt(end.x), pt(end.y + EXTENSION_IN));
      const d = TICK_HALF_IN * Math.SQRT1_2;
      doc.moveTo(pt(end.x - d), pt(end.y + d)).lineTo(pt(end.x + d), pt(end.y - d));
    }
    doc.stroke();
  });
  tagged(doc, 'check-dimension-label', () =>
    centredText(doc, c.label, paper(c.labelAt), { font: 'dm-mono-400', sizePt: SHEET_DIMENSION_PT, baseline: 'bottom' }),
  );
  tagged(doc, 'check-dimension-caption', () =>
    centredText(doc, c.caption, paper(c.captionAt), { font: 'dm-mono-400', sizePt: SHEET_NOTE_PT, baseline: 'middle' }),
  );
}

// The title block of a sheet with no values given: its number, title, scale and stamp areas, every other value blank.
function blankTitleBlock(sheet: PdfSheet): TitleBlockValues {
  return {
    company: null,
    projectName: '',
    address: '',
    codeEdition: '',
    scopeOfWork: '',
    owner: '',
    parcel: '',
    revisions: [],
    stampAreas: sheet.stampAreas,
    drawn: '',
    checked: '',
    date: '',
    scale: sheet.scaleLabel,
    sheetTitle: sheet.title,
    sheetNumber: sheet.number,
    revision: '',
    sheetOf: '',
  };
}

// EZD-2109: each title block value is tagged by its field (/EZ_tb_project, /EZ_tb_revision_no ...); the sheet's title,
// number and scale keep their EZD-715 tags.
const FIELD_TAGS: Readonly<Record<string, string>> = {
  sheet_title: 'sheet-title',
  sheet_number: 'sheet-number',
  scale: 'sheet-scale',
};
const fieldTag = (field: string | undefined): string =>
  field === undefined ? 'tb-label' : (FIELD_TAGS[field] ?? `tb-${field}`);

// The block holds typed text (company, address, scope of work, owner), so it is printed as the Scope PDF prints typed
// text (scope-text.ts): a character the embedded font cannot subset (DM Mono's middle dot in "FBC 9th ed. · NEC
// 2023") is drawn as its glyph outline in place.
function drawTitleBlockText(doc: Doc, it: Extract<TitleBlockItem, { kind: 'text' }>): void {
  if (it.text === '') return;
  const font: FontName = it.family === 'sans' ? 'instrument-sans-600' : 'dm-mono-400';
  const size = pt(it.size);
  const w = it.anchor === 'start' ? 0 : textWidth(doc, font, size, it.text);
  const x = pt(it.x) - (it.anchor === 'middle' ? w / 2 : it.anchor === 'end' ? w : 0);
  tagged(doc, fieldTag(it.field), () => printText(doc, font, size, it.text, x, pt(it.y), it.fill));
}

// The border and the title block (EZD-2109: the Sheets preview's block, packages/geometry drawing/title-block.ts
// titleBlockItems): company, project, revisions table, the blank seal box and stamp area (permit sets), drawn,
// checked, date, scale, sheet title, number, revision and sheet x of y.
function drawFrame(doc: Doc, size: SheetSize, sheet: PdfSheet): void {
  const { width, height } = paperInches(size);
  const { margin, titleBlock } = sheetFrame(size);
  const column = { x: width - margin - titleBlock, y: margin, width: titleBlock, height: height - 2 * margin };
  const values = sheet.titleBlock?.values ?? blankTitleBlock(sheet);
  const items = titleBlockItems({ ...values, stampAreas: sheet.stampAreas }, column);
  tagged(doc, 'frame', () => {
    doc.lineWidth(pt(FRAME_PEN_IN)).undash().strokeColor(INK);
    doc.rect(pt(margin), pt(margin), pt(width - 2 * margin), pt(height - 2 * margin)).stroke();
    doc.rect(pt(column.x), pt(column.y), pt(column.width), pt(column.height)).stroke();
  });
  // EZD-727: the profile's stamp box, when not the default, replaces the title block's stamp area (and its label).
  const custom = sheet.stampAreas && sheet.stampBox != null ? sheet.stampBox : null;
  if (custom !== null)
    tagged(doc, 'stamp', () => {
      const k = titleBlockScale(column);
      doc.lineWidth(pt(BOX_PEN_IN)).dash(pt(0.06 * k), { space: pt(0.04 * k) });
      doc.rect(pt(custom.x), pt(custom.y), pt(custom.width), pt(custom.height)).stroke();
      doc.undash();
    });
  const lines = items.filter((it) => it.kind === 'line');
  tagged(doc, 'tb-rules', () => {
    for (const l of lines) {
      doc.lineWidth(pt(l.width)).undash().strokeColor(INK);
      doc.moveTo(pt(l.x1), pt(l.y1)).lineTo(pt(l.x2), pt(l.y2)).stroke();
    }
  });
  for (const it of items) {
    if (it.kind === 'rect') {
      // The column outline is the frame's.
      if (it.part === 'column' || (it.part === 'stamp' && custom !== null)) continue;
      tagged(doc, it.part, () => {
        doc.lineWidth(pt(it.pen));
        if (it.dash === null) doc.undash();
        else doc.dash(pt(it.dash[0]), { space: pt(it.dash[1]) });
        doc.rect(pt(it.x), pt(it.y), pt(it.width), pt(it.height)).stroke(INK);
        doc.undash();
      });
    } else if (it.kind === 'text') {
      if (it.part === 'stamp-label' && custom !== null) continue;
      drawTitleBlockText(doc, it);
    } else if (it.kind === 'image') {
      const logo = sheet.titleBlock?.logo ?? null;
      if (logo === null) continue;
      tagged(doc, 'tb-logo', () => {
        doc.image(Buffer.from(logo), pt(it.x), pt(it.y), {
          fit: [pt(it.width), pt(it.height)],
          align: 'center',
          valign: 'center',
        });
      });
    }
  }
}

// One sheet page: the frame and title block, then each viewport with its print marks, then the cover's blocks and the
// symbol key (EZD-2110), then the sheet rail's notes (EZD-2111). EZD-2032: shared with the client
// sheet images.
export function drawSheet(doc: SheetDoc, size: SheetSize, sheet: PdfSheet): void {
  drawFrame(doc, size, sheet);
  for (const vp of sheet.viewports) drawViewport(doc, vp);
  // EZD-3096: each 3D line drawing in the dark pen, as the preview draws it (SheetsCanvas.tsx).
  for (const v of sheet.views3d ?? []) drawView3d(doc, v);
  // EZD-2110: drawn over the drawings, as the preview layers them.
  if (sheet.cover !== undefined) drawCover(doc, sheet.cover);
  if (sheet.symbolKey !== undefined) drawSymbolKey(doc, sheet.symbolKey);
  for (const image of sheet.images ?? [])
    tagged(doc, `image-${image.id}`, () => {
      const b = image.box;
      doc.image(Buffer.from(image.bytes), pt(b.x), pt(b.y), {
        fit: [pt(b.width), pt(b.height)],
        align: 'center',
        valign: 'center',
      });
    });
  // EZD-2111: the sheet rail's notes and the KEYNOTES box, over the drawings as the preview layers them.
  if (sheet.notes !== undefined) drawSheetNotes(doc, sheet.notes);
  if (sheet.clouds !== undefined && sheet.clouds.length > 0) drawClouds(doc, sheet.clouds);
}

// EZD-3096: one 3D line drawing's segments as one stroked path, tagged with its saved view.
function drawView3d(doc: SheetDoc, v: PdfView3d): void {
  if (v.lines.length === 0) return;
  tagged(doc, `view3d-${v.savedView}`, () => {
    doc.lineWidth(pt(VIEW3D_PEN_IN)).lineCap('round').undash().strokeColor(VIEW3D_INK);
    for (const l of v.lines) doc.moveTo(pt(l.x1), pt(l.y1)).lineTo(pt(l.x2), pt(l.y2));
    doc.stroke();
  });
}

// EZD-718: the drawing's placement in a viewport, as drawViewport places it: the paper point of a model point.
// EZD-913: exported so the DXF export places each sheet's drawings exactly as the PDF does.
export function placement(vp: PdfViewport): ((p: Point) => Point) | null {
  const b = drawingListBounds(vp.list);
  if (b === null) return null;
  let scale: number;
  let area: SheetArea;
  if (vp.marks === false) {
    scale = vp.scale ?? 1;
    area = vp.area;
  } else {
    area = splitPrintMarkBand(vp.area).drawing;
    scale = vp.scale ?? ntsScale(vp.list, area);
  }
  const mx = (b.minX + b.maxX) / 2;
  const my = (b.minY + b.maxY) / 2;
  const cx = area.x + area.width / 2;
  const cy = area.y + area.height / 2;
  return (p) => ({ x: cx + (p.x - mx) * scale, y: cy - (p.y - my) * scale });
}

function modelPoints(item: DrawingItem): Point[] {
  switch (item.kind) {
    case 'line':
      return [item.from, item.to];
    case 'arc':
      return [
        { x: item.center.x - item.radius, y: item.center.y - item.radius },
        { x: item.center.x + item.radius, y: item.center.y + item.radius },
      ];
    case 'fill':
      return item.points;
    case 'hatch':
      return item.boundary;
    case 'text':
      return [item.at];
  }
}

// EZD-718: each object's paper bounds in one viewport (ids lower case), the removed objects' where they were.
export function viewportObjectRects(vp: PdfViewport): Map<string, PaperRect> {
  const out = new Map<string, PaperRect>();
  const P = placement(vp);
  if (P === null) return out;
  for (const item of [...vp.list.items, ...(vp.removed?.items ?? [])]) {
    const id = item.objectId.toLowerCase();
    for (const m of modelPoints(item)) {
      const p = P(m);
      const r = out.get(id);
      out.set(
        id,
        r === undefined
          ? { x0: p.x, y0: p.y, x1: p.x, y1: p.y }
          : { x0: Math.min(r.x0, p.x), y0: Math.min(r.y0, p.y), x1: Math.max(r.x1, p.x), y1: Math.max(r.y1, p.y) },
      );
    }
  }
  return out;
}

function drawClouds(doc: SheetDoc, clouds: readonly SheetCloud[]): void {
  tagged(doc, 'revision-clouds', () => {
    doc.lineWidth(pt(CLOUD_PEN_IN)).undash().strokeColor(INK);
    for (const c of clouds) {
      // Each scallop as cubic Béziers of at most 90° (the sheet preview's arcs, lib/sheets/revision-clouds.ts).
      for (const sc of cloudScallops(c.boundary, REVISION_SCALLOP_PAPER_IN)) {
        const at = (deg: number): Xy => {
          const a = (deg * Math.PI) / 180;
          return [pt(sc.center.x + sc.radius * Math.cos(a)), pt(sc.center.y + sc.radius * Math.sin(a))];
        };
        const sweep = sc.endAngle - sc.startAngle;
        const n = Math.max(1, Math.ceil(Math.abs(sweep) / 90));
        const step = sweep / n;
        const h = (4 / 3) * Math.tan((step * Math.PI) / 180 / 4) * pt(sc.radius);
        doc.moveTo(...at(sc.startAngle));
        for (let i = 0; i < n; i++) {
          const a0 = sc.startAngle + i * step;
          const a1 = a0 + step;
          const [x0, y0] = at(a0);
          const [x1, y1] = at(a1);
          const r0 = (a0 * Math.PI) / 180;
          const r1 = (a1 * Math.PI) / 180;
          doc.bezierCurveTo(
            x0 - h * Math.sin(r0),
            y0 + h * Math.cos(r0),
            x1 + h * Math.sin(r1),
            y1 - h * Math.cos(r1),
            x1,
            y1,
          );
        }
      }
      doc.stroke();
      if (c.rev === null) continue;
      const [a, b, d] = deltaTriangle(c.tag);
      doc.moveTo(pt(a.x), pt(a.y)).lineTo(pt(b.x), pt(b.y)).lineTo(pt(d.x), pt(d.y)).closePath().fillAndStroke('#ffffff', INK);
      centredText(doc, String(c.rev), [pt(c.tag.x), pt(c.tag.y + 0.03)], {
        font: 'dm-mono-400',
        sizePt: SHEET_NOTE_PT,
        baseline: 'middle',
      });
    }
  });
}

// One viewport: its drawing list at its scale above its print marks (none for a table). EZD-735: shared with the Scope
// PDF, whose After drawing passes `tintOf`.
export function drawViewport(doc: SheetDoc, vp: PdfViewport, tintOf?: TintOf): void {
  if (vp.list.items.length === 0) return;
  if (vp.marks === false) {
    drawList(doc, vp.list, vp.scale ?? 1, vp.area, tintOf);
    return;
  }
  const { drawing } = splitPrintMarkBand(vp.area);
  drawList(doc, vp.list, vp.scale ?? ntsScale(vp.list, drawing), drawing, tintOf);
  drawPrintMarks(doc, printMarks(vp.scale, vp.area));
}

// EZD-727: the sheet index page: the border, the heading, and one line per sheet (number and title) in file order.
const TOC_HEADING_PT = 24;
const TOC_LINE_PT = 14;
function drawToc(doc: Doc, size: SheetSize, title: string, sheets: readonly PdfSheet[]): void {
  const { width, height } = paperInches(size);
  const { margin } = sheetFrame(size);
  tagged(doc, 'frame', () => {
    doc.lineWidth(pt(FRAME_PEN_IN)).undash().strokeColor(INK);
    doc.rect(pt(margin), pt(margin), pt(width - 2 * margin), pt(height - 2 * margin)).stroke();
  });
  const x = pt(margin + 1);
  let y = pt(margin + 1) + TOC_HEADING_PT;
  tagged(doc, 'toc-title', () => {
    doc.font('instrument-sans-600').fontSize(TOC_HEADING_PT).fillColor(INK);
    doc.text(title.toUpperCase(), x, y, { ...TEXT, baseline: 'alphabetic' });
  });
  y += TOC_HEADING_PT;
  tagged(doc, 'toc-sheets', () => {
    doc.font('dm-mono-400').fontSize(TOC_LINE_PT).fillColor(INK);
    for (const s of sheets) {
      y += TOC_LINE_PT * 1.6;
      doc.text(s.number, x, y, { ...TEXT, baseline: 'alphabetic' });
      doc.text(s.title, x + 6 * TOC_LINE_PT, y, { ...TEXT, baseline: 'alphabetic' });
    }
  });
}

export function writePdf(input: PdfInput): Promise<Uint8Array> {
  const page = pagePoints(input.size);
  // `font: null` keeps PDFKit from writing its default Helvetica (EZD-028 Risks: Default font); no password options,
  // so the file is not encrypted.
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

  if (input.toc && input.sheets.length > 1) {
    doc.addPage({ size: [page.width, page.height], margin: 0 });
    if (input.bookmarks) doc.outline.addItem(input.toc.title);
    drawToc(doc, input.size, input.toc.title, input.sheets);
  }
  for (const sheet of input.sheets) {
    doc.addPage({ size: [page.width, page.height], margin: 0 });
    if (input.bookmarks) doc.outline.addItem(`${sheet.number} ${sheet.title}`);
    drawSheet(doc, input.size, sheet);
  }
  doc.end();
  return done;
}
