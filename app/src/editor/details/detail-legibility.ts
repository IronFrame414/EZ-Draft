// EZD-809 (AC-EZD-809-1 "A leader ending on nothing shows the warning and 'Snap to blocking' fixes it."; S10 Validation
// "Warning when leaders cross each other", "Warning when labels sit on linework", "Leader N points to empty space with
// a snap fix"; S10 Decision 8 "the leader end is not on any object or linework within the snap tolerance (a setting
// under Defaults)"; vault/build/assumptions/EZD-809.md Settled "leader_snap_tolerance defaults to Not set", "The three
// checks", "Fix link and warning text"): a detail's legibility warnings. They are drawing-legibility notes, never
// code-check results.
// - Empty space: a leader's arrow end is farther than the Defaults row leader_snap_tolerance (paper inches; model
//   inches = paper × 12 ÷ scale) from every shape's line and inside no closed shape. Off while the row is Not set.
//   Its fix moves the end to the nearest point on the nearest shape's line and attaches the leader to that shape.
// - Crossing: two leaders' lines meet anywhere but at an end they share.
// - Label on linework: a text's or a leader label's box (the EZD-238 font metrics at its paper size) overlaps a
//   shape's line.
// Only shown layers count (a hidden layer neither draws nor prints). Pure; no React.
import type { MessageKey } from '../../server/messages/catalog';
import {
  DETAIL_LABEL_SIZE,
  DETAIL_SCALE_IN_PER_FT,
  DRAWING_FONTS,
  GAP_PAD_EM,
  LINE_HEIGHT_EM,
  PAPER_SIZE_IN,
  distanceToShape,
  insideShape,
  leaderLabel,
  measureTextPt,
  shapeSegments,
  type DetailData,
  type DetailLeader,
  type DetailShape,
  type PaperSize,
  type Point,
} from '@ezdraft/geometry';

export type EmptySpaceWarning = {
  kind: 'empty';
  id: string;
  leaderId: string;
  /** The leader's number: its keynote's number, else its place among the detail's leaders (1 first). */
  n: number;
  /** Where the marker sits: the leader's arrow end. */
  at: Point;
  /** Model inches from the end to the nearest shape's line; null when the detail has no shape. */
  distance: number | null;
  /** The snap fix; null when there is no shape to snap to. */
  fix: { to: Point; shapeId: string; partName: string | null } | null;
};
export type CrossingWarning = {
  kind: 'cross';
  id: string;
  a: number;
  b: number;
  /** Where the two leaders meet. */
  at: Point;
};
export type LabelWarning = {
  kind: 'label';
  id: string;
  /** The text or leader whose label sits on a line. */
  objectId: string;
  /** The label box's middle. */
  at: Point;
};
export type LegibilityWarning = EmptySpaceWarning | CrossingWarning | LabelWarning;

export type Legibility = {
  /** The empty-space check is off: the Defaults row leader_snap_tolerance is Not set. */
  leaderCheckOff: boolean;
  warnings: LegibilityWarning[];
};

export const NO_LEGIBILITY: Legibility = { leaderCheckOff: false, warnings: [] };

/** The Defaults row leader_snap_tolerance in paper inches; null while Not set (or not a number of 0 or more). */
export function leaderSnapTolerance(values: Readonly<Record<string, unknown>>): number | null {
  const v = values['leader_snap_tolerance'];
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null;
}

/** Model inches per paper inch at the detail's scale (NTS draws as 1 1/2" = 1'-0"). */
const modelPerPaper = (d: DetailData): number => 12 / DETAIL_SCALE_IN_PER_FT[d.scale];

function nearestOnSegment(p: Point, a: Point, b: Point): Point {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return { x: a.x + t * dx, y: a.y + t * dy };
}

/** The point of the shape's line nearest to p. */
export function nearestPointOnShape(s: DetailShape, p: Point): Point {
  if (s.kind === 'circle') {
    const l = Math.hypot(p.x - s.center.x, p.y - s.center.y);
    if (l === 0) return { x: s.center.x + s.radius, y: s.center.y };
    return {
      x: s.center.x + ((p.x - s.center.x) / l) * s.radius,
      y: s.center.y + ((p.y - s.center.y) / l) * s.radius,
    };
  }
  let best: Point = p;
  let bestD = Infinity;
  for (const [a, b] of shapeSegments(s)) {
    const q = nearestOnSegment(p, a, b);
    const dist = Math.hypot(p.x - q.x, p.y - q.y);
    if (dist < bestD) {
      bestD = dist;
      best = q;
    }
  }
  return best;
}

/**
 * Settled "Fix link and warning text" (board "Snap to blocking" for the part "2x8 blocking"): a part's name less its
 * leading size words (the words with a digit in them); the whole name when nothing else is left.
 */
export function snapName(partName: string): string {
  const words = partName.trim().split(/\s+/);
  let i = 0;
  while (i < words.length && /\d/.test(words[i]!)) i++;
  const rest = words.slice(i).join(' ');
  return rest === '' ? partName.trim() : rest;
}

