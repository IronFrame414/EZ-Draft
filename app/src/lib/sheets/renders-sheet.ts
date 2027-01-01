// EZD-1119 (S13 Decisions 1, 10 "R1.0 Finish schedule + renders"; 09h decimal numbering; 13b R7; vault/build/
// assumptions/EZD-1119.md Settled "Which renders print", "R1.0 layout on 24x36 and 11x17", "Scale bar and check
// dimension"): what R1.0 draws. The finish schedule table at left, the renders grid at right, the usual title block,
// no viewport (so no scale bar and no check dimension). Renders that don't fit at the minimum image width continue on
// R1.1, R1.2 ... in the same set; so do schedule rows that don't fit the column.
// Renders: the client-ready ones only (server/renders/client-renders.ts), one per render code (its highest client-ready
// render_no), ordered by code. Caption "{code} · {name}", plus "Option {name}" when there is one; under it "For
// illustration; drawings govern", drawn as sheet text under the clean image. The PDF's embedded DM Mono subset has no
// middle dot or semicolon (assumptions EZD-720), so the dots and the note are set in Instrument Sans, whose subset has
// both.
// Drawing lists in paper inches plus sheet images (packages/geometry SheetImage), so the sheet preview (sheet worker)
// and the PDF (write-pdf) draw the same page (R7). Pure, no DOM.
import {
  DRAWING_FONTS,
  SHEET_DIMENSION_PT,
  SHEET_NOTE_PT,
  measureTextPt,
  type DrawingItem,
  type DrawingList,
  type SheetArea,
  type SheetImage,
  type SheetSize,
} from '@ezdraft/geometry';
import { fitCellText } from './cabinet-schedule-table';
import type { FinishScheduleRow } from './finish-schedule';
import { FINISH_RENDERS_SHEET, paperInches, sheetDrawingArea, type Sheet } from './sheet-set';

// EZD-3075a: R-1, continued on R-1.1, R-1.2 ... (sheet-set.ts holds the number).
export { FINISH_RENDERS_SHEET } from './sheet-set';
const CONTINUATION = /^R-1\.([1-9]\d*)$/;
// Printed English (S13 Decision 7); wording rows in vault/build/assumptions/EZD-1119.md.
export const FINISH_RENDERS_TITLE_CONTINUED = 'Finish schedule + renders (continued)';
export const FINISH_SCHEDULE_TITLE = 'Finish schedule';
// EZD-3136: the rows read the slots and selections (lib/sheets/finish-schedule.ts); wording in
// vault/build/assumptions/EZD-3136.md.
export const FINISH_SCHEDULE_HEADERS = ['Room', 'Surface', 'Material and spec'] as const;
export const NO_FINISHES = 'No finishes placed yet.';
export const NO_RENDERS = 'No client-ready renders yet.';
export const RENDER_NOTE = 'For illustration; drawings govern';

// A render R1.0 prints: the client-visible fields (no cost) and the stored 1600 px copy.
export type SheetRender = {
  id: string;
  /** Stored without its hyphen (K01). */
  code: string | null;
  name: string | null;
  renderNo: number;
  /** The design option's name, null on the base model. */
  option: string | null;
  /** The 1600 px copy's storage path. */
  previewPath: string;
};

const byText = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

/** K01 → K-01 (stored without the hyphen). */
export function renderCodeText(code: string): string {
  const m = /^([A-Za-z])(\d+)$/.exec(code);
  return m === null ? code : `${m[1]!.toUpperCase()}-${m[2]}`;
}

/**
 * The renders R1.0 prints from the client-ready ones: one per render code (its highest render_no), ordered by code;
 * a render with no code prints on its own, after the coded ones, by render_no.
 */
export function sheetRenders(clientReady: readonly SheetRender[]): SheetRender[] {
  const byCode = new Map<string, SheetRender>();
  const loose: SheetRender[] = [];
  for (const r of clientReady) {
    if (r.code === null || r.code === '') {
      loose.push(r);
      continue;
    }
    const key = r.code.toUpperCase();
    const had = byCode.get(key);
    if (had === undefined || r.renderNo > had.renderNo) byCode.set(key, r);
  }
  return [
    ...[...byCode.entries()].sort((a, b) => byText(a[0], b[0])).map(([, r]) => r),
    ...loose.sort((a, b) => a.renderNo - b.renderNo),
  ];
}

