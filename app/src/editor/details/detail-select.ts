// EZD-2115 (AC-EZD-2115-1, -2; S10 Controls Canvas click "Selects the smallest object; repeat clicks cycle outward
// (plan editor rule)", Canvas drag "Moves selection; attached leaders follow", Keynote bubble click "Selects the keynote
// and highlights its row", Keyboard Delete "delete selection"; vault/build/assumptions/EZD-2115.md): the detail
// canvas's selection over shapes and annotations (text, leader, dimension, keynote bubble). Pure; no React, no three.
// - Pick order under a point: keynote bubbles, then texts, dimensions and leaders (annotations sit over the drawing
//   and are the smallest marks), then shapes smallest first (detail-arrange clickPick). A repeat click on the same spot
//   moves to the next one, back to the first after the last.
// - Only objects on shown, unlocked layers are picked (the locked Architect reference layer's text stays put). A
//   keynote has no layer of its own: it goes with the layer of the leader that carries its bubble.
// - A move is one new DetailData on the 1/16" grain: shapes (their attached leaders' arrow ends follow), texts,
//   dimensions, keynote bubbles (the label ends of their leaders follow) and whole leaders.
// - A delete removes the selection as one new DetailData; a deleted keynote renumbers the rest 1…n (withoutKeynote).
import {
  DETAIL_LABEL_SIZE,
  DETAIL_SCALE_IN_PER_FT,
  DRAWING_FONTS,
  KEYNOTE_BUBBLE_EM,
  LINE_HEIGHT_EM,
  PAPER_SIZE_IN,
  measureTextPt,
  moveShapesBy,
  pointToGrain,
  shapesAt,
  withoutKeynote,
  type DetailData,
  type DetailShape,
  type PaperSize,
  type Point,
} from '@ezdraft/geometry';
import { deleteShapes, openLayers } from './detail-arrange';
import { dimensionAt } from './detail-annotate';

/** What a selected id names in the detail. */
export type PickKind = 'shape' | 'text' | 'leader' | 'dimension' | 'keynote';

export function kindOf(d: DetailData, id: string): PickKind | null {
  if (d.shapes.some((s) => s.id === id)) return 'shape';
  if (d.texts.some((t) => t.id === id)) return 'text';
  if (d.leaders.some((l) => l.id === id)) return 'leader';
  if (d.dimensions.some((m) => m.id === id)) return 'dimension';
  if (d.keynotes.some((k) => k.id === id)) return 'keynote';
  return null;
}

/** Detail inches per em of text at a paper size (paper × 12 ÷ scale, Settled "Text and dimension sizes"). */
export const emIn = (d: DetailData, size: PaperSize): number =>
  PAPER_SIZE_IN[size] * (12 / DETAIL_SCALE_IN_PER_FT[d.scale]);

/** A keynote bubble's radius in detail inches (its 1/8" number in a circle KEYNOTE_BUBBLE_EM ems wide). */
export const bubbleRadius = (d: DetailData): number =>
  KEYNOTE_BUBBLE_EM * emIn(d, DETAIL_LABEL_SIZE);

const FONT = DRAWING_FONTS['dm-mono-400'];

/**
 * The box a text covers, as drawn (detail-annotations textItems): each line centred on the position, lines stacked
 * downward by LINE_HEIGHT_EM. The architect's reference text (heightIn) is on its locked layer and never picked.
 */
export function textBox(
  d: DetailData,
  t: DetailData['texts'][number],
): { minX: number; minY: number; maxX: number; maxY: number } {
  const em = t.heightIn ?? emIn(d, t.paperSize);
  const lines = t.text.split('\n');
  const width = Math.max(...lines.map((s) => measureTextPt(FONT, s, 1) * em));
  return {
    minX: t.position.x - width / 2,
    maxX: t.position.x + width / 2,
    minY: t.position.y - (lines.length - 1) * LINE_HEIGHT_EM * em - em / 2,
    maxY: t.position.y + em / 2,
  };
}

const segDist = (p: Point, a: Point, b: Point): number => {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const l2 = vx * vx + vy * vy;
  const t = l2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * vx + (p.y - a.y) * vy) / l2));
  return Math.hypot(p.x - (a.x + vx * t), p.y - (a.y + vy * t));
};

/** The layer a keynote goes with: its bubble leader's layer; null when no leader carries its bubble. */
const keynoteLayer = (d: DetailData, id: string): string | null =>
  d.leaders.find((l) => l.keynoteId === id)?.layer ?? null;

