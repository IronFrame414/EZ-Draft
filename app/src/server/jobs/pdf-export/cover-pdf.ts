// EZD-2110 (AC-EZD-2110-1 to -4; 09h Sheet set rules "A0.0 Cover + index + key", "Key: ... each set shows only the
// symbols and abbreviations used ... every sheet or the cover only"; S13 Data shown "symbol key ("SYMBOLS USED ON THIS
// SHEET")", Decision 8; Q-0787): the cover sheet's blocks and the symbol key drawn on a sheet page, as the Sheets
// preview draws them (lazy/sheets-screen/CoverSheet.tsx and SymbolKey.tsx) from the same layout (cover-sheet.ts) and
// the same key (sheet-key.ts). Paper inches x 72 = points, y down. write-pdf.ts drawSheet calls these, so the PDF and
// the client sheet images (client-sheet-images/svg-doc.ts) draw the same cover and key.
//
// Pens and fills are the preview's styles (SheetsScreen.module.css): box 0.02", title rule, room outlines and key
// marks 0.01", poché light gray, demo dashed 1/16" on 1/32"; the work-area hatch at the plan's room-hatch pen.
// Text: titles and the project name in Instrument Sans 600, rows in DM Mono, at the preview's sizes; a row the preview
// centres on its y (dominant-baseline central) prints with its baseline 0.35 em below it. Every text is printed as
// typed text (scope-text.ts printText), so a character the embedded font cannot subset (the middle dot of the
// work-area note and of a code edition) is drawn as its glyph outline.
// Each block is wrapped in a marked-content sequence (/EZ_cover_index, /EZ_symbol_key ...) so a test reads its text.
import { glyphSwatch, SHEET_TEXT_MIN_PT, type SymbolGlyph } from '@ezdraft/geometry';
import type { CoverBlock, CoverLayout, CoverWorkArea } from '../../../lazy/sheets-screen/cover-sheet';
import type { SheetKey } from '../../../lazy/sheets-screen/sheet-key';
import { printText, textWidth } from './scope-text';
import type { FontName, SheetDoc } from './write-pdf';

// The preview's sizes (cover-sheet.ts, sheet-key.ts), handed over with the layout by cover-print.ts, which loads those
// lazy modules (11 Performance rule 7: a lazy module is reached only by import()).
export type CoverStyle = {
  // Cover rows, titles and the project name, points; the line pitch within a note, paper inches.
  textPt: number;
  titlePt: number;
  namePt: number;
  lineIn: number;
  // A box's title line and padding; a key row; a key mark's swatch, paper inches.
  headIn: number;
  padIn: number;
  rowIn: number;
  swatchW: number;
  swatchH: number;
  // The key's title and label sizes, points.
  keyTitlePt: number;
  keyLabelPt: number;
  // The work-area hatch pen, paper inches.
  hatchPenIn: number;
};
export type PdfCover = { layout: CoverLayout; style: CoverStyle };
export type PdfSymbolKey = {
  key: SheetKey;
  // The key's top-left corner and width (the notes column), paper inches.
  x: number;
  y: number;
  width: number;
  // "SYMBOL KEY" and the scope heading ("SYMBOLS USED ON THIS SHEET").
  title: string;
  heading: string;
  // EZD-2176: the line over the abbreviation rows ("ABBREVIATIONS"); printed only when the key lists abbreviations.
  abbreviationsTitle?: string;
  style: CoverStyle;
};

const PT_PER_IN = 72;
const pt = (inches: number) => inches * PT_PER_IN;
const INK = '#000000';
const PAPER = '#ffffff';
const POCHE = '#c8c8c8';
export const COVER_BOX_PEN_IN = 0.02;
export const COVER_RULE_PEN_IN = 0.01;
const DEMO_DASH_IN = [0.0625, 0.03125] as const;
// A centred row's baseline below its centre line, in em.
const CENTRAL_DROP_EM = 0.35;

function mark(doc: SheetDoc, tag: string, draw: () => void): void {
  doc.addContent(`/EZ_${tag.replace(/-/g, '_')} BMC`);
  draw();
  doc.addContent('EMC');
}