/** The caption's parts: code (with its hyphen) and name, plus "Option {name}"; with neither, "Render {n}". */
export function renderCaptionParts(r: Pick<SheetRender, 'code' | 'name' | 'renderNo' | 'option'>): string[] {
  const name = r.name !== null && r.name.trim() !== '' ? r.name.trim() : null;
  const code = r.code !== null && r.code !== '' ? renderCodeText(r.code) : null;
  const head = [code, name].filter((s): s is string => s !== null);
  const parts = head.length === 0 ? [`Render ${r.renderNo}`] : head;
  if (r.option !== null && r.option.trim() !== '') parts.push(`Option ${r.option.trim()}`);
  return parts;
}

export const CAPTION_JOIN = ' · ';

/** "K-01 · Kitchen", "K-01 · Kitchen · Option Blue" (Settled "{code} · {name}"). */
export function renderCaption(r: Pick<SheetRender, 'code' | 'name' | 'renderNo' | 'option'>): string {
  return renderCaptionParts(r).join(CAPTION_JOIN);
}

/** The R1 page a sheet number is: 0 for R1.0, n for R1.n; null for any other sheet. */
export function finishRendersPage(number: string | undefined): number | null {
  if (number === undefined) return null;
  if (number === FINISH_RENDERS_SHEET) return 0;
  const m = CONTINUATION.exec(number);
  return m === null ? null : Number(m[1]);
}

// Paper inches on a 24x36 sheet; an 11x17 sheet takes them in proportion to its width (17/36).
const ROW_IN = 0.2;
// Room, surface, material and spec (EZD-3136: the widest column is the material, wrapped onto further lines).
const COLUMNS_IN = [1.4, 1.8, 3.8] as const;
// The table never takes more than this share of the drawing area's width.
const TABLE_MAX_SHARE = 0.4;
const PAD_IN = 0.06;
const GAP_IN = 0.5;
const CELL_GAP_IN = 0.3;
// The minimum image width; images are 4:3 boxes (a render is fitted inside, keeping its proportions).
export const MIN_IMAGE_IN = 5;
const IMAGE_ASPECT = 3 / 4;
// Under each image: the caption line and the note line.
const CAPTION_IN = 0.22;
const NOTE_IN = 0.2;
const HEAD_ROWS = 2;

type Range = { from: number; to: number };
export type FinishRendersPage = {
  rows: Range;
  renders: Range;
  // The table's exact rectangle (paper inches, y down).
  table: SheetArea;
  // The renders grid's area and its cells, one per render of the page, in reading order.
  grid: SheetArea;
  cells: { image: SheetArea; caption: SheetArea; note: SheetArea }[];
};

function grid(area: SheetArea, k: number) {
  const min = MIN_IMAGE_IN * k;
  const gap = CELL_GAP_IN * k;
  const cols = Math.max(1, Math.floor((area.width + gap) / (min + gap)));
  const w = (area.width - (cols - 1) * gap) / cols;
  const h = w * IMAGE_ASPECT;
  const cellH = h + (CAPTION_IN + NOTE_IN) * k;
  const rows = Math.max(1, Math.floor((area.height + gap) / (cellH + gap)));
  const cells: FinishRendersPage['cells'] = [];
  for (let r = 0; r < rows; r++)
    for (let c = 0; c < cols; c++) {
      const x = area.x + c * (w + gap);
      const y = area.y + r * (cellH + gap);
      cells.push({
        image: { x, y, width: w, height: h },
        caption: { x, y: y + h, width: w, height: CAPTION_IN * k },
        note: { x, y: y + h + CAPTION_IN * k, width: w, height: NOTE_IN * k },
      });
    }
  return cells;
}

