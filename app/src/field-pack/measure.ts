// EZD-1406 (S17 Controls "Plan canvas: tap point | Sets point A, then B; snaps to walls, corners and cabinets. A third
// tap starts a new measurement", "Plan canvas: drag point | Moves a placed point; value updates live", "Measured value
// field", "Measurement readout ... delta pill", "Tolerance notice ... Shown only when exceeded"; States "Within
// tolerance: delta pill neutral, no notice" / "Over tolerance: amber delta and notice"; Validation "Measured vs drawing
// delta compared to the company tolerance"; vault/build/assumptions/EZD-1406.md Settled rows): the Measure tab's rules,
// pure. A point snaps as EZD-231's measure does (corner, then side middle, then side, within 10 px); the drawing value
// is the span between the two points in the issue's model; the measured value is what is typed (Q-0561), else that
// span; a delta over the tolerance (greater than, not equal) is amber with the notice. Lengths show to 1/16" (Q-0568).
import { formatLength, parseLength } from '@ezdraft/geometry';
import type { MeasureTarget } from './types';

export type Pt = { x: number; y: number };
/**
 * A placed point: where it is (model inches, y up), the targets it is a corner of and the targets whose outline it
 * lies on (side cabinets share corners, so a point can be on several; a free point is on none).
 */
export type MeasurePoint = { at: Pt; corners: string[]; on: string[] };
export type MeasurePoints = { a: MeasurePoint | null; b: MeasurePoint | null };

export const NO_POINTS: MeasurePoints = { a: null, b: null };
// EZD-231's snap capture (geometry SNAP_CAPTURE_PX), in screen pixels.
export const SNAP_CAPTURE_PX = 10;
// A delta exactly at the tolerance is within it; this keeps float noise in the span from tipping it over. Also how
// near a point must be to a corner or side to be on it.
const EPS_IN = 1e-6;

type Candidate = { at: Pt; dist: number };

function vertices(t: MeasureTarget): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i + 1 < t.outline.length; i += 2) out.push({ x: t.outline[i]!, y: t.outline[i + 1]! });
  return out;
}

function nearestOnSegment(a: Pt, b: Pt, c: Pt): Pt {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const k = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((c.x - a.x) * dx + (c.y - a.y) * dy) / len2));
  return { x: a.x + k * dx, y: a.y + k * dy };
}

const dist = (a: Pt, b: Pt) => Math.hypot(a.x - b.x, a.y - b.y);

/**
 * The snapped point for a tap at `cursor` (model inches): the nearest corner within `radius`, else the nearest side
 * middle, else the nearest point on a side, else the tap itself with no target.
 */
export function snapPoint(targets: readonly MeasureTarget[], cursor: Pt, radius: number): MeasurePoint {
  let corner: Candidate | null = null;
  let middle: Candidate | null = null;
  let side: Candidate | null = null;
  const better = (best: Candidate | null, at: Pt): Candidate | null => {
    const d = dist(at, cursor);
    if (d > radius) return best;
    return best === null || d < best.dist ? { at, dist: d } : best;
  };
  for (const t of targets) {
    const v = vertices(t);
    for (let i = 0; i < v.length; i++) {
      const p = v[i]!;
      const q = v[(i + 1) % v.length]!;
      corner = better(corner, p);
      middle = better(middle, { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
      side = better(side, nearestOnSegment(p, q, cursor));
    }
  }
  const won = corner ?? middle ?? side;
  return won === null ? { at: { x: cursor.x, y: cursor.y }, corners: [], on: [] } : placeAt(targets, won.at);
}

/** A point at `at` with the targets it is a corner of and the targets it lies on. */
export function placeAt(targets: readonly MeasureTarget[], at: Pt): MeasurePoint {
  const corners: string[] = [];
  const on: string[] = [];
  for (const t of targets) {
    const v = vertices(t);
    if (v.some((p) => dist(p, at) <= EPS_IN)) corners.push(t.id);
    for (let i = 0; i < v.length; i++) {
      if (dist(nearestOnSegment(v[i]!, v[(i + 1) % v.length]!, at), at) <= EPS_IN) {
        on.push(t.id);
        break;
      }
    }
  }
  return { at: { x: at.x, y: at.y }, corners, on };
}

/** A tap: sets A, then B; a third tap starts a new measurement at A. */
export function tapPoints(s: MeasurePoints, p: MeasurePoint): MeasurePoints {
  if (s.a === null || s.b !== null) return { a: p, b: null };
  return { a: s.a, b: p };
}

/** A placed point dragged to `p`. */
export function dragPoint(s: MeasurePoints, which: 'a' | 'b', p: MeasurePoint): MeasurePoints {
  return which === 'a' ? { ...s, a: p } : { ...s, b: p };
}

/** The drawing value: the span between A and B in the issue's model; null until both are set. */
export function drawingSpan(s: MeasurePoints): number | null {
  return s.a === null || s.b === null ? null : dist(s.a.at, s.b.at);
}

/**
 * The object both points snapped to, or null: one both are corners of (a cabinet box measured corner to corner, even
 * where its neighbours share those corners), else one whose outline both lie on.
 */
export function measuredTarget(s: MeasurePoints): string | null {
  if (s.a === null || s.b === null) return null;
  const both = (x: string[], y: string[]) => x.find((id) => y.some((o) => o.toLowerCase() === id.toLowerCase()));
  return both(s.a.corners, s.b.corners) ?? both(s.a.on, s.b.on) ?? null;
}

/** The typed measured value (Q-0561): inches, null while empty (the span stands), or 'refused'. */
export function readMeasured(text: string): number | null | 'refused' {
  if (text.trim() === '') return null;
  const r = parseLength(text, 'other');
  return r.ok ? r.inches : 'refused';
}

export type Comparison = { measured: number; drawing: number; delta: number; over: boolean };

/** Measured against drawing: the delta (measured − drawing) and whether it is over the tolerance (greater than). */
export function compare(drawing: number, measured: number, tolerance: number): Comparison {
  const delta = measured - drawing;
  return { measured, drawing, delta, over: Math.abs(delta) > tolerance + EPS_IN };
}

// Below 4' a length reads in inches, as the board's 36 1/4" and Drawing 36"; from 4' on, feet and inches (03g).
const INCHES_BELOW_IN = 48;

/** A length to 1/16": inches below 4' (36 1/4"), feet and inches from 4' (12' 6 1/2"). */
export function formatMeasure(inches: number): string {
  const v = Math.abs(inches);
  const sixteenths = Math.floor(v * 16 + 0.5 + EPS_IN);
  if (sixteenths >= INCHES_BELOW_IN * 16) return formatLength(v, 16);
  const whole = Math.floor(sixteenths / 16);
  let num = sixteenths - whole * 16;
  let den = 16;
  while (num > 0 && num % 2 === 0) {
    num /= 2;
    den /= 2;
  }
  const fraction = num > 0 ? `${num}/${den}` : '';
  if (whole === 0 && fraction !== '') return `${fraction}"`;
  return `${whole}${fraction ? ` ${fraction}` : ''}"`;
}

/** The delta pill: signed, to 1/16" ("+1/4"", "−1/8"", "0""). */
export function formatDelta(delta: number): string {
  const text = formatMeasure(delta);
  if (Math.floor(Math.abs(delta) * 16 + 0.5 + EPS_IN) === 0) return text;
  return `${delta > 0 ? '+' : '−'}${text}`;
}
