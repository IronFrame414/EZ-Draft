// EZD-810 (S10 Place on sheet, Callout bubble, Sheet select; S10 Decision 11 "3 / A5.0"; 09h "details true scale or
// NTS", "Text prints at fixed paper sizes"; vault/build/assumptions/EZD-810.md Settled "Placement; Sheet select",
// "Check dimension on a detail", "Creates the callout"; AC-EZD-810-1): a detail placed on a sheet. Pure; no DOM.
// Shared by the print preview (editor/details), the sheet job (workers/sheet-job.ts) and the objects route (the
// detail.placed event), so the preview, the sheet and the PDF draw one thing (R7).
// - A placed detail is a block, paper inches, y down: its drawing at its scale (NTS: fitted to a quarter of the
//   drawing area) with the Keynotes and Steps blocks beside it, and under them the title bubble ("{n}" over
//   "{sheet}", the title in capitals, "SCALE: {scale}") and, on a true scale, the check dimension with a scale bar of
//   the same length beside it.
// - Placing puts the block in the sheet's next free spot, left to right then top to bottom, clear of the details
//   already there; one that does not fit starts the next sheet of the series (A5.1, A5.2 ...).
import {
  DETAIL_SCALE_IN_PER_FT,
  DRAWING_FONTS,
  detailAnnotationItems,
  detailHatchItems,
  detailPaperPerModelIn,
  detailModelLayers,
  detailReferenceItems,
  detailShapeItems,
  drawingListBounds,
  measureTextPt,
  sheetSvg,
  type AnnotationScale,
  type DetailData,
  type DetailScale,
  type DrawingItem,
  type DrawingList,
  type Point,
  type SheetArea,
  type SheetSize,
} from '@ezdraft/geometry';
import { sheetDrawingArea } from './sheet-set';
import { DETAILS_SHEET } from './detail-series';

export { DETAILS_SHEET };

// Block parts in paper inches (vault/build/assumptions/EZD-810.md Open "Placed detail block").
export const DETAIL_GAP_IN = 1 / 2;
export const DETAIL_INNER_GAP_IN = 1 / 4;
export const BUBBLE_DIAMETER_IN = 1 / 2;
export const CHECK_ROW_IN = 1 / 2;
export const NOTES_COLUMN_IN = 3;
export const NOTE_ROW_IN = 3 / 16;
// 09h: notes at 3/32", labels one size up at 1/8".
export const NOTE_PT = (3 / 32) * 72;
export const LABEL_PT = (1 / 8) * 72;
// An empty drawing still takes this much room, so its bubble has a place.
const MIN_DRAWING_IN = 1;
// The scale bar's height and its tick count.
const BAR_IN = 1 / 16;
const BAR_STEPS = 4;
// The paper-space items' object id (the bubble, the blocks and the check row are not model objects).
export const DETAIL_SHEET_ITEM = 'detail-sheet';

const MONO = DRAWING_FONTS['dm-mono-400'];
const SANS = DRAWING_FONTS['instrument-sans-600'];
const widthIn = (font: 'dm-mono-400' | 'instrument-sans-600', text: string, pt: number) =>
  measureTextPt(font === 'dm-mono-400' ? MONO : SANS, text, pt) / 72;

/**
 * Settled "Check dimension on a detail": the label keeps the line at most 3" on paper. 3/4" → 4'-0"; 1" → 2'-0";
 * 1 1/2" → 1'-0"; 3" → 1'-0"; 6" → 0'-6"; full size → 0'-3"; NTS gets none.
 */
const CHECK: Readonly<Record<Exclude<DetailScale, 'nts'>, { label: string; modelIn: number }>> = {
  '3/4': { label: `4'-0"`, modelIn: 48 },
  '1': { label: `2'-0"`, modelIn: 24 },
  '1-1/2': { label: `1'-0"`, modelIn: 12 },
  '3': { label: `1'-0"`, modelIn: 12 },
  '6': { label: `0'-6"`, modelIn: 6 },
  full: { label: `0'-3"`, modelIn: 3 },
};