/** How `rowCount` schedule rows and `renderCount` renders are laid on R1.0 and its continuation sheets. */
export function finishRendersPlan(size: SheetSize, rowCount: number, renderCount: number): FinishRendersPage[] {
  const area = sheetDrawingArea(size);
  const k = paperInches(size).width / 36;
  const full = COLUMNS_IN.reduce((a, b) => a + b, 0) * k;
  const tableWidth = Math.min(full, area.width * TABLE_MAX_SHARE);
  const gridArea: SheetArea = {
    x: area.x + tableWidth + GAP_IN * k,
    y: area.y,
    width: area.width - tableWidth - GAP_IN * k,
    height: area.height,
  };
  const cells = grid(gridArea, k);
  const rowsPerPage = Math.max(1, Math.floor(area.height / ROW_IN) - HEAD_ROWS);
  const pageCount = Math.max(1, Math.ceil(rowCount / rowsPerPage), Math.ceil(renderCount / cells.length));
  const pages: FinishRendersPage[] = [];
  for (let p = 0; p < pageCount; p++) {
    const rows = { from: Math.min(rowCount, p * rowsPerPage), to: Math.min(rowCount, (p + 1) * rowsPerPage) };
    const renders = {
      from: Math.min(renderCount, p * cells.length),
      to: Math.min(renderCount, (p + 1) * cells.length),
    };
    // The empty message takes one row on R1.0; a continuation page with no rows has no table.
    const shown = rows.to - rows.from > 0 ? rows.to - rows.from : p === 0 ? 1 : 0;
    pages.push({
      rows,
      renders,
      table: {
        x: area.x,
        y: area.y,
        width: tableWidth,
        height: shown === 0 ? 0 : (shown + HEAD_ROWS) * ROW_IN,
      },
      grid: gridArea,
      cells: cells.slice(0, renders.to - renders.from),
    });
  }
  return pages;
}

/** The set's sheets with one continuation sheet (R-1.1, R-1.2 ...) per further R-1 page, right after R-1. */
export function withFinishRendersSheets(
  sheets: readonly Sheet[],
  size: SheetSize,
  rows: readonly FinishScheduleRow[],
  renderCount: number,
): Sheet[] {
  const more = finishRendersPlan(size, finishTableLines(rows, size).length, renderCount).length - 1;
  const out: Sheet[] = [];
  for (const s of sheets) {
    const page = finishRendersPage(s.number);
    if (page !== null && page > 0) continue;
    out.push(s);
    if (page !== 0) continue;
    for (let n = 1; n <= more; n++)
      out.push({ ...s, number: `${FINISH_RENDERS_SHEET}.${n}`, title: FINISH_RENDERS_TITLE_CONTINUED, viewports: [] });
  }
  return out;
}

const MONO = DRAWING_FONTS['dm-mono-400'];
export const FINISH_RENDERS_OBJECT_ID = 'finish-renders';
const BASE = { layer: 'rooms', objectId: FINISH_RENDERS_OBJECT_ID } as const;

// The PDF writer's DM Mono subset cannot embed ";", "·", "»", "«", "÷", curly double quotes or accented letters (each
// fails the whole PDF, assumptions EZD-720); typed names are printed with those folded to plain ones, on screen and in
// the PDF alike (R7).
const FOLD: Readonly<Record<string, string>> = {
  ';': ',',
  '·': '-',
  '»': '>',
  '«': '<',
  '÷': '/',
  '\u201c': '"',
  '\u201d': '"',
};
export function monoSafe(value: string): string {
  return [...value.normalize('NFD').replace(/[\u0300-\u036f]/g, '')].map((c) => FOLD[c] ?? c).join('');
}

const SANS = DRAWING_FONTS['instrument-sans-600'];

// The note under each render, in Instrument Sans (its subset embeds ";", which DM Mono's does not).
function noteList(maxIn: number): DrawingList | null {
  const pt = SHEET_NOTE_PT;
  const widthPt = measureTextPt(SANS, RENDER_NOTE, pt);
  if (widthPt / 72 > maxIn) return null;
  return {
    level: '',
    items: [
      {
        ...BASE,
        kind: 'text',
        text: RENDER_NOTE,
        font: 'instrument-sans-600',
        sizePt: pt,
        letterSpacingPt: 0,
        widthPt,
        at: { x: 0, y: 0 },
        rotationDeg: 0,
        align: 'center',
      },
    ],
    omitted: [],
  };
}

function text(value: string, at: { x: number; y: number }, pt: number): DrawingItem {
  return {
    ...BASE,
    kind: 'text',
    text: value,
    font: 'dm-mono-400',
    sizePt: pt,
    widthPt: measureTextPt(MONO, value, pt),
    at,
    rotationDeg: 0,
    align: 'center',
  };
}

