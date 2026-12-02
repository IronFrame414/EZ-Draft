// EZD-808 (S10 Controls Steps list row "Prints with detail"; S10 Decision 4 "the text list prints beside the detail";
// S10 Tab: Layers; Q-0664 notes 3/32", labels one size up; vault/build/assumptions/EZD-808.md Settled "Layers" (hidden
// layers do not print) and "AC-EZD-808-1" (a numbered STEPS block beside the detail in its drawing list)): the
// detail's printed drawing list. The shapes on shown layers (detailShapeItems), then, to the right of them, a STEPS
// heading and one numbered line per step with text. Text keeps its paper size at any
// scale, so the block's gap, line pitch and wrap width are paper inches turned into model inches by the scale the
// detail prints at (paper inches per model inch; the preview, EZD-810, picks it, NTS included). Pure; no DOM.
import { detailHatchItems } from '../drawing/detail-hatch';
import { boxOfShapes, detailShapeItems } from '../drawing/detail-shapes';
import { DRAWING_FONTS, measureTextPt } from '../drawing/text';
import type { DrawingItem } from '../drawing/types';
import type { DetailData } from '../schema/detail';
import { DIMENSION_PAPER_SIZE, NOTE_PAPER_SIZE, PAPER_SIZE_IN } from '../schema/text';

/** The block's heading (as the sheet's "NTS" stamp, drawing text is not translated). */
export const STEPS_HEADING = 'STEPS';
/** Q-0664: step lines print as notes (3/32"), the heading one size up (1/8"). */
export const STEP_TEXT_PT = PAPER_SIZE_IN[NOTE_PAPER_SIZE] * 72;
export const STEPS_HEADING_PT = PAPER_SIZE_IN[DIMENSION_PAPER_SIZE] * 72;
/** Paper inches: the gap between the detail and the block, and the widest a step line runs before it wraps. */
export const STEPS_GAP_IN = 0.5;
export const STEPS_WRAP_IN = 3;
/** A line's pitch is its text size times this. */
export const STEPS_LINE_PITCH = 1.5;

const FONT = DRAWING_FONTS['dm-mono-400'];
const widthPt = (s: string, pt: number) => measureTextPt(FONT, s, pt);

/** The printed step lines in list order: "1. text"; a blank step does not print, and the rest number on from 1. */
export function stepLines(d: Pick<DetailData, 'steps'>): string[] {
  return d.steps
    .map((s) => s.text.trim())
    .filter((t) => t !== '')
    .map((t, i) => `${i + 1}. ${t}`);
}

// A line cut at spaces to at most `maxPt` wide; a word wider than that stands on its own line. Wrapped parts start
// under the text, past the "n. " number (`indentPt` right of the block's edge; drawing text has no leading spaces).
function wrap(line: string, maxPt: number, pt: number): { text: string; indentPt: number }[] {
  const lead = /^\d+\. /.exec(line)?.[0] ?? '';
  const indentPt = widthPt(lead, pt);
  const words = line.slice(lead.length).split(/\s+/);
  const out: { text: string; indentPt: number }[] = [];
  let cur = '';
  for (const w of words) {
    const first = out.length === 0;
    const next = cur === '' ? w : `${cur} ${w}`;
    const wide = (first ? widthPt(lead + next, pt) : indentPt + widthPt(next, pt)) > maxPt;
    if (cur !== '' && wide) {
      out.push(first ? { text: lead + cur, indentPt: 0 } : { text: cur, indentPt });
      cur = w;
    } else cur = next;
  }
  out.push(out.length === 0 ? { text: lead + cur, indentPt: 0 } : { text: cur, indentPt });
  return out;
}

/**
 * The STEPS block's text items for `d` printed at `paperPerModelIn` (e.g. 1 1/2" = 1'-0" is 0.125): left edge
 * STEPS_GAP_IN of paper right of the shown shapes, heading level with their top; none when no step has text.
 */
export function detailStepItems(d: DetailData, paperPerModelIn: number): DrawingItem[] {
  const lines = stepLines(d);
  if (lines.length === 0 || !(paperPerModelIn > 0)) return [];
  const shown = new Set(d.layers.filter((l) => l.visible).map((l) => l.id));
  const box = boxOfShapes(d.shapes.filter((s) => shown.has(s.layer))) ?? {
    minX: 0,
    minY: 0,
    maxX: 0,
    maxY: 0,
  };
  const toModel = (pt: number) => pt / 72 / paperPerModelIn;
  const left = box.maxX + STEPS_GAP_IN / paperPerModelIn;
  const items: DrawingItem[] = [];
  const text = (s: string, pt: number, y: number, indentPt = 0) => {
    const w = widthPt(s, pt);
    // Drawing text is centred on `at`; the centre sits half the width right of the block's left edge.
    items.push({
      kind: 'text',
      layer: 'new',
      objectId: 'detail-steps',
      text: s,
      font: 'dm-mono-400',
      sizePt: pt,
      widthPt: w,
      at: { x: left + toModel(indentPt + w / 2), y },
      rotationDeg: 0,
      align: 'center',
    });
  };
  // Lines are centred on `at.y` and run down from the top of the shapes: the heading level with it, one pitch apart.
  let y = box.maxY;
  text(STEPS_HEADING, STEPS_HEADING_PT, y);
  y -= toModel(STEPS_HEADING_PT * STEPS_LINE_PITCH);
  for (const line of lines)
    for (const part of wrap(line, STEPS_WRAP_IN * 72, STEP_TEXT_PT)) {
      text(part.text, STEP_TEXT_PT, y, part.indentPt);
      y -= toModel(STEP_TEXT_PT * STEPS_LINE_PITCH);
    }
  return items;
}

/**
 * The detail's printed drawing list: hatches and shapes on shown layers (hidden layers do not print), then the STEPS
 * block. EZD-804: the hatches come first, so the linework prints over them; their patterns are at paper size for the
 * scale the detail prints at.
 */
export function detailPrintItems(d: DetailData, paperPerModelIn: number): DrawingItem[] {
  const shown = new Set(d.layers.filter((l) => l.visible).map((l) => l.id));
  return [
    ...detailHatchItems(d, shown, paperPerModelIn),
    ...detailShapeItems(d.shapes, shown),
    ...detailStepItems(d, paperPerModelIn),
  ];
}