export type CheckDimension = { label: string; modelIn: number; paperIn: number };

/** The detail's check dimension: its label, its real length and its length on paper; null for NTS. */
export function detailCheckDimension(scale: DetailScale): CheckDimension | null {
  if (scale === 'nts') return null;
  const c = CHECK[scale];
  return { ...c, paperIn: c.modelIn * detailPaperPerModelIn(DETAIL_SCALE_IN_PER_FT[scale]) };
}

/** The printed scale (S13 board form `1 1/2" = 1'-0"`); full size and NTS read as words. English only (S13 Decision 7). */
export function detailScaleLabel(scale: DetailScale): string {
  if (scale === 'nts') return 'NTS';
  if (scale === 'full') return 'FULL SIZE';
  return `${scale.replace('-', ' ')}" = 1'-0"`;
}

/** S10 Decision 11: the canonical callout "3 / A5.0": the number and the sheet the detail is placed on. */
export function detailCalloutLabel(d: Pick<DetailData, 'number' | 'sheet' | 'placement'>): string {
  return `${d.number} / ${d.placement?.sheet ?? d.sheet}`;
}

/** On paper, an annotation's printed point is a point (as SHEET_ANNOTATION_SCALE does for plans). */
export function detailSheetAnnotationScale(scale: DetailScale): AnnotationScale {
  return { paperPtPerIn: 72, modelInPerPt: 12 / (72 * DETAIL_SCALE_IN_PER_FT[scale]) };
}

/** What prints of the detail: its hatches, shapes and annotations on its shown layers, in real inches. */
export function detailPrintList(d: DetailData): DrawingList {
  const shown = new Set(d.layers.filter((l) => l.visible).map((l) => l.id));
  const s = DETAIL_SCALE_IN_PER_FT[d.scale];
  return {
    level: '',
    // EZD-912: the architect reference copy first, under everything, light gray; a hidden layer prints nothing.
    items: [
      ...detailReferenceItems(d, shown, detailSheetAnnotationScale(d.scale).modelInPerPt),
      ...detailHatchItems(d, shown, detailPaperPerModelIn(s)),
      ...detailShapeItems(d.shapes, detailModelLayers(d, shown)),
      ...detailAnnotationItems(d, shown, detailSheetAnnotationScale(d.scale)),
    ],
    omitted: [],
  };
}

export type Rect = { x: number; y: number; width: number; height: number };

export type DetailBlock = {
  width: number;
  height: number;
  // Each part relative to the block's top-left corner.
  drawing: Rect;
  notes: Rect | null;
  bubble: Rect;
  check: Rect | null;
  // Paper inches per model inch the drawing prints at (NTS: the fit).
  scale: number;
};

const notesRows = (d: Pick<DetailData, 'keynotes' | 'steps'>): number =>
  (d.keynotes.length > 0 ? 1 + d.keynotes.length : 0) + (d.steps.length > 0 ? 1 + d.steps.length : 0);

const bubbleRowWidth = (d: Pick<DetailData, 'title' | 'scale'>): number =>
  BUBBLE_DIAMETER_IN +
  DETAIL_INNER_GAP_IN / 2 +
  Math.max(
    widthIn('instrument-sans-600', d.title.toUpperCase(), LABEL_PT),
    widthIn('dm-mono-400', `SCALE: ${detailScaleLabel(d.scale)}`, NOTE_PT),
  );

/**
 * The block a detail takes on a sheet of `size`: its drawing at its scale (NTS: a quarter of the drawing area, less
 * the rows under it), the Keynotes and Steps column beside it, then the bubble row and the check row.
 */