const leaderNumber = (d: DetailData, l: DetailLeader, index: number): number =>
  (l.keynoteId === null ? undefined : d.keynotes.find((k) => k.id === l.keynoteId)?.number) ??
  index + 1;

const samePoint = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const EPS = 1e-9;

/** Where segments ab and cd meet (the middle of a shared run when they lie along each other); null when they do not. */
export function segmentsMeet(a: Point, b: Point, c: Point, d: Point): Point | null {
  const r = { x: b.x - a.x, y: b.y - a.y };
  const s = { x: d.x - c.x, y: d.y - c.y };
  const cross = r.x * s.y - r.y * s.x;
  const ac = { x: c.x - a.x, y: c.y - a.y };
  if (Math.abs(cross) > EPS) {
    const t = (ac.x * s.y - ac.y * s.x) / cross;
    const u = (ac.x * r.y - ac.y * r.x) / cross;
    if (t < -EPS || t > 1 + EPS || u < -EPS || u > 1 + EPS) return null;
    // An end that lies on the other line is returned exactly, so a shared end compares equal.
    if (Math.abs(t) <= EPS) return a;
    if (Math.abs(t - 1) <= EPS) return b;
    if (Math.abs(u) <= EPS) return c;
    if (Math.abs(u - 1) <= EPS) return d;
    return { x: a.x + r.x * t, y: a.y + r.y * t };
  }
  // Parallel: they meet only when on one line and overlapping.
  if (Math.abs(ac.x * r.y - ac.y * r.x) > EPS) return null;
  const len2 = r.x * r.x + r.y * r.y;
  if (len2 === 0) return null;
  const tc = (ac.x * r.x + ac.y * r.y) / len2;
  const td = ((d.x - a.x) * r.x + (d.y - a.y) * r.y) / len2;
  const lo = Math.max(0, Math.min(tc, td));
  const hi = Math.min(1, Math.max(tc, td));
  if (lo > hi + EPS) return null;
  if (hi - lo <= EPS) {
    // They touch at one point: an end of each.
    for (const p of [a, b]) for (const q of [c, d]) if (samePoint(p, q)) return p;
    return { x: a.x + r.x * lo, y: a.y + r.y * lo };
  }
  const mid = (lo + hi) / 2;
  return { x: a.x + r.x * mid, y: a.y + r.y * mid };
}

const endsOf = (l: DetailLeader): Point[] => [l.points[0]!, l.points[l.points.length - 1]!];

/** Where two leaders cross, other than at an end they share; null when they do not. */
function crossingOf(a: DetailLeader, b: DetailLeader): Point | null {
  const shared = endsOf(a).filter((p) => endsOf(b).some((q) => samePoint(p, q)));
  for (let i = 0; i + 1 < a.points.length; i++)
    for (let j = 0; j + 1 < b.points.length; j++) {
      const at = segmentsMeet(a.points[i]!, a.points[i + 1]!, b.points[j]!, b.points[j + 1]!);
      if (at !== null && !shared.some((p) => samePoint(p, at))) return at;
    }
  return null;
}

type TextBox = { objectId: string; at: Point; halfW: number; halfH: number };

const FONT = DRAWING_FONTS['dm-mono-400'];

/** A line of text's box in model inches: its width by the font metrics, one em high, about its middle. */
function boxOf(
  d: DetailData,
  objectId: string,
  text: string,
  size: PaperSize,
  at: Point,
): TextBox {
  const em = PAPER_SIZE_IN[size] * modelPerPaper(d);
  return { objectId, at, halfW: (measureTextPt(FONT, text, 1) * em) / 2, halfH: em / 2 };
}

/** The label boxes on shown layers, as detail-annotations.ts draws them: each text line, and each leader's label. */
function labelBoxes(d: DetailData, shown: ReadonlySet<string>): TextBox[] {
  const out: TextBox[] = [];
  for (const l of d.leaders) {
    if (!shown.has(l.layer)) continue;
    // A keynote's number sits in its bubble, not beside the line.
    if (l.keynoteId !== null && d.keynotes.some((k) => k.id === l.keynoteId)) continue;
    const label = leaderLabel(d, l);
    if (label.length === 0) continue;
    const end = l.points[0]!;
    const last = l.points[l.points.length - 1]!;
    const box = boxOf(d, l.id, label, DETAIL_LABEL_SIZE, last);
    const side = last.x >= end.x ? 1 : -1;
    const em = box.halfH * 2;
    out.push({ ...box, at: { x: last.x + side * (box.halfW + GAP_PAD_EM * em), y: last.y } });
  }
  for (const t of d.texts) {
    // EZD-912: the architect's copied text (Architect reference layer) is background, not one of the detail's labels.
    if (!shown.has(t.layer) || t.heightIn !== undefined) continue;
    const em = PAPER_SIZE_IN[t.paperSize] * modelPerPaper(d);
    t.text.split('\n').forEach((line, i) => {
      if (line.length === 0) return;
      out.push(
        boxOf(d, t.id, line, t.paperSize, {
          x: t.position.x,
          y: t.position.y - i * LINE_HEIGHT_EM * em,
        }),
      );
    });
  }
  return out;
}