type Anchor = 'start' | 'middle' | 'end';
// `y` is the text's centre line (central) or its baseline (alphabetic), in paper inches.
function text(
  doc: SheetDoc,
  value: string,
  x: number,
  y: number,
  o: { font: FontName; sizePt: number; anchor?: Anchor; central?: boolean },
): void {
  if (value === '') return;
  // 09h: printed text is never under 3/32" (the key heading and the letters inside the marks are smaller on screen).
  o = { ...o, sizePt: Math.max(o.sizePt, SHEET_TEXT_MIN_PT) };
  const anchor = o.anchor ?? 'start';
  const w = anchor === 'start' ? 0 : textWidth(doc, o.font, o.sizePt, value);
  const left = pt(x) - (anchor === 'middle' ? w / 2 : anchor === 'end' ? w : 0);
  const base = pt(y) + (o.central === false ? 0 : CENTRAL_DROP_EM * o.sizePt);
  printText(doc, o.font, o.sizePt, value, left, base, INK);
}

// A titled box: its outline, the rule under the title line and the title.
function box(doc: SheetDoc, st: CoverStyle, x: number, y: number, width: number, height: number, title: string): void {
  doc.lineWidth(pt(COVER_BOX_PEN_IN)).undash().strokeColor(INK);
  doc.rect(pt(x), pt(y), pt(width), pt(height)).fillAndStroke(PAPER, INK);
  doc.lineWidth(pt(COVER_RULE_PEN_IN));
  doc.moveTo(pt(x), pt(y + st.headIn)).lineTo(pt(x + width), pt(y + st.headIn)).stroke(INK);
  text(doc, title, x + st.padIn, y + st.headIn / 2, { font: 'instrument-sans-600', sizePt: st.titlePt });
}

function drawBlock(doc: SheetDoc, st: CoverStyle, b: CoverBlock): void {
  mark(doc, `cover-${b.id}`, () => {
    if (b.title !== null) box(doc, st, b.x, b.y, b.width, b.height, b.title);
    for (const r of b.rows) {
      if (r.lead !== null) text(doc, r.lead, b.leadX, r.y, { font: 'dm-mono-400', sizePt: st.textPt });
      r.lines.forEach((line, j) =>
        text(doc, line, b.textX, r.y + j * st.lineIn, { font: 'dm-mono-400', sizePt: st.textPt }),
      );
    }
  });
}

function drawWorkArea(doc: SheetDoc, st: CoverStyle, w: CoverWorkArea): void {
  mark(doc, 'cover-work-area', () => {
    box(doc, st, w.x, w.y, w.width, w.height, w.title);
    const row = { font: 'dm-mono-400', sizePt: st.textPt } as const;
    text(doc, w.nts.text, w.nts.x, w.nts.y, { ...row, anchor: 'end' });
    for (const f of w.floors) {
      for (const r of f.rooms) {
        if (r.points.length < 2) continue;
        doc.lineWidth(pt(COVER_RULE_PEN_IN)).undash().strokeColor(INK);
        const [first, ...rest] = r.points;
        doc.moveTo(pt(first!.x), pt(first!.y));
        for (const p of rest) doc.lineTo(pt(p.x), pt(p.y));
        doc.closePath().stroke(INK);
        if (r.hatch.length === 0) continue;
        mark(doc, 'cover-work-area-hatch', () => {
          doc.lineWidth(pt(st.hatchPenIn)).lineCap('round').undash().strokeColor(INK);
          for (const s of r.hatch) doc.moveTo(pt(s.from.x), pt(s.from.y)).lineTo(pt(s.to.x), pt(s.to.y));
          doc.stroke(INK);
        });
      }
      if (f.name !== null) text(doc, f.name.text, f.name.x, f.name.y, { ...row, anchor: 'middle' });
    }
    mark(doc, 'cover-work-area-note', () => text(doc, w.note.text, w.note.x, w.note.y, row));
    text(doc, w.legend.text, w.legend.x, w.legend.y, row);
  });
}

// The cover's project name, project block, scope of work, sheet index, notes and work-area plan.
export function drawCover(doc: SheetDoc, { layout, style: st }: PdfCover): void {
  mark(doc, 'cover-sheet', () => {
    if (layout.name !== null)
      mark(doc, 'cover-name', () =>
        text(doc, layout.name!.text, layout.name!.x, layout.name!.y, {
          font: 'instrument-sans-600',
          sizePt: st.namePt,
          central: false,
        }),
      );
    for (const b of layout.blocks) drawBlock(doc, st, b);
    if (layout.workArea !== null) drawWorkArea(doc, st, layout.workArea);
  });
}