export function detailBlock(d: DetailData, size: SheetSize): DetailBlock {
  const rows = notesRows(d);
  const notesW = rows > 0 ? NOTES_COLUMN_IN : 0;
  const notesH = rows * NOTE_ROW_IN;
  const check = detailCheckDimension(d.scale);
  const under = DETAIL_INNER_GAP_IN + BUBBLE_DIAMETER_IN + (check === null ? 0 : CHECK_ROW_IN);
  const list = detailPrintList(d);
  const b = drawingListBounds(list);
  let drawW: number;
  let drawH: number;
  let scale: number;
  if (d.scale === 'nts') {
    const area = sheetDrawingArea(size);
    const quarterW = area.width / 2 - DETAIL_GAP_IN;
    const quarterH = area.height / 2 - DETAIL_GAP_IN;
    drawW = Math.max(MIN_DRAWING_IN, quarterW - (notesW > 0 ? DETAIL_INNER_GAP_IN + notesW : 0));
    drawH = Math.max(MIN_DRAWING_IN, quarterH - under);
    const w = b === null ? 0 : b.maxX - b.minX;
    const h = b === null ? 0 : b.maxY - b.minY;
    const fits = [w > 0 ? drawW / w : Infinity, h > 0 ? drawH / h : Infinity];
    scale = Math.min(...fits);
    if (!Number.isFinite(scale)) scale = 1;
  } else {
    scale = detailPaperPerModelIn(DETAIL_SCALE_IN_PER_FT[d.scale]);
    drawW = Math.max(MIN_DRAWING_IN, b === null ? 0 : (b.maxX - b.minX) * scale);
    drawH = Math.max(MIN_DRAWING_IN, b === null ? 0 : (b.maxY - b.minY) * scale);
  }
  const top = Math.max(drawH, notesH);
  const checkW = check === null ? 0 : 2 * check.paperIn + DETAIL_INNER_GAP_IN;
  const width = Math.max(drawW + (notesW > 0 ? DETAIL_INNER_GAP_IN + notesW : 0), bubbleRowWidth(d), checkW);
  const bubbleY = top + DETAIL_INNER_GAP_IN;
  return {
    width,
    height: top + under,
    drawing: { x: 0, y: 0, width: drawW, height: drawH },
    notes: rows > 0 ? { x: drawW + DETAIL_INNER_GAP_IN, y: 0, width: notesW, height: notesH } : null,
    bubble: { x: 0, y: bubbleY, width: bubbleRowWidth(d), height: BUBBLE_DIAMETER_IN },
    check:
      check === null ? null : { x: 0, y: bubbleY + BUBBLE_DIAMETER_IN, width: checkW, height: CHECK_ROW_IN },
    scale,
  };
}

/** Paper-inch tolerance: measured widths are not exact in binary, so sums that should meet can differ by an ulp. */
const EPS_IN = 1e-9;

/** Whether two boxes overlap by more than EPS_IN (boxes that only touch, give or take rounding, do not). */
const overlaps = (a: Rect, b: Rect): boolean =>
  a.x < b.x + b.width - EPS_IN &&
  b.x < a.x + a.width - EPS_IN &&
  a.y < b.y + b.height - EPS_IN &&
  b.y < a.y + a.height - EPS_IN;

const grown = (r: Rect, by: number): Rect => ({ x: r.x, y: r.y, width: r.width + by, height: r.height + by });

/**
 * The next free spot for a block of `width` × `height` in `area` clear of `taken` (each kept `DETAIL_GAP_IN` apart),
 * reading left to right then top to bottom; null when none is left.
 */
export function nextFreeSpot(
  width: number,
  height: number,
  taken: readonly Rect[],
  area: Rect,
): Point | null {
  const ys = [area.y, ...taken.map((r) => r.y + r.height + DETAIL_GAP_IN)];
  const xs = [area.x, ...taken.map((r) => r.x + r.width + DETAIL_GAP_IN)];
  const sortedYs = [...new Set(ys)].sort((a, b) => a - b);
  const sortedXs = [...new Set(xs)].sort((a, b) => a - b);
  for (const y of sortedYs) {
    if (y + height > area.y + area.height + EPS_IN) continue;
    for (const x of sortedXs) {
      if (x + width > area.x + area.width + EPS_IN) continue;
      const box = grown({ x, y, width, height }, DETAIL_GAP_IN);
      if (taken.every((t) => !overlaps(box, grown(t, DETAIL_GAP_IN)))) return { x, y };
    }
  }
  return null;
}