/** Does segment ab pass through the box (Liang-Barsky clip)? */
function segmentInBox(a: Point, b: Point, box: TextBox): boolean {
  let t0 = 0;
  let t1 = 1;
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const edges: [number, number][] = [
    [-dx, a.x - (box.at.x - box.halfW)],
    [dx, box.at.x + box.halfW - a.x],
    [-dy, a.y - (box.at.y - box.halfH)],
    [dy, box.at.y + box.halfH - a.y],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return false;
      continue;
    }
    const r = q / p;
    if (p < 0) {
      if (r > t1) return false;
      if (r > t0) t0 = r;
    } else {
      if (r < t0) return false;
      if (r < t1) t1 = r;
    }
  }
  return true;
}

/**
 * The detail's legibility warnings: empty-space leaders first (in leader order), then crossings, then labels on
 * linework. `tolerance` is the Defaults row leader_snap_tolerance in paper inches; null (Not set) turns the
 * empty-space check off, and `leaderCheckOff` says so.
 */
export function legibilityOf(d: DetailData, tolerance: number | null): Legibility {
  const shown = new Set(d.layers.filter((l) => l.visible).map((l) => l.id));
  const shapes = d.shapes.filter((s) => shown.has(s.layer));
  const leaders = d.leaders
    .map((l, i) => ({ l, n: leaderNumber(d, l, i) }))
    .filter(({ l }) => shown.has(l.layer));
  const warnings: LegibilityWarning[] = [];

  if (tolerance !== null) {
    const reach = tolerance * modelPerPaper(d);
    for (const { l, n } of leaders) {
      const end = l.points[0]!;
      let nearest: DetailShape | null = null;
      let distance = Infinity;
      let on = false;
      for (const s of shapes) {
        const dist = distanceToShape(s, end);
        if (dist < distance) {
          distance = dist;
          nearest = s;
        }
        if (dist <= reach || insideShape(s, end)) {
          on = true;
          break;
        }
      }
      if (on) continue;
      const part =
        nearest === null ? undefined : d.parts.find((p) => p.shapeIds.includes(nearest.id));
      warnings.push({
        kind: 'empty',
        id: `empty:${l.id}`,
        leaderId: l.id,
        n,
        at: end,
        distance: nearest === null ? null : distance,
        fix:
          nearest === null
            ? null
            : {
                to: nearestPointOnShape(nearest, end),
                shapeId: nearest.id,
                partName: part === undefined ? null : snapName(part.name),
              },
      });
    }
  }

  for (let i = 0; i < leaders.length; i++)
    for (let j = i + 1; j < leaders.length; j++) {
      const a = leaders[i]!;
      const b = leaders[j]!;
      const at = crossingOf(a.l, b.l);
      if (at !== null)
        warnings.push({ kind: 'cross', id: `cross:${a.l.id}:${b.l.id}`, a: a.n, b: b.n, at });
    }

  const segments = shapes.flatMap((s) => shapeSegments(s));
  const flagged = new Set<string>();
  for (const box of labelBoxes(d, shown)) {
    if (flagged.has(box.objectId)) continue;
    if (segments.some(([a, b]) => segmentInBox(a, b, box))) {
      flagged.add(box.objectId);
      warnings.push({ kind: 'label', id: `label:${box.objectId}`, objectId: box.objectId, at: box.at });
    }
  }

  return { leaderCheckOff: tolerance === null, warnings };
}

/**
 * The empty-space warning's fix ("Snap to blocking"): the leader's arrow end moved to the nearest point on the
 * nearest shape's line, and the leader attached to that shape so it follows it. Null when the warning has no fix or
 * its leader is gone.
 */
export function snapLeader(d: DetailData, w: LegibilityWarning): DetailData | null {
  if (w.kind !== 'empty' || w.fix === null) return null;
  const fix = w.fix;
  if (!d.leaders.some((l) => l.id === w.leaderId)) return null;
  return {
    ...d,
    leaders: d.leaders.map((l) =>
      l.id === w.leaderId
        ? { ...l, points: [fix.to, ...l.points.slice(1)], attachedTo: fix.shapeId }
        : l,
    ),
  };
}

/** A warning's title: "Leader {n} points to empty space", "Leaders {a} and {b} cross", "Label sits on linework". */
export function warningTitle(w: LegibilityWarning): {
  key: MessageKey;
  params?: Record<string, number>;
} {
  if (w.kind === 'empty') return { key: 'office.detail.warning.empty', params: { n: w.n } };
  if (w.kind === 'cross') return { key: 'office.detail.warning.cross', params: { a: w.a, b: w.b } };
  return { key: 'office.detail.warning.label' };
}