// One key mark in its swatch, (x, y) the swatch's top-left corner (SymbolKey.tsx Mark).
function drawMark(doc: SheetDoc, st: CoverStyle, glyph: SymbolGlyph, x: number, y: number): void {
  const W = st.swatchW;
  const H = st.swatchH;
  const cx = x + W / 2;
  const cy = y + H / 2;
  const r = H / 2;
  const line = (x1: number, y1: number, x2: number, y2: number) => doc.moveTo(pt(x1), pt(y1)).lineTo(pt(x2), pt(y2));
  const circle = (ox: number, oy: number, radius: number) => {
    // Four cubic quarter arcs.
    const k = 0.5523 * radius;
    doc.moveTo(pt(ox + radius), pt(oy));
    doc.bezierCurveTo(pt(ox + radius), pt(oy + k), pt(ox + k), pt(oy + radius), pt(ox), pt(oy + radius));
    doc.bezierCurveTo(pt(ox - k), pt(oy + radius), pt(ox - radius), pt(oy + k), pt(ox - radius), pt(oy));
    doc.bezierCurveTo(pt(ox - radius), pt(oy - k), pt(ox - k), pt(oy - radius), pt(ox), pt(oy - radius));
    doc.bezierCurveTo(pt(ox + k), pt(oy - radius), pt(ox + radius), pt(oy - k), pt(ox + radius), pt(oy));
    doc.closePath();
  };
  const small = (value: string, at: number, anchor: Anchor) =>
    text(doc, value, at, cy, { font: 'dm-mono-400', sizePt: 4, anchor });
  doc.lineWidth(pt(COVER_RULE_PEN_IN)).lineCap('round').undash().strokeColor(INK);
  switch (glyph.kind) {
    case 'wall':
      if (glyph.status === 'demo') {
        doc.dash(DEMO_DASH_IN.map(pt));
        doc.rect(pt(x), pt(y + H * 0.2), pt(W), pt(H * 0.6)).stroke(INK);
        doc.undash();
      } else doc.rect(pt(x), pt(y + H * 0.2), pt(W), pt(H * 0.6)).fillAndStroke(POCHE, INK);
      return;
    case 'door': {
      line(x + 0.1, y + H, x + 0.1, y);
      // The swing: a quarter arc of radius H from (x + 0.1, y) to (x + 0.1 + H, y + H), centred at (x + 0.1, y + H).
      const ox = x + 0.1;
      const oy = y + H;
      const k = 0.5523 * H;
      doc.moveTo(pt(ox), pt(oy - H));
      doc.bezierCurveTo(pt(ox + k), pt(oy - H), pt(ox + H), pt(oy - k), pt(ox + H), pt(oy));
      doc.stroke(INK);
      return;
    }
    case 'window':
      doc.rect(pt(x), pt(y), pt(W), pt(H));
      line(x, cy, x + W, cy);
      doc.stroke(INK);
      return;
    case 'outline':
      doc.rect(pt(x), pt(y), pt(W), pt(H)).stroke(INK);
      return;
    case 'register':
      doc.rect(pt(x), pt(y), pt(W), pt(H));
      line(x, y, x + W, y + H);
      if (glyph.diagonals === 2) line(x, y + H, x + W, y);
      doc.stroke(INK);
      return;
    case 'hatch':
      doc.rect(pt(x), pt(y), pt(W), pt(H));
      for (const d of [0.1, 0.2, 0.3, 0.4]) line(x + d, y + H, x + d + 0.1, y);
      doc.stroke(INK);
      return;
    case 'circle':
      circle(cx, cy, r);
      doc.stroke(INK);
      if (glyph.text !== null) small(glyph.text, cx, 'middle');
      return;
    case 'duplex':
      circle(cx, cy, r);
      line(cx - r * 0.4, cy - r * 0.6, cx - r * 0.4, cy + r * 0.6);
      line(cx + r * 0.4, cy - r * 0.6, cx + r * 0.4, cy + r * 0.6);
      doc.stroke(INK);
      return;
    case 'fan':
      circle(cx, cy, r);
      for (const deg of [90, 210, 330]) {
        const a = (deg * Math.PI) / 180;
        line(cx, cy, cx + r * Math.cos(a), cy - r * Math.sin(a));
      }
      doc.stroke(INK);
      return;
    case 'triplex':
      circle(cx, cy, r);
      for (const d of [-0.4, 0, 0.4]) line(cx + r * d, cy - r * 0.6, cx + r * d, cy + r * 0.6);
      doc.stroke(INK);
      small(glyph.tag, cx + r * 1.2, 'start');
      return;
    case 'keynote':
      doc.rect(pt(cx - r), pt(y), pt(H), pt(H)).stroke(INK);
      return;
    case 'delta':
      doc.moveTo(pt(cx), pt(y)).lineTo(pt(cx + r), pt(y + H)).lineTo(pt(cx - r), pt(y + H)).closePath().stroke(INK);
      return;
    case 'symbol':
    case 'device':
      // EZD-2244 (AC-EZD-2244-1): the plan's own drawing of the symbol, as the preview draws it (symbol-swatch.ts).
      // Fills print in the poche gray, as the sheets print them (sheet-svg.ts).
      for (const m of glyphSwatch(glyph, x, y, W, H) ?? []) {
        if (m.kind === 'line') line(m.from.x, m.from.y, m.to.x, m.to.y).stroke(INK);
        else if (m.kind === 'circle') {
          circle(m.center.x, m.center.y, m.radius);
          doc.stroke(INK);
        } else if (m.kind === 'polyline' || m.kind === 'fill') {
          const [first, ...rest] = m.points;
          if (first === undefined) continue;
          doc.moveTo(pt(first.x), pt(first.y));
          for (const p of rest) doc.lineTo(pt(p.x), pt(p.y));
          if (m.kind === 'fill') doc.closePath().fill(POCHE);
          else doc.stroke(INK);
        } else text(doc, m.text, m.at.x, m.at.y, { font: 'dm-mono-400', sizePt: m.sizePt, anchor: 'middle' });
      }
      return;
  }
}