/** The next sheet of a sheet's series: A5.0 → A5.1 → A5.2; a number without a point gets ".1". */
export function nextSeriesSheet(sheet: string): string {
  const m = /^(.*)\.(\d+)$/.exec(sheet);
  return m === null ? `${sheet}.1` : `${m[1]}.${Number(m[2]) + 1}`;
}

export type PlacedDetail = { id: string; data: DetailData };

/** The details placed on `sheet`, in number order. */
export function detailsOnSheet(details: Iterable<PlacedDetail>, sheet: string): PlacedDetail[] {
  return [...details]
    .filter((d) => d.data.placement?.sheet === sheet)
    .sort((a, b) => a.data.number - b.data.number);
}

const SERIES_MAX = 50;
/** The details series: A-4 and its continuation sheets (A-4.1 ...; EZD-3075a). */
const DETAILS_SERIES = /^A-4(?:\.\d+)?$/;

/**
 * Settled "Placement": where placing detail `id` on `sheet` puts it on a sheet of `size`: the first free spot on that
 * sheet, else on the details series that has one (A5.0, A5.1 ...; from an A5.n sheet, the sheets after it). Only the
 * A5 series grows continuation sheets (detail-series.ts), so a full sheet of another series never sends a detail to a
 * sheet outside the set. A block bigger than the whole area goes on the first empty sheet, at the area's corner.
 */
export function placeDetail(
  id: string,
  d: DetailData,
  others: Iterable<PlacedDetail>,
  sheet: string,
  size: SheetSize,
): { sheet: string; position: Point } {
  const area = sheetDrawingArea(size);
  const block = detailBlock(d, size);
  const rest = [...others].filter((o) => o.id !== id);
  const fit = (at: string): Point | null => {
    const taken = detailsOnSheet(rest, at).map((o) => {
      const b = detailBlock(o.data, size);
      return { ...o.data.placement!.position, width: b.width, height: b.height };
    });
    const spot = nextFreeSpot(block.width, block.height, taken, area);
    if (spot !== null) return spot;
    return taken.length === 0 ? { x: area.x, y: area.y } : null;
  };
  const first = fit(sheet);
  if (first !== null) return { sheet, position: first };
  let at = DETAILS_SERIES.test(sheet) ? nextSeriesSheet(sheet) : DETAILS_SHEET;
  for (let i = 0; i < SERIES_MAX; i++, at = nextSeriesSheet(at)) {
    const spot = fit(at);
    if (spot !== null) return { sheet: at, position: spot };
  }
  return { sheet: at, position: { x: area.x, y: area.y } };
}

/** Where a placed detail's title bubble is on its sheet: the bubble's centre, paper inches, y down. */
export function detailCalloutAt(d: DetailData, size: SheetSize): { sheet: string; x: number; y: number } | null {
  if (d.placement === null) return null;
  const b = detailBlock(d, size);
  const r = BUBBLE_DIAMETER_IN / 2;
  return {
    sheet: d.placement.sheet,
    x: d.placement.position.x + b.bubble.x + r,
    y: d.placement.position.y + b.bubble.y + r,
  };
}

// Paper-space items are written with y up (as sheetSvg reads a model), so paper (x, y) is the point (x, -y).
const P = (x: number, y: number): Point => ({ x, y: -y });

const line = (a: Point, b: Point, role: 'cut' | 'beyond' | 'dimension' = 'beyond'): DrawingItem => ({
  kind: 'line',
  layer: 'new',
  objectId: DETAIL_SHEET_ITEM,
  role,
  from: a,
  to: b,
});

