// EZD-704 (S13 Rail controls: Select (V), Pan (H), Revision cloud, Keynote, Text (T), Callout; S13 Permissions "Edit
// sheets (... clouds, keynotes, text, callouts ...): Edit model, plus edit lock"; vault/build/assumptions/EZD-704.md
// Settled): the notes placed on a sheet with the sheet rail, held on the set (packages/geometry schema/sheet-set.ts
// `annotations`). Pure: the open sheet's notes, the change one placement or removal makes, keynote and callout
// numbering, a cloud from a drag, the KEYNOTES block's layout and a pointer's place on the paper.
import type { Point, SheetAnnotation, SheetSetData, SheetSize } from '@ezdraft/geometry';
import { KEYNOTE_NUMBER_MAX } from '@ezdraft/geometry';
import { paperInches, sheetNotesColumn } from '../../lib/sheets/sheet-set';

export type SheetTool = 'select' | 'pan' | 'cloud' | 'keynote' | 'text' | 'callout';
/** The rail tools that place a note: each needs Edit model and the lock. */
export const PLACING_TOOLS: readonly SheetTool[] = ['cloud', 'keynote', 'text', 'callout'];

export type AnnotationChange =
  | { kind: 'add'; annotation: SheetAnnotation }
  | { kind: 'remove'; id: string };

/** The notes on `sheet`, in the order placed. */
export function sheetAnnotations(data: Pick<SheetSetData, 'annotations'>, sheet: string): SheetAnnotation[] {
  return (data.annotations ?? []).filter((a) => a.sheet === sheet);
}

/** The set's notes after `change`, or null when it changes nothing (an unknown id, an id already used). */
export function changeAnnotations(
  data: Pick<SheetSetData, 'annotations'>,
  change: AnnotationChange,
): SheetAnnotation[] | null {
  const list = data.annotations ?? [];
  if (change.kind === 'remove') {
    const next = list.filter((a) => a.id !== change.id);
    return next.length === list.length ? null : next;
  }
  const a = change.annotation;
  if (list.some((x) => x.id === a.id)) return null;
  if (a.kind === 'keynote' && list.some((x) => x.kind === 'keynote' && x.sheet === a.sheet && x.number === a.number))
    return null;
  return [...list, a];
}

/**
 * The next keynote's number on `sheet`: one more than the highest there, starting at 1 (board S13Sheets KEYNOTES
 * 1, 2, 3, 4). Null when the sheet has used the last number.
 */
export function nextKeynoteNumber(list: readonly SheetAnnotation[], sheet: string): number | null {
  let max = 0;
  for (const a of list) if (a.kind === 'keynote' && a.sheet === sheet) max = Math.max(max, a.number);
  return max >= KEYNOTE_NUMBER_MAX ? null : max + 1;
}

/** The sheet's keynotes in number order, for its KEYNOTES block. */
export function sheetKeynotes(list: readonly SheetAnnotation[]): Extract<SheetAnnotation, { kind: 'keynote' }>[] {
  return list
    .filter((a): a is Extract<SheetAnnotation, { kind: 'keynote' }> => a.kind === 'keynote')
    .sort((a, b) => a.number - b.number);
}

/**
 * A new callout's number: the callouts across the set pointing at `target` are numbered 1, 2, 3 ... on that sheet
 * (as detail 1 / A5.0, detail 2 / A5.0), so it is one more than the highest of them.
 */
export function nextCalloutLabel(list: readonly SheetAnnotation[], target: string): string {
  let max = 0;
  for (const a of list)
    if (a.kind === 'callout' && a.target === target) {
      const n = Number(a.label);
      if (Number.isInteger(n)) max = Math.max(max, n);
    }
  return String(max + 1);
}

/** A cloud's smallest side, paper inches: a shorter drag places nothing. */
export const CLOUD_MIN_IN = 0.25;

/** The outline of a manual cloud dragged from `a` to `b`: the rectangle between them, or null when too small. */
export function cloudFromDrag(a: Point, b: Point): Point[] | null {
  const x0 = Math.min(a.x, b.x);
  const x1 = Math.max(a.x, b.x);
  const y0 = Math.min(a.y, b.y);
  const y1 = Math.max(a.y, b.y);
  if (x1 - x0 < CLOUD_MIN_IN || y1 - y0 < CLOUD_MIN_IN) return null;
  return [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
}

/**
 * A pointer's place on the paper (inches, y down) in a sheet preview drawn in `box` (its client rect) with the paper
 * fitted and centred (`preserveAspectRatio="xMidYMid meet"`); null when it is off the paper.
 */
export function paperPoint(
  clientX: number,
  clientY: number,
  box: { left: number; top: number; width: number; height: number },
  size: SheetSize,
): Point | null {
  const paper = paperInches(size);
  if (box.width <= 0 || box.height <= 0) return null;
  const k = Math.min(box.width / paper.width, box.height / paper.height);
  const ox = box.left + (box.width - paper.width * k) / 2;
  const oy = box.top + (box.height - paper.height * k) / 2;
  const x = (clientX - ox) / k;
  const y = (clientY - oy) / k;
  if (x < 0 || y < 0 || x > paper.width || y > paper.height) return null;
  return { x, y };
}

// The KEYNOTES block (board S13Sheets: the last box of the notes column, a title line then one row per keynote: its
// number in a small square, then its text). Paper inches; text sizes as the symbol key's (SymbolKey.tsx).
export const KEYNOTES_HEAD_IN = 0.4;
export const KEYNOTES_ROW_IN = 0.3;
export const KEYNOTES_PAD_IN = 0.15;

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