// EZD-3136 (AC-EZD-3136-1): a material and spec longer than its column wraps by words onto further table lines, so
// every value prints (an 11x17 column holds about 30 characters). A further line has an empty room and surface. A word
// longer than the whole column is cut to fit, as any cell is.
const isMoreLine = (row: FinishScheduleRow): boolean => row.room === '' && row.surface === '';
function wrapWords(value: string, maxIn: number, pt: number): string[] {
  const words = monoSafe(value).split(' ').filter((w) => w !== '');
  const out: string[] = [];
  let cur = '';
  for (const w of words) {
    const next = cur === '' ? w : `${cur} ${w}`;
    if (cur !== '' && measureTextPt(MONO, next, pt) / 72 > maxIn) {
      out.push(cur);
      cur = w;
    } else cur = next;
  }
  if (cur !== '' || out.length === 0) out.push(cur);
  return out;
}

/** The table's printed lines on a sheet of `size`: each row, then a line per further piece of its wrapped material. */
export function finishTableLines(rows: readonly FinishScheduleRow[], size: SheetSize): FinishScheduleRow[] {
  if (rows.length === 0) return [];
  const area = sheetDrawingArea(size);
  const k = paperInches(size).width / 36;
  const full = COLUMNS_IN.reduce((a, b) => a + b, 0);
  const width = Math.min(full * k, area.width * TABLE_MAX_SHARE);
  const maxIn = (COLUMNS_IN[2] * width) / full - 2 * PAD_IN;
  return rows.flatMap((row) => {
    const [first, ...more] = wrapWords(row.material, maxIn, SHEET_NOTE_PT);
    return [{ ...row, material: first! }, ...more.map((m) => ({ room: '', surface: '', material: m }))];
  });
}

// The table in paper inches (x right, y up, its top-left corner at 0,0): the title row, the heading row, then one row
// per schedule row, or the empty message.
export function finishTableList(
  rows: readonly FinishScheduleRow[],
  options: { width: number; empty: boolean },
): DrawingList {
  const full = COLUMNS_IN.reduce((a, b) => a + b, 0);
  const cols = COLUMNS_IN.map((c) => (c * options.width) / full);
  const W = options.width;
  const body = options.empty ? 1 : rows.length;
  const H = (body + HEAD_ROWS) * ROW_IN;
  const items: DrawingItem[] = [];
  const line = (x0: number, y0: number, x1: number, y1: number) =>
    items.push({ ...BASE, kind: 'line', role: 'dimension', from: { x: x0, y: y0 }, to: { x: x1, y: y1 } });
  const cell = (value: string, x: number, row: number, maxIn: number, pt: number) => {
    const shown = fitCellText(monoSafe(value), maxIn - 2 * PAD_IN, pt);
    if (shown === '') return;
    const w = measureTextPt(MONO, shown, pt) / 72;
    items.push(text(shown, { x: x + PAD_IN + w / 2, y: -(row + 0.5) * ROW_IN }, pt));
  };
  line(0, 0, W, 0);
  line(W, 0, W, -H);
  line(W, -H, 0, -H);
  line(0, -H, 0, 0);
  // A row's further material lines (EZD-3136, finishTableLines) stand under it with no rule between.
  for (let r = 1; r < body + HEAD_ROWS; r++)
    if (r <= HEAD_ROWS || options.empty || !isMoreLine(rows[r - HEAD_ROWS]!)) line(0, -r * ROW_IN, W, -r * ROW_IN);
  const xs = [0];
  for (const c of cols) xs.push(xs[xs.length - 1]! + c);
  const lastRow = options.empty ? HEAD_ROWS : body + HEAD_ROWS;
  for (let c = 1; c < cols.length; c++) line(xs[c]!, -ROW_IN, xs[c]!, -lastRow * ROW_IN);
  cell(FINISH_SCHEDULE_TITLE, 0, 0, W, SHEET_DIMENSION_PT);
  FINISH_SCHEDULE_HEADERS.forEach((h, c) => cell(h, xs[c]!, 1, cols[c]!, SHEET_NOTE_PT));
  if (options.empty) cell(NO_FINISHES, 0, HEAD_ROWS, W, SHEET_NOTE_PT);
  else
    rows.forEach((row, i) =>
      [row.room, row.surface, row.material].forEach((v, c) => cell(v, xs[c]!, i + HEAD_ROWS, cols[c]!, SHEET_NOTE_PT)),
    );
  return { level: '', items, omitted: [] };
}