function text(
  value: string,
  left: number,
  y: number,
  pt: number,
  font: 'dm-mono-400' | 'instrument-sans-600' = 'dm-mono-400',
  centred = false,
): DrawingItem {
  const w = widthIn(font, value, pt);
  const at = P(centred ? left : left + w / 2, y);
  const base = { kind: 'text' as const, layer: 'new' as const, objectId: DETAIL_SHEET_ITEM, text: value };
  const common = { sizePt: pt, widthPt: w * 72, at, rotationDeg: 0, align: 'center' as const };
  return font === 'dm-mono-400'
    ? { ...base, font, ...common }
    : { ...base, font, letterSpacingPt: 0, ...common };
}

/**
 * The paper-space items of a placed block at (x, y): the title bubble ("{n}" over "{sheet}", the title in capitals
 * and "SCALE: {scale}" beside it), the Keynotes and Steps blocks, and on a true scale the check dimension with its
 * scale bar beside it. Paper inches, written y up for sheetSvg at scale 1.
 */
export function detailPaperItems(d: DetailData, sheet: string, x: number, y: number, block: DetailBlock): DrawingItem[] {
  const out: DrawingItem[] = [];
  const r = BUBBLE_DIAMETER_IN / 2;
  const cx = x + block.bubble.x + r;
  const cy = y + block.bubble.y + r;
  out.push({
    kind: 'arc',
    layer: 'new',
    objectId: DETAIL_SHEET_ITEM,
    role: 'cut',
    center: P(cx, cy),
    radius: r,
    startAngle: 0,
    endAngle: 360,
  });
  out.push(line(P(cx - r, cy), P(cx + r, cy)));
  out.push(text(String(d.number), cx, cy - r / 2, LABEL_PT, 'dm-mono-400', true));
  out.push(text(sheet, cx, cy + r / 2, NOTE_PT, 'dm-mono-400', true));
  const tx = cx + r + DETAIL_INNER_GAP_IN / 2;
  const title = d.title.toUpperCase();
  const scaleText = `SCALE: ${detailScaleLabel(d.scale)}`;
  const rule = Math.max(widthIn('instrument-sans-600', title, LABEL_PT), widthIn('dm-mono-400', scaleText, NOTE_PT));
  out.push(text(title, tx, cy - r / 2, LABEL_PT, 'instrument-sans-600'));
  out.push(line(P(cx + r, cy), P(tx + rule, cy), 'cut'));
  out.push(text(scaleText, tx, cy + r / 2, NOTE_PT));

  if (block.notes !== null) {
    let row = y + block.notes.y + NOTE_ROW_IN / 2;
    const nx = x + block.notes.x;
    if (d.keynotes.length > 0) {
      out.push(text('KEYNOTES', nx, row, LABEL_PT, 'instrument-sans-600'));
      row += NOTE_ROW_IN;
      for (const k of [...d.keynotes].sort((a, b) => a.number - b.number)) {
        out.push(text(`${k.number}. ${k.text.toUpperCase()}`, nx, row, NOTE_PT));
        row += NOTE_ROW_IN;
      }
    }
    if (d.steps.length > 0) {
      out.push(text('STEPS', nx, row, LABEL_PT, 'instrument-sans-600'));
      row += NOTE_ROW_IN;
      d.steps.forEach((s, i) => {
        out.push(text(`${i + 1}. ${s.text.toUpperCase()}`, nx, row, NOTE_PT));
        row += NOTE_ROW_IN;
      });
    }
  }

  const check = detailCheckDimension(d.scale);
  if (check !== null && block.check !== null) {
    // The check dimension: a line with end ticks and its label over it.
    const x0 = x + block.check.x;
    const ly = y + block.check.y + (CHECK_ROW_IN * 2) / 3;
    const tick = 1 / 16;
    out.push(line(P(x0, ly), P(x0 + check.paperIn, ly), 'dimension'));
    out.push(line(P(x0 - tick / 2, ly + tick / 2), P(x0 + tick / 2, ly - tick / 2), 'dimension'));
    out.push(
      line(
        P(x0 + check.paperIn - tick / 2, ly + tick / 2),
        P(x0 + check.paperIn + tick / 2, ly - tick / 2),
        'dimension',
      ),
    );
    out.push(text(check.label, x0 + check.paperIn / 2, ly - CHECK_ROW_IN / 3, NOTE_PT, 'dm-mono-400', true));
    // The scale bar of the same length beside it: an outlined bar of BAR_STEPS cells.
    const bx = x0 + check.paperIn + DETAIL_INNER_GAP_IN;
    const top = ly - BAR_IN;
    out.push(line(P(bx, top), P(bx + check.paperIn, top)));
    out.push(line(P(bx, ly), P(bx + check.paperIn, ly)));
    for (let i = 0; i <= BAR_STEPS; i++) {
      const sx = bx + (check.paperIn * i) / BAR_STEPS;
      out.push(line(P(sx, top), P(sx, ly)));
    }
  }
  return out;
}

