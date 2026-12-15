// EZD-704 (S13 Rail controls Keynote, Text, Callout; board S13Sheets KEYNOTES; vault/build/assumptions/EZD-704.md
// "Keynote numbers and the KEYNOTES block", "Callout number and look") and EZD-2111 (AC-EZD-2111-1 to -4; S13 Data shown
// "keynotes"; 09h "Text prints at fixed paper sizes at any scale"): the pure layout of a sheet's notes, shared by the
// Sheets preview (lazy/sheets-screen/sheet-annotations.ts re-exports it, SheetAnnotations.tsx draws it) and the PDF
// writer (server/jobs/pdf-export/sheet-notes-pdf.ts), so the PDF and the client sheet images print the notes where the
// preview draws them. Paper inches, y down. Not a lazy module: the server imports it statically.
import type { SheetAnnotation, SheetSize } from '@ezdraft/geometry';
import { sheetNotesColumn } from './sheet-set';

export type KeynoteNote = Extract<SheetAnnotation, { kind: 'keynote' }>;
export type TextNote = Extract<SheetAnnotation, { kind: 'text' }>;
export type CalloutNote = Extract<SheetAnnotation, { kind: 'callout' }>;
/** The notes placed at a point: text, keynotes and callouts (a cloud is an outline, lib/sheets/revision-clouds.ts). */
export type PointNote = TextNote | KeynoteNote | CalloutNote;

/** The sheet's keynotes in number order, for its KEYNOTES block. */
export function sheetKeynotes(list: readonly SheetAnnotation[]): KeynoteNote[] {
  return list.filter((a): a is KeynoteNote => a.kind === 'keynote').sort((a, b) => a.number - b.number);
}

/** The text, keynotes and callouts on `sheet`, in the order placed. */
export function sheetPointNotes(list: readonly SheetAnnotation[] | undefined, sheet: string): PointNote[] {
  return (list ?? []).filter((a): a is PointNote => a.sheet === sheet && a.kind !== 'cloud');
}

// The KEYNOTES block (board S13Sheets: the last box of the notes column, a title line then one row per keynote: its
// number in a small square, then its text). Paper inches; text sizes as the symbol key's (sheet-key.ts).
export const KEYNOTES_HEAD_IN = 0.4;
export const KEYNOTES_ROW_IN = 0.3;
export const KEYNOTES_PAD_IN = 0.15;
// Board S13Sheets: the block's title, printed in English on every sheet (S13 Decision 7).
export const KEYNOTES_TITLE = 'KEYNOTES';

export function keynotesBlock(
  size: SheetSize,
  rows: number,
): { x: number; y: number; width: number; height: number } | null {
  if (rows === 0) return null;
  const col = sheetNotesColumn(size);
  const height = KEYNOTES_HEAD_IN + rows * KEYNOTES_ROW_IN + KEYNOTES_PAD_IN;
  // Anchored at the bottom of the notes column, so it stays clear of the symbol key at its top.
  return { x: col.x, y: col.y + col.height - height, width: col.width, height };
}

/** A note's keynote mark or callout bubble size, paper inches (fixed paper size at any scale, S13 Validation). */
export const KEYNOTE_MARK_IN = 0.2;
export const CALLOUT_RADIUS_IN = 0.25;
/** A text note's line pitch, in note heights (the preview's tspan dy). */
export const NOTE_LINE_PITCH = 1.4;
/** A callout's target sheet number, in note heights on screen (printed no smaller than 3/32", 09h). */
export const CALLOUT_TARGET_SCALE = 0.8;