/** The annotations under `p` on shown, unlocked layers, in pick order (bubbles, texts, dimensions, leaders). */
export function annotationsAt(d: DetailData, p: Point, tolerance: number): string[] {
  const open = openLayers(d);
  const out: string[] = [];
  const r = bubbleRadius(d);
  for (const k of d.keynotes) {
    if (k.bubble === null) continue;
    const layer = keynoteLayer(d, k.id);
    if (layer === null || !open.has(layer)) continue;
    if (Math.hypot(p.x - k.bubble.x, p.y - k.bubble.y) <= r + tolerance) out.push(k.id);
  }
  for (const t of d.texts) {
    if (!open.has(t.layer)) continue;
    const b = textBox(d, t);
    if (
      p.x >= b.minX - tolerance &&
      p.x <= b.maxX + tolerance &&
      p.y >= b.minY - tolerance &&
      p.y <= b.maxY + tolerance
    )
      out.push(t.id);
  }
  const dims = d.dimensions.filter((m) => open.has(m.layer));
  for (const m of dims) {
    if (dimensionAt({ ...d, dimensions: [m] }, p, tolerance, open) !== null) out.push(m.id);
  }
  for (const l of d.leaders) {
    if (!open.has(l.layer)) continue;
    for (let i = 0; i + 1 < l.points.length; i++)
      if (segDist(p, l.points[i]!, l.points[i + 1]!) <= tolerance) {
        out.push(l.id);
        break;
      }
  }
  return out;
}

/** Everything under `p` that a click may pick, in order: annotations, then shapes smallest first. */
export function objectsAt(d: DetailData, p: Point, tolerance: number): string[] {
  const open = openLayers(d);
  return [
    ...annotationsAt(d, p, tolerance),
    ...shapesAt(
      d.shapes.filter((s) => open.has(s.layer)),
      p,
      tolerance,
    ),
  ];
}

/**
 * The plan's click rule over shapes and annotations: the first object under the point; a repeat click (the one
 * selected object is under the point) moves to the next, back to the first after the last; null on empty space.
 */
export function pickAt(
  d: DetailData,
  at: Point,
  tolerance: number,
  selected: readonly string[],
): string | null {
  const under = objectsAt(d, at, tolerance);
  if (under.length === 0) return null;
  if (selected.length !== 1) return under[0]!;
  const i = under.indexOf(selected[0]!);
  return i === -1 ? under[0]! : under[(i + 1) % under.length]!;
}

/** Shift+click: the first object under the point joins the selection, or leaves it; empty space keeps it. */
export function shiftPickAt(
  d: DetailData,
  at: Point,
  tolerance: number,
  selected: readonly string[],
): string[] {
  const hit = pickAt(d, at, tolerance, []);
  if (hit === null) return [...selected];
  return selected.includes(hit) ? selected.filter((id) => id !== hit) : [...selected, hit];
}

const shift = (p: Point, dx: number, dy: number): Point =>
  pointToGrain({ x: p.x + dx, y: p.y + dy });

/**
 * The selection moved by (dx, dy), as one new detail; null when nothing selected moves.
 * - Shapes move with the leaders attached to them (their arrow ends follow, moveShapesBy).
 * - Texts move their position, dimensions all their points (the offset stays).
 * - A keynote moves its bubble; the label ends of the leaders to that keynote follow.
 * - A selected leader moves whole; a keynote's leader takes its bubble along. Its arrow end then sits where its shape no longer is, so it is a free arrow, unless
 *   its shape moves with it.
 */