/**
 * The drawing of a placed block, for sheetSvg: the detail's print list at the block's scale centred in its drawing
 * rect, and the paper items at scale 1 in the rect their own bounds make (so they land where they were written).
 */
export function detailSheetParts(
  d: DetailData,
  sheet: string,
  position: Point,
  size: SheetSize,
): { drawing: { list: DrawingList; scale: number; area: SheetArea }; paper: { list: DrawingList; area: SheetArea } } {
  const block = detailBlock(d, size);
  const list = detailPrintList(d);
  const paperItems = detailPaperItems(d, sheet, position.x, position.y, block);
  const paperList: DrawingList = { level: '', items: paperItems, omitted: [] };
  const b = drawingListBounds(paperList)!;
  return {
    drawing: {
      list,
      scale: block.scale,
      area: {
        x: position.x + block.drawing.x,
        y: position.y + block.drawing.y,
        width: block.drawing.width,
        height: block.drawing.height,
      },
    },
    paper: { list: paperList, area: { x: b.minX, y: -b.maxY, width: b.maxX - b.minX, height: b.maxY - b.minY } },
  };
}

// EZD-810 (S10 Place on sheet "Opens print preview at actual size on 24x36, 11x17 and phone"; Settled "Print preview",
// "Phone page size": 390 × 844 pt portrait, the detail fits the width, text keeps its paper sizes).
export const PREVIEW_PAGES = ['24x36', '11x17', 'phone'] as const;
export type PreviewPage = (typeof PREVIEW_PAGES)[number];
export const PHONE_PAGE_IN = { width: 390 / 72, height: 844 / 72 };
// The phone page's margin (vault/build/assumptions/EZD-810.md Open "Phone preview layout").
export const PHONE_MARGIN_IN = 1 / 4;

export type PreviewSheet = {
  // The page, paper inches.
  width: number;
  height: number;
  // The sheet border (24x36 and 11x17); null on the phone page.
  border: SheetArea | null;
  // Where the detail sits (its sheet on a sheet page; the page itself on the phone).
  sheet: string;
  // The detail's SVG markup in paper inches.
  markup: string;
};

// EZD-815 (vault/build/assumptions/EZD-815.md Settled "Export entry and job": "The EZD-715 job writes it from the same
// drawing list as the preview"): the preview's page as drawing lists, so the print preview (detailPreview, through
// sheetSvg) and the detail PDF (server/jobs/pdf-export/detail-pdf.ts, through the PDF writer) draw one thing.
export type PreviewParts = {
  // The page, paper inches.
  width: number;
  height: number;
  // The sheet border (24x36 and 11x17); null on the phone page.
  border: SheetArea | null;
  // Where the detail sits (its sheet on a sheet page; the page itself on the phone).
  sheet: string;
  // The detail's drawing at `scale` (paper inches per model inch), centred in `area` (paper inches, y down).
  drawing: { list: DrawingList; scale: number; area: SheetArea };
  // The bubble, blocks and check row, paper inches at scale 1 in the area their own bounds make.
  paper: { list: DrawingList; area: SheetArea };
  // The check row's rect on the page (paper inches, y down); null on the phone page and for NTS.
  check: SheetArea | null;
};

