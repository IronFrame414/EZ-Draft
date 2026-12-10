// EZD-1216 (Q-0782 "simple pen is all they need": freehand strokes in one colour and width with Undo and Clear, plus a
// typed note; vault/build/assumptions/EZD-1216.md Settled "Client pen markup: where it is stored", "The pen on the
// phone"): the client's pen. A stroke is a list of points [x, y], fractions 0-1 of the shown image (render preview or
// sheet page image). At most 50 strokes of at most 2,000 points each; the server refuses more (the database checks it
// too, 20261210010000_client_pen_markup.sql). No shapes, colours or eraser: one colour (--ez-red) and one width.
export type StrokePoint = [number, number];
export type Stroke = StrokePoint[];

/** Settled "where it is stored": at most 50 strokes in one markup. */
export const STROKE_MAX = 50;
/** Settled "where it is stored": at most 2,000 points in one stroke. */
export const STROKE_POINTS_MAX = 2000;
/** Settled "where it is stored": the pen is 3 px wide at 100% zoom, one width only. */
export const PEN_WIDTH_PX = 3;
/** Settled "where it is stored": the pen's one colour. */
export const PEN_COLOR = 'var(--ez-red)';
/** Points are kept to 4 decimals (a 1/10,000 of the image; under a pixel of a 1,600 px preview) so a full markup
 * stays within the route's body limit. */
const ROUND = 10_000;
/** A move shorter than this many screen pixels adds no point (keeps strokes small; the line looks the same). */
export const STROKE_STEP_PX = 2;

/** True for a stroke list the server takes: 1 to 50 strokes, each 1 to 2,000 points [x, y] in 0..1. */
export function strokesValid(strokes: unknown): strokes is Stroke[] {
  if (!Array.isArray(strokes) || strokes.length < 1 || strokes.length > STROKE_MAX) return false;
  return strokes.every(
    (s) =>
      Array.isArray(s) &&
      s.length >= 1 &&
      s.length <= STROKE_POINTS_MAX &&
      s.every(
        (p) =>
          Array.isArray(p) &&
          p.length === 2 &&
          p.every((v) => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1),
      ),
  );
}

/** A pointer position inside a box as a stroke point: fractions 0-1, clamped and rounded to 4 decimals. */
export function strokePoint(
  at: { x: number; y: number },
  box: { left: number; top: number; width: number; height: number },
): StrokePoint | null {
  if (box.width <= 0 || box.height <= 0) return null;
  const clamp = (v: number) => Math.round(Math.min(1, Math.max(0, v)) * ROUND) / ROUND;
  return [clamp((at.x - box.left) / box.width), clamp((at.y - box.top) / box.height)];
}

/** The pen's draft: the strokes drawn so far, the newest last. */
export type PenDraft = { strokes: Stroke[] };

/** Starts a stroke at `p`; refused (unchanged) at 50 strokes. */
export function penStart(d: PenDraft, p: StrokePoint): PenDraft {
  if (d.strokes.length >= STROKE_MAX) return d;
  return { strokes: [...d.strokes, [p]] };
}

/** Adds `p` to the newest stroke; a stroke stops growing at 2,000 points. */
export function penExtend(d: PenDraft, p: StrokePoint): PenDraft {
  const last = d.strokes.at(-1);
  if (last === undefined || last.length >= STROKE_POINTS_MAX) return d;
  return { strokes: [...d.strokes.slice(0, -1), [...last, p]] };
}

/** Undo: removes only the newest stroke. */
export function penUndo(d: PenDraft): PenDraft {
  return { strokes: d.strokes.slice(0, -1) };
}

/** Clear: removes every stroke. */
export function penClear(): PenDraft {
  return { strokes: [] };
}

/** An SVG polyline's points for a stroke in a box `width` by `height` (a one-point stroke is drawn as a dot). */
export function strokePath(stroke: Stroke, width: number, height: number): string {
  const pts = stroke.length === 1 ? [stroke[0]!, stroke[0]!] : stroke;
  return pts.map(([x, y]) => `${+(x * width).toFixed(2)},${+(y * height).toFixed(2)}`).join(' ');
}
