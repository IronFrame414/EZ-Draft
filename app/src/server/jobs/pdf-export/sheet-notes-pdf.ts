// EZD-2111 (AC-EZD-2111-1 to -4; S13 Controls Rail: Keynote, Text, Callout; S13 Data shown "keynotes"; 09h "Text prints
// at fixed paper sizes at any scale: minimum 3/32" on 24x36"; 08 Exports "Permit set"): the notes placed on a sheet with
// the sheet rail (EZD-704), drawn on its page as the Sheets preview draws them (lazy/sheets-screen/SheetAnnotations.tsx)
// from the same layout (lib/sheets/sheet-notes.ts): text notes, keynote marks, section / elevation / detail callouts,
// and the KEYNOTES box at the foot of the notes column. write-pdf.ts drawSheet calls this, so the PDF and the client
// sheet images (client-sheet-images/svg-doc.ts) draw the same notes.
//
// Paper inches x 72 = points, y down. Pens are the preview's styles (SheetsScreen.module.css): marks 0.012", the box
// 0.02" with a 0.01" title rule. Text: notes, numbers and rows in DM Mono, the KEYNOTES title in Instrument Sans 600,
// at the preview's sizes and never under 3/32" (the callout's target sheet is smaller on screen). A text note's first
// line sits on its point (the preview's alphabetic baseline); text the preview centres on its y (dominant-baseline
// central) prints with its baseline 0.35 em below it, as cover-pdf.ts. Every text is printed as typed text
// (scope-text.ts printText): a note is whatever the user typed. Each note is wrapped in a marked-content sequence
// (/EZ_sheet_text, /EZ_keynote, /EZ_callout, /EZ_keynotes, /EZ_keynotes_row) so a test reads its text.
import { NOTE_PAPER_SIZE, PAPER_SIZE_IN, SHEET_TEXT_MIN_PT } from '@ezdraft/geometry';
import {
  CALLOUT_RADIUS_IN,
  CALLOUT_TARGET_SCALE,
  KEYNOTE_MARK_IN,
  KEYNOTES_HEAD_IN,
  KEYNOTES_PAD_IN,
  KEYNOTES_ROW_IN,
  NOTE_LINE_PITCH,
  type KeynoteNote,
  type PointNote,
} from '../../../lib/sheets/sheet-notes';
import { printText, textWidth } from './scope-text';
import type { FontName, SheetDoc } from './write-pdf';

export type PdfSheetNotes = {
  // The sheet's text, keynote and callout notes, in the order placed.
  notes: readonly PointNote[];
  // The KEYNOTES box (lib/sheets/sheet-notes.ts keynotesBlock) with its rows in number order; null with no keynote.
  keynotes: { x: number; y: number; width: number; height: number; title: string; rows: readonly KeynoteNote[] } | null;
  // The box's title and row sizes, points (the symbol key's, sheet-key.ts KEY_TITLE_PT and KEY_LABEL_PT).
  titlePt: number;
  labelPt: number;
};

const pt = (inches: number) => inches * 72;
const INK = '#000000';
const PAPER = '#ffffff';
const NOTE_IN = PAPER_SIZE_IN[NOTE_PAPER_SIZE];
const NOTE_PT = pt(NOTE_IN);
const MARK_PEN_IN = 0.012;
const BOX_PEN_IN = 0.02;
const RULE_PEN_IN = 0.01;
const CENTRAL_DROP_EM = 0.35;
// A quarter circle's Bézier handle, in radii.
const KAPPA = (4 / 3) * Math.tan(Math.PI / 8);

function mark(doc: SheetDoc, tag: string, draw: () => void): void {
  doc.addContent(`/EZ_${tag} BMC`);
  draw();
  doc.addContent('EMC');
}

type Anchor = 'start' | 'middle';
// `y` is the baseline, or the centre line when `central`, in paper inches.
function text(
  doc: SheetDoc,
  value: string,
  x: number,
  y: number,
  o: { font: FontName; sizePt: number; anchor: Anchor; central: boolean },
): void {
  if (value === '') return;
  const sizePt = Math.max(o.sizePt, SHEET_TEXT_MIN_PT);
  const w = o.anchor === 'middle' ? textWidth(doc, o.font, sizePt, value) : 0;
  const base = pt(y) + (o.central ? CENTRAL_DROP_EM * sizePt : 0);
  printText(doc, o.font, sizePt, value, pt(x) - w / 2, base, INK);
}

function circle(doc: SheetDoc, cx: number, cy: number, r: number): void {
  const [x, y, R, k] = [pt(cx), pt(cy), pt(r), pt(r) * KAPPA];
  doc.moveTo(x + R, y);
  doc.bezierCurveTo(x + R, y + k, x + k, y + R, x, y + R);
  doc.bezierCurveTo(x - k, y + R, x - R, y + k, x - R, y);
  doc.bezierCurveTo(x - R, y - k, x - k, y - R, x, y - R);
  doc.bezierCurveTo(x + k, y - R, x + R, y - k, x + R, y);
  doc.closePath();
}

