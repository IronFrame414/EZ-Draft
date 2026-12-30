// EZD-3077 (spec additions 2026-12-19-model-2-5d-build-spec.md "Sheets and export" row D1 "Demolition plan: existing
// walls, demo items, openings; printed dark: demo items, dashed and tagged"; vault/build/assumptions/EZD-3077.md):
// the tag each demo item carries on D-1. The Demo view dashes the demo layer (sheet-svg.ts sheetDash) but writes no
// text, so the demolition plan adds one short tag per demo object, at the centre of what it draws.
import type { AnnotationScale } from '../dimensions/items';
import { NOTE_PAPER_SIZE, PAPER_SIZE_IN } from '../schema';
import { drawingListBounds } from './sheet-svg';
import { DRAWING_FONTS, measureTextPt } from './text';
import type { DrawingItem, DrawingList } from './types';

/** The demo tag's text (wording for Josh, vault/build/assumptions/EZD-3077.md). */
export const DEMO_TAG_TEXT = 'DEMO';

/**
 * The drawing list with one DEMO tag added after the last item of each object drawn on the demo layer: a text item on
 * `demo`, for the same object, in the note size (3/32" on paper), centred on the box of that object's demo linework.
 * Other items are kept as they are; the input list is not changed.
 */
export function demoTags(list: DrawingList, scale: AnnotationScale): DrawingList {
  const byObject = new Map<string, DrawingItem[]>();
  const last = new Map<string, number>();
  list.items.forEach((item, i) => {
    if (item.layer !== 'demo' || item.kind === 'text') return;
    const key = item.objectId.toLowerCase();
    byObject.set(key, [...(byObject.get(key) ?? []), item]);
    last.set(key, i);
  });
  const sizePt = PAPER_SIZE_IN[NOTE_PAPER_SIZE] * scale.paperPtPerIn;
  const widthPt = measureTextPt(DRAWING_FONTS['dm-mono-400'], DEMO_TAG_TEXT, sizePt);
  const items: DrawingItem[] = [];
  list.items.forEach((item, i) => {
    items.push(item);
    const key = item.objectId.toLowerCase();
    if (last.get(key) !== i) return;
    const box = drawingListBounds({ level: list.level, items: byObject.get(key)!, omitted: [] });
    if (box === null) return;
    items.push({
      kind: 'text',
      layer: 'demo',
      objectId: item.objectId,
      text: DEMO_TAG_TEXT,
      font: 'dm-mono-400',
      sizePt,
      widthPt,
      at: { x: (box.minX + box.maxX) / 2, y: (box.minY + box.maxY) / 2 },
      rotationDeg: 0,
      align: 'center',
    });
  });
  return { ...list, items, omitted: [...list.omitted] };
}