// The sheet's symbol key at the top of the notes column: "SYMBOL KEY", the heading, then one row per symbol used.
export function drawSymbolKey(doc: SheetDoc, k: PdfSymbolKey): void {
  const { x, y, width, style: st } = k;
  const rows = k.key.symbols;
  mark(doc, 'symbol-key', () => {
    doc.lineWidth(pt(COVER_BOX_PEN_IN)).undash().strokeColor(INK);
    // EZD-2176: the abbreviations the key lists, under its symbols (SymbolKey.tsx).
    const abbreviations = k.key.abbreviations ?? [];
    // The key's height for its rows (sheet-key.ts sheetKeyHeight: the symbols, then the ABBREVIATIONS line and rows).
    const lines = rows.length + (abbreviations.length > 0 ? 1 + abbreviations.length : 0);
    const height = st.headIn + lines * st.rowIn + st.padIn;
    doc.rect(pt(x), pt(y), pt(width), pt(height)).fillAndStroke(PAPER, INK);
    doc.lineWidth(pt(COVER_RULE_PEN_IN));
    doc.moveTo(pt(x), pt(y + st.headIn)).lineTo(pt(x + width), pt(y + st.headIn)).stroke(INK);
    const titleY = y + st.headIn / 2;
    mark(doc, 'symbol-key-title', () =>
      text(doc, k.title, x + st.padIn, titleY, { font: 'instrument-sans-600', sizePt: st.keyTitlePt }),
    );
    mark(doc, 'symbol-key-heading', () =>
      text(doc, k.heading, x + width - st.padIn, titleY, {
        font: 'dm-mono-400',
        sizePt: st.keyLabelPt * 0.75,
        anchor: 'end',
      }),
    );
    rows.forEach((s, i) => {
      const top = y + st.headIn + i * st.rowIn + (st.rowIn - st.swatchH) / 2;
      mark(doc, 'symbol-key-row', () => {
        drawMark(doc, st, s.glyph, x + st.padIn, top);
        text(doc, s.label, x + st.padIn + st.swatchW + st.padIn, top + st.swatchH / 2, {
          font: 'dm-mono-400',
          sizePt: st.keyLabelPt,
        });
        // EZD-3087: on a discipline sheet, the number of items drawn with the symbol, as searchable text at the row's
        // right end (SymbolKey.tsx), in its own tag.
        const count = k.key.counts?.[s.id];
        if (count !== undefined)
          mark(doc, 'symbol-key-count', () =>
            text(doc, String(count), x + width - st.padIn, top + st.swatchH / 2, {
              font: 'dm-mono-400',
              sizePt: st.keyLabelPt,
              anchor: 'end',
            }),
          );
      });
    });
    if (abbreviations.length === 0) return;
    const top = y + st.headIn + rows.length * st.rowIn;
    mark(doc, 'symbol-key-abbreviations-title', () =>
      text(doc, k.abbreviationsTitle ?? 'ABBREVIATIONS', x + st.padIn, top + st.rowIn / 2, {
        font: 'instrument-sans-600',
        sizePt: st.keyLabelPt,
      }),
    );
    abbreviations.forEach((a, i) => {
      const mid = top + (i + 1) * st.rowIn + st.rowIn / 2;
      mark(doc, 'symbol-key-abbreviation', () => {
        text(doc, a.name, x + st.padIn, mid, { font: 'dm-mono-400', sizePt: st.keyLabelPt });
        text(doc, a.meaning, x + st.padIn + st.swatchW + st.padIn, mid, { font: 'dm-mono-400', sizePt: st.keyLabelPt });
      });
    });
  });
}