// The caption on one line: its parts in DM Mono (folded, monoSafe) joined by " · " set in Instrument Sans, whose
// subset has the middle dot (DM Mono's does not); the last part is cut to fit.
function captionList(parts: readonly string[], maxIn: number, pt: number): DrawingList | null {
  const join = CAPTION_JOIN.trim();
  const joinW = measureTextPt(SANS, join, pt) / 72;
  const space = measureTextPt(MONO, ' ', pt) / 72;
  const sepW = joinW + 2 * space;
  const texts = parts.map((p) => monoSafe(p));
  const widths = texts.map((t) => measureTextPt(MONO, t, pt) / 72);
  const fixed = widths.slice(0, -1).reduce((a, b) => a + b, 0) + sepW * (texts.length - 1);
  const last = fitCellText(texts.at(-1)!, Math.max(0, maxIn - fixed), pt);
  if (last === '') return null;
  texts[texts.length - 1] = last;
  widths[widths.length - 1] = measureTextPt(MONO, last, pt) / 72;
  const total = widths.reduce((a, b) => a + b, 0) + sepW * (texts.length - 1);
  const items: DrawingItem[] = [];
  let x = -total / 2;
  texts.forEach((t, i) => {
    if (i > 0) {
      items.push({
        ...BASE,
        kind: 'text',
        text: join,
        font: 'instrument-sans-600',
        sizePt: pt,
        letterSpacingPt: 0,
        widthPt: joinW * 72,
        at: { x: x + space + joinW / 2, y: 0 },
        rotationDeg: 0,
        align: 'center',
      });
      x += sepW;
    }
    items.push(text(t, { x: x + widths[i]! / 2, y: 0 }, pt));
    x += widths[i]!;
  });
  return { level: '', items, omitted: [] };
}

// One line of text centred in its own area (drawn at scale 1, centred by sheetSvg and the PDF writer alike).
function lineList(value: string, maxIn: number, pt: number): DrawingList | null {
  const shown = fitCellText(monoSafe(value), maxIn, pt);
  if (shown === '') return null;
  return { level: '', items: [text(shown, { x: 0, y: 0 }, pt)], omitted: [] };
}

export type FinishRendersDrawing = { list: DrawingList; area: SheetArea };
export type FinishRendersSheetParts = {
  // Paper drawings at scale 1, each centred in its area (no print marks).
  drawings: FinishRendersDrawing[];
  images: SheetImage[];
};

/**
 * What one R1 sheet draws: its slice of the schedule table and its renders with their captions and notes; null on any
 * other sheet or a page past the last. `renders` are the printed ones in order (sheetRenders).
 */
export function finishRendersSheetFor(
  sheet: string | undefined,
  size: SheetSize,
  rows: readonly FinishScheduleRow[],
  renders: readonly SheetRender[],
): FinishRendersSheetParts | null {
  const page = finishRendersPage(sheet);
  if (page === null) return null;
  const lines = finishTableLines(rows, size);
  const plan = finishRendersPlan(size, lines.length, renders.length)[page];
  if (plan === undefined) return null;
  const drawings: FinishRendersDrawing[] = [];
  const images: SheetImage[] = [];
  if (plan.table.height > 0)
    drawings.push({
      list: finishTableList(lines.slice(plan.rows.from, plan.rows.to), {
        width: plan.table.width,
        empty: rows.length === 0,
      }),
      area: plan.table,
    });
  if (renders.length === 0 && page === 0) {
    const msg = lineList(NO_RENDERS, plan.grid.width, SHEET_NOTE_PT);
    if (msg !== null)
      drawings.push({ list: msg, area: { x: plan.grid.x, y: plan.grid.y, width: plan.grid.width, height: ROW_IN } });
  }
  renders.slice(plan.renders.from, plan.renders.to).forEach((r, i) => {
    const c = plan.cells[i]!;
    images.push({ id: r.id, path: r.previewPath, box: c.image });
    const caption = captionList(renderCaptionParts(r), c.caption.width, SHEET_DIMENSION_PT);
    if (caption !== null) drawings.push({ list: caption, area: c.caption });
    const note = noteList(c.note.width);
    if (note !== null) drawings.push({ list: note, area: c.note });
  });
  return { drawings, images };
}

/** Whether a sheet is R1.0 or one of its continuations. */
export const isFinishRendersSheet = (number: string | undefined): boolean => finishRendersPage(number) !== null;
