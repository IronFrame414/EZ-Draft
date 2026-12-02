// EZD-903 (S11 Decisions 2 "Alignment"; S11 "Aligned readout"; AC-EZD-903-1; vault/build/assumptions/EZD-903.md
// Settled "What two-point align is", "Aligned readout"): the alignment of an architect reference, without React.
// - Two points: reference points P1, P2 (the file's inches) and model points M1, M2 (plan inches). Rigid: P1 goes
//   exactly to M1; the rotation is the angle from (P2 - P1) to (M2 - M1); scale comes only from the file's units.
//   The residual is |T(P2) - M2|, what is left over when the two spans differ in length.
// - One point: P1 goes to M1 with a typed rotation (degrees, counter-clockwise positive); the residual is 0.
// - Stored as reference_drawing.alignment { method, offset_x, offset_y, rotation_deg, residual_in }; a file point p
//   goes to the plan at R(rotation_deg) * p + (offset_x, offset_y).
import { formatLength, parseLength } from '@ezdraft/geometry';
import type { ReferencePlacement } from '../../editor/plan/scene';

export type Pt = { x: number; y: number };

export type AlignMethod = 'two_point' | 'one_point';

export type ReferenceAlignment = {
  method: AlignMethod;
  offset_x: number;
  offset_y: number;
  rotation_deg: number;
  residual_in: number;
};

/** 03g tolerance (Q-0507): two lengths are equal within 1/64", inclusive. */
export const ALIGN_TOLERANCE_IN = 1 / 64;

/** A rotation in (-180, 180]; tiny float noise is cleared to the nearest 1e-9 degree. */
export function normalizeDegrees(deg: number): number {
  let d = deg % 360;
  if (d <= -180) d += 360;
  if (d > 180) d -= 360;
  const r = Math.round(d * 1e9) / 1e9;
  return r === 0 ? 0 : r;
}

function rotate(p: Pt, deg: number): Pt {
  const t = (deg * Math.PI) / 180;
  const c = Math.cos(t);
  const s = Math.sin(t);
  return { x: c * p.x - s * p.y, y: s * p.x + c * p.y };
}

/** A file point placed on the plan by the alignment (identity when null). */
export function applyAlignment(a: ReferenceAlignment | null, p: Pt): Pt {
  if (a === null) return { x: p.x, y: p.y };
  const r = rotate(p, a.rotation_deg);
  return { x: r.x + a.offset_x, y: r.y + a.offset_y };
}

/** The placement the plan draws with (scene.ts ReferencePlacement). */
export function placementOf(a: ReferenceAlignment | null): ReferencePlacement | null {
  return a === null ? null : { x: a.offset_x, y: a.offset_y, rotationDeg: a.rotation_deg };
}

/** One point: P1 on M1 with the typed rotation. */
export function onePointAlignment(p1: Pt, m1: Pt, rotationDeg: number): ReferenceAlignment {
  const rotation = normalizeDegrees(rotationDeg);
  const r = rotate(p1, rotation);
  return {
    method: 'one_point',
    offset_x: m1.x - r.x,
    offset_y: m1.y - r.y,
    rotation_deg: rotation,
    residual_in: 0,
  };
}

/**
 * Two points: P1 on M1, turned so P1→P2 lies along M1→M2. Null when either pair is the same point (no direction).
 */
export function twoPointAlignment(p1: Pt, p2: Pt, m1: Pt, m2: Pt): ReferenceAlignment | null {
  const px = p2.x - p1.x;
  const py = p2.y - p1.y;
  const mx = m2.x - m1.x;
  const my = m2.y - m1.y;
  if (Math.hypot(px, py) === 0 || Math.hypot(mx, my) === 0) return null;
  const rotation = normalizeDegrees(((Math.atan2(my, mx) - Math.atan2(py, px)) * 180) / Math.PI);
  const one = onePointAlignment(p1, m1, rotation);
  const t2 = applyAlignment(one, p2);
  return {
    ...one,
    method: 'two_point',
    residual_in: Math.hypot(t2.x - m2.x, t2.y - m2.y),
  };
}

/** Whether two plan points are the same point within 1/64" (inclusive). */
export function samePoint(a: Pt, b: Pt): boolean {
  return Math.hypot(a.x - b.x, a.y - b.y) <= ALIGN_TOLERANCE_IN + 1e-9;
}

/** The stored value as the editor reads it (the route's answer); anything else is "not aligned". */
export function alignmentOf(v: unknown): ReferenceAlignment | null {
  const a = v as Partial<Record<keyof ReferenceAlignment, unknown>> | null;
  if (a === null || typeof a !== 'object') return null;
  if (a.method !== 'two_point' && a.method !== 'one_point') return null;
  const nums = [a.offset_x, a.offset_y, a.rotation_deg, a.residual_in];
  if (!nums.every((n) => typeof n === 'number' && Number.isFinite(n))) return null;
  return {
    method: a.method,
    offset_x: a.offset_x as number,
    offset_y: a.offset_y as number,
    rotation_deg: a.rotation_deg as number,
    residual_in: a.residual_in as number,
  };
}

/** A rotation as the readout and the field show it: at most two decimals, no trailing zeros. */
export function rotationText(deg: number): string {
  const r = Math.round(deg * 100) / 100;
  return String(r === 0 ? 0 : r);
}

/** A signed plan length as the offset fields show it (feet and inches to 1/16"). */
export function signedLengthText(inches: number): string {
  const sign = inches < -1 / 32 ? '-' : '';
  return `${sign}${formatLength(Math.abs(inches), 16)}`;
}

/** A typed signed length (a leading minus, then any length the length boxes read), to the nearest 1/16". */
export function readSignedLength(text: string): number | null {
  const s = text.trim();
  const negative = s.startsWith('-');
  const r = parseLength(negative ? s.slice(1) : s, 'other');
  if (!r.ok) return null;
  return negative ? -r.inches : r.inches;
}

/** A typed rotation in degrees (a plain number, an optional ° sign), in (-180, 180]. */
export function readRotation(text: string): number | null {
  const s = text.trim().replace(/°$/, '').trim();
  if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
  const v = Number(s);
  return Number.isFinite(v) ? normalizeDegrees(v) : null;
}

/**
 * The "Aligned" readout (Settled "Aligned readout"): "Not aligned"; "2 points · {residual} offset"; "1 point ·
 * {rotation}° · {residual} offset". The residual is a length to 1/16".
 */
export function alignedReadout(
  a: ReferenceAlignment | null,
):
  | { key: 'office.reference.not_aligned' }
  | { key: 'office.reference.aligned_two'; params: { residual: string } }
  | { key: 'office.reference.aligned_one'; params: { rotation: string; residual: string } } {
  if (a === null) return { key: 'office.reference.not_aligned' };
  const residual = formatLength(Math.max(0, a.residual_in), 16);
  return a.method === 'two_point'
    ? { key: 'office.reference.aligned_two', params: { residual } }
    : {
        key: 'office.reference.aligned_one',
        params: { rotation: rotationText(a.rotation_deg), residual },
      };
}