function drawNote(doc: SheetDoc, a: PointNote): void {
  const { x, y } = a.at;
  const mono = { font: 'dm-mono-400', sizePt: NOTE_PT, anchor: 'middle' } as const;
  doc.lineWidth(pt(MARK_PEN_IN)).undash().strokeColor(INK);
  switch (a.kind) {
    case 'text':
      mark(doc, 'sheet_text', () =>
        a.text.split('\n').forEach((line, i) => text(doc, line, x, y + i * NOTE_IN * NOTE_LINE_PITCH, { ...mono, central: false })),
      );
      return;
    case 'keynote':
      mark(doc, 'keynote', () => {
        const h = KEYNOTE_MARK_IN / 2;
        doc.rect(pt(x - h), pt(y - h), pt(KEYNOTE_MARK_IN), pt(KEYNOTE_MARK_IN)).stroke(INK);
        text(doc, String(a.number), x, y, { ...mono, central: true });
      });
      return;
    case 'callout':
      mark(doc, 'callout', () => {
        const r = CALLOUT_RADIUS_IN;
        if (a.callout === 'section') {
          // The cut line and its view arrow pointing down the sheet.
          doc.moveTo(pt(x - r * 2.2), pt(y)).lineTo(pt(x - r), pt(y));
          doc.moveTo(pt(x - r * 0.5), pt(y + r * 0.85)).lineTo(pt(x), pt(y + r * 1.6)).lineTo(pt(x + r * 0.5), pt(y + r * 0.85));
          doc.stroke(INK);
        } else if (a.callout === 'elevation') {
          // The pointer at the bubble's top.
          doc.moveTo(pt(x - r * 0.7), pt(y - r * 0.7)).lineTo(pt(x), pt(y - r * 1.5)).lineTo(pt(x + r * 0.7), pt(y - r * 0.7));
          doc.stroke(INK);
        }
        circle(doc, x, y, r);
        doc.stroke(INK);
        doc.moveTo(pt(x - r), pt(y)).lineTo(pt(x + r), pt(y)).stroke(INK);
        text(doc, a.label, x, y - r / 2, { ...mono, central: true });
        text(doc, a.target, x, y + r / 2, { ...mono, sizePt: NOTE_PT * CALLOUT_TARGET_SCALE, central: true });
      });
      return;
  }
}

function drawKeynotes(doc: SheetDoc, s: PdfSheetNotes): void {
  const k = s.keynotes;
  if (k === null) return;
  mark(doc, 'keynotes', () => {
    doc.lineWidth(pt(BOX_PEN_IN)).undash().strokeColor(INK);
    doc.rect(pt(k.x), pt(k.y), pt(k.width), pt(k.height)).fillAndStroke(PAPER, INK);
    doc.lineWidth(pt(RULE_PEN_IN));
    doc.moveTo(pt(k.x), pt(k.y + KEYNOTES_HEAD_IN)).lineTo(pt(k.x + k.width), pt(k.y + KEYNOTES_HEAD_IN)).stroke(INK);
    text(doc, k.title, k.x + KEYNOTES_PAD_IN, k.y + KEYNOTES_HEAD_IN / 2, {
      font: 'instrument-sans-600',
      sizePt: s.titlePt,
      anchor: 'start',
      central: true,
    });
    k.rows.forEach((row, i) => {
      const cy = k.y + KEYNOTES_HEAD_IN + i * KEYNOTES_ROW_IN + KEYNOTES_ROW_IN / 2;
      const mx = k.x + KEYNOTES_PAD_IN;
      mark(doc, 'keynotes_row', () => {
        doc.lineWidth(pt(MARK_PEN_IN));
        doc.rect(pt(mx), pt(cy - KEYNOTE_MARK_IN / 2), pt(KEYNOTE_MARK_IN), pt(KEYNOTE_MARK_IN)).stroke(INK);
        const style = { font: 'dm-mono-400', sizePt: s.labelPt, central: true } as const;
        text(doc, String(row.number), mx + KEYNOTE_MARK_IN / 2, cy, { ...style, anchor: 'middle' });
        text(doc, row.text, mx + KEYNOTE_MARK_IN + KEYNOTES_PAD_IN, cy, { ...style, anchor: 'start' });
      });
    });
  });
}

// The sheet's KEYNOTES box, then its notes over it, as the preview layers them (SheetsCanvas.tsx: KeynotesBlock, then
// SheetAnnotationsLayer): the box is filled, so a note placed inside its area still prints.
export function drawSheetNotes(doc: SheetDoc, s: PdfSheetNotes): void {
  drawKeynotes(doc, s);
  for (const a of s.notes) drawNote(doc, a);
}