/**
 * The print preview of detail `id` on `page`: on 24x36 or 11x17 the detail at the spot placing it on `sheet` would
 * give on that paper, inside the sheet border; on the phone page the detail fitted to the width, its notes, bubble
 * and title under it, without the check row (the drawing is not at its scale there).
 */
export function detailPreviewParts(
  id: string,
  d: DetailData,
  others: Iterable<PlacedDetail>,
  sheet: string,
  page: PreviewPage,
): PreviewParts {
  if (page !== 'phone') {
    const at = placeDetail(id, d, others, sheet, page);
    const parts = detailSheetParts(d, at.sheet, at.position, page);
    const block = detailBlock(d, page);
    const paper = page === '24x36' ? { width: 36, height: 24 } : { width: 17, height: 11 };
    const margin = paper.height / 48;
    return {
      ...paper,
      border: { x: margin, y: margin, width: paper.width - 2 * margin, height: paper.height - 2 * margin },
      sheet: at.sheet,
      drawing: parts.drawing,
      paper: parts.paper,
      check:
        block.check === null
          ? null
          : {
              x: at.position.x + block.check.x,
              y: at.position.y + block.check.y,
              width: block.check.width,
              height: block.check.height,
            },
    };
  }
  const list = detailPrintList(d);
  const b = drawingListBounds(list);
  const w = PHONE_PAGE_IN.width - 2 * PHONE_MARGIN_IN;
  const modelW = b === null ? 0 : b.maxX - b.minX;
  const modelH = b === null ? 0 : b.maxY - b.minY;
  const scale = modelW > 0 ? w / modelW : 1;
  const drawH = Math.max(MIN_DRAWING_IN, modelH * scale);
  const rows = notesRows(d);
  const notesY = drawH + DETAIL_INNER_GAP_IN;
  const bubbleY = notesY + (rows > 0 ? rows * NOTE_ROW_IN + DETAIL_INNER_GAP_IN : 0);
  const block: DetailBlock = {
    width: w,
    height: bubbleY + BUBBLE_DIAMETER_IN,
    drawing: { x: 0, y: 0, width: w, height: drawH },
    notes: rows > 0 ? { x: 0, y: notesY, width: w, height: rows * NOTE_ROW_IN } : null,
    bubble: { x: 0, y: bubbleY, width: bubbleRowWidth(d), height: BUBBLE_DIAMETER_IN },
    check: null,
    scale,
  };
  const x = PHONE_MARGIN_IN;
  const y = PHONE_MARGIN_IN;
  const paperList: DrawingList = { level: '', items: detailPaperItems(d, sheet, x, y, block), omitted: [] };
  const pb = drawingListBounds(paperList)!;
  return {
    ...PHONE_PAGE_IN,
    border: null,
    sheet,
    drawing: { list, scale, area: { x, y, width: w, height: drawH } },
    paper: {
      list: paperList,
      area: { x: pb.minX, y: -pb.maxY, width: pb.maxX - pb.minX, height: pb.maxY - pb.minY },
    },
    check: null,
  };
}

/** The print preview of detail `id` on `page` as SVG markup (detailPreviewParts through sheetSvg). */
export function detailPreview(
  id: string,
  d: DetailData,
  others: Iterable<PlacedDetail>,
  sheet: string,
  page: PreviewPage,
): PreviewSheet {
  const parts = detailPreviewParts(id, d, others, sheet, page);
  return {
    width: parts.width,
    height: parts.height,
    border: parts.border,
    sheet: parts.sheet,
    markup:
      sheetSvg(parts.drawing.list, { scale: parts.drawing.scale, area: parts.drawing.area }).markup +
      sheetSvg(parts.paper.list, { scale: 1, area: parts.paper.area }).markup,
  };
}