export function moveSelection(
  d: DetailData,
  ids: readonly string[],
  dx: number,
  dy: number,
): DetailData | null {
  const set = new Set(ids);
  const shapeIds = d.shapes.filter((s) => set.has(s.id)).map((s) => s.id);
  const movedShapes = new Set(shapeIds);
  const leaderIds = new Set(d.leaders.filter((l) => set.has(l.id)).map((l) => l.id));
  // A keynote's bubble moves when the keynote or one of its leaders is selected (the bubble sits on the leader's end).
  const viaLeader = new Set(
    d.leaders.filter((l) => leaderIds.has(l.id) && l.keynoteId !== null).map((l) => l.keynoteId),
  );
  const keynoteIds = new Set(
    d.keynotes
      .filter((k) => (set.has(k.id) || viaLeader.has(k.id)) && k.bubble !== null)
      .map((k) => k.id),
  );
  const textMoves = d.texts.some((t) => set.has(t.id));
  const dimMoves = d.dimensions.some((m) => set.has(m.id));
  if (
    movedShapes.size === 0 &&
    leaderIds.size === 0 &&
    keynoteIds.size === 0 &&
    !textMoves &&
    !dimMoves
  )
    return null;
  // Shapes first: their attached leaders' arrow ends follow.
  const base = movedShapes.size === 0 ? d : (moveShapesBy(d, shapeIds, dx, dy) ?? d);
  return {
    ...base,
    texts: base.texts.map((t) =>
      set.has(t.id) ? { ...t, position: shift(t.position, dx, dy) } : t,
    ),
    dimensions: base.dimensions.map((m) =>
      set.has(m.id) ? { ...m, points: m.points.map((p) => shift(p, dx, dy)) } : m,
    ),
    keynotes: base.keynotes.map((k) =>
      keynoteIds.has(k.id) ? { ...k, bubble: shift(k.bubble!, dx, dy) } : k,
    ),
    leaders: base.leaders.map((l, i) => {
      const before = d.leaders[i]!;
      if (leaderIds.has(l.id)) {
        // The whole leader from where it was (its arrow end may have followed a moved shape already: not twice).
        const points = before.points.map((p) => shift(p, dx, dy));
        const keepsShape = before.attachedTo !== null && movedShapes.has(before.attachedTo);
        return { ...l, points, attachedTo: keepsShape ? l.attachedTo : null };
      }
      if (l.keynoteId !== null && keynoteIds.has(l.keynoteId)) {
        const points = [...l.points];
        points[points.length - 1] = shift(points[points.length - 1]!, dx, dy);
        return { ...l, points };
      }
      return l;
    }),
  };
}

/**
 * The selection deleted, as one new detail; null when nothing selected is in the detail. Shapes go with what hangs on
 * them (deleteShapes); a keynote goes with its bubble leaders and the rest renumber 1…n (withoutKeynote). A keynote
 * whose every bubble leader is deleted keeps its row and loses its bubble (nothing would draw it).
 */
export function deleteSelection(d: DetailData, ids: readonly string[]): DetailData | null {
  const set = new Set(ids);
  const known = ids.filter((id) => kindOf(d, id) !== null);
  if (known.length === 0) return null;
  let next = deleteShapes(d, ids) ?? d;
  next = {
    ...next,
    texts: next.texts.filter((t) => !set.has(t.id)),
    dimensions: next.dimensions.filter((m) => !set.has(m.id)),
    leaders: next.leaders.filter((l) => !set.has(l.id)),
  };
  for (const k of d.keynotes) if (set.has(k.id)) next = withoutKeynote(next, k.id);
  const carried = new Set(next.leaders.map((l) => l.keynoteId));
  return {
    ...next,
    keynotes: next.keynotes.map((k) =>
      k.bubble !== null && !carried.has(k.id) ? { ...k, bubble: null } : k,
    ),
  };
}

/**
 * The outline that shows a selected annotation on the canvas, as plain shapes for the renderer's selection lines: a
 * text's box, a leader's path, a dimension's measured points and line, a keynote's bubble.
 */
export function selectionOutline(d: DetailData, ids: readonly string[]): DetailShape[] {
  const set = new Set(ids);
  const open = openLayers(d);
  const base = { role: 'center' as const, layer: '' };
  const out: DetailShape[] = [];
  const shape = (s: Record<string, unknown>) =>
    out.push({ ...base, ...s } as unknown as DetailShape);
  for (const t of d.texts) {
    if (!set.has(t.id) || !open.has(t.layer)) continue;
    const b = textBox(d, t);
    shape({
      id: t.id,
      kind: 'rectangle',
      layer: t.layer,
      a: { x: b.minX, y: b.minY },
      b: { x: b.maxX, y: b.maxY },
    });
  }
  for (const l of d.leaders) {
    if (!set.has(l.id) || !open.has(l.layer)) continue;
    shape({ id: l.id, kind: 'polyline', layer: l.layer, points: l.points, closed: false });
  }
  for (const m of d.dimensions) {
    if (!set.has(m.id) || !open.has(m.layer)) continue;
    shape({ id: m.id, kind: 'polyline', layer: m.layer, points: m.points, closed: false });
  }
  const r = bubbleRadius(d);
  for (const k of d.keynotes) {
    if (!set.has(k.id) || k.bubble === null) continue;
    shape({
      id: k.id,
      kind: 'circle',
      layer: keynoteLayer(d, k.id) ?? '',
      center: k.bubble,
      radius: r,
    });
  }
  return out;
}
