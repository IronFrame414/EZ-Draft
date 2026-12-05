// EZD-811 (S03 Detail callout "Place a callout bubble linked to a detail; click an existing bubble to open the detail",
// "Draw a section line to start a 'cut from the model' detail"; vault/build/assumptions/EZD-811.md Settled "X on the
// plan both places a callout (S03) and opens the editor (S10)"): the Detail callout tool's pointer steps. Pure: no
// React, no DOM, no model writes.
// - A click on an existing bubble opens its detail (any viewer; read-only where editing is not allowed).
// - Any other click places a bubble there and opens New detail (needs editing on).
// - A press, drag and lift draws a section line from the press to the lift and opens New detail with Cut from model
//   chosen (needs editing on).
// - Esc drops a started line, else ends the tool.
// Gesture and bubble hit size: Open rows in vault/build/assumptions/EZD-811.md.
import { SHEET_ANNOTATION_SCALE, type DetailCalloutData, type Point } from '@ezdraft/geometry';
import { CALLOUT_RADIUS_PAPER_IN } from '@ezdraft/geometry/detail';

/** A press that moves less than this (screen px) before its lift is a click. */
export const CALLOUT_DRAG_PX = 6;

/** A bubble's radius in model inches: its paper radius at the plan's sheet scale (1/4" = 1'-0"). */
export const CALLOUT_HIT_IN =
  CALLOUT_RADIUS_PAPER_IN * SHEET_ANNOTATION_SCALE.paperPtPerIn * SHEET_ANNOTATION_SCALE.modelInPerPt;

export type CalloutToolState = {
  press: { at: Point; screen: Point } | null;
  at: Point | null;
};

export type CalloutInput =
  | { type: 'down'; at: Point; screen: Point }
  | { type: 'move'; at: Point }
  | { type: 'up'; at: Point; screen: Point }
  | { type: 'cancel' }
  | { type: 'escape' };

export type CalloutAsk =
  | { kind: 'open'; detailId: string }
  | { kind: 'bubble'; at: Point }
  | { kind: 'section'; a: Point; b: Point };

export type CalloutStep = { state: CalloutToolState; ask: CalloutAsk | null; exit: boolean };

export const initialCalloutState = (): CalloutToolState => ({ press: null, at: null });

/** The callout whose bubble holds `at`, nearest first; null when none does. */
export function bubbleAt(
  callouts: readonly { id: string; data: DetailCalloutData }[],
  at: Point,
): { id: string; data: DetailCalloutData } | null {
  let best: { id: string; data: DetailCalloutData } | null = null;
  let bestD = Infinity;
  for (const c of callouts) {
    const p = c.data.geometry.points[0];
    if (p === undefined) continue;
    const d = Math.hypot(p.x - at.x, p.y - at.y);
    if (d <= CALLOUT_HIT_IN && d < bestD) {
      best = c;
      bestD = d;
    }
  }
  return best;
}

export function reduceCallout(
  s: CalloutToolState,
  i: CalloutInput,
  o: { callouts: readonly { id: string; data: DetailCalloutData }[]; canPlace: boolean },
): CalloutStep {
  const none = (state: CalloutToolState): CalloutStep => ({ state, ask: null, exit: false });
  if (i.type === 'escape')
    return s.press !== null ? none(initialCalloutState()) : { state: s, ask: null, exit: true };
  if (i.type === 'cancel') return none(initialCalloutState());
  if (i.type === 'move') return none({ ...s, at: i.at });
  if (i.type === 'down') return none({ press: { at: i.at, screen: i.screen }, at: i.at });
  const p = s.press;
  if (p === null) return none(s);
  const done = initialCalloutState();
  const dragged = Math.hypot(i.screen.x - p.screen.x, i.screen.y - p.screen.y) >= CALLOUT_DRAG_PX;
  if (!dragged) {
    const hit = bubbleAt(o.callouts, p.at);
    if (hit !== null) return { state: done, ask: { kind: 'open', detailId: hit.data.attributes.detailId }, exit: false };
    return { state: done, ask: o.canPlace ? { kind: 'bubble', at: p.at } : null, exit: false };
  }
  return { state: done, ask: o.canPlace ? { kind: 'section', a: p.at, b: i.at } : null, exit: false };
}
