// EZD-805 (S10 Controls Tool: Text, Keynote, Leader, Dimension, Break; Canvas drag "Moves selection; attached leaders
// follow"; S10 Validation "Text prints at fixed sizes", "dims and leaders thinnest"; vault/build/assumptions/EZD-805.md
// Settled "Text and dimension sizes", "Dimension kinds", "Leader and keynote", "Break"; Q-0207; Q-0664; Q-0667): a
// detail's annotations as pure data edits and drawing items.
// - A leader's points run from its arrow end (points[0], on the object it is attached to) to its label end. Its
//   `attachedTo` names the shape the end sits on; moving that shape moves the end by the same amount (the end keeps its
//   offset from the shape), so moving a part moves its attached leaders (AC-EZD-805-1). The label end stays put.
// - Labels: typed text, the part's name (`partId`), or a keynote number (`keynoteId`, drawn as the keynote's bubble).
// - Keynotes number 1…n and renumber after a delete; a deleted keynote's bubble leader goes with it.
// - Dimensions: linear (two points and an offset), angular (vertex, then a point on each leg; the offset is the arc's
//   radius) and spacing (two like shapes' centres, read "{distance} o.c."); thickness is a linear dimension across a
//   closed shape. Lengths round to the Defaults row detail_dimension_rounding (1/16" by default) and read in inches.
// - A break is a straight line with the standard zigzag at its middle.
// Text is at a fixed paper size (notes 3/32", labels and dimensions 1/8"); model size = paper × 12 ÷ scale through
// the AnnotationScale the caller passes. Every annotation draws on the thinnest pen (the `dimension` role, 0.13 mm).
// Pure; no DOM.
import type { AnnotationScale } from '../dimensions/items';
import {
  ARROW_DEG,
  ARROW_EM,
  GAP_PAD_EM,
  LINE_HEIGHT_EM,
  TICK_HALF_EM,
  UNDERLINE_EM,
} from '../dimensions/items';
import type {
  DetailBreak,
  DetailData,
  DetailDimension,
  DetailLeader,
  DetailShape,
  DetailText,
  PaperSize,
  Point,
} from '../schema';
import { PAPER_SIZE_IN } from '../schema';
import { add, clamp, sub } from '../vec';
import { closedShapePolygon } from './detail-hatch';
import { mirrorShape, moveShape, pointToGrain, shapeBox } from './detail-shapes';
import { DRAWING_FONTS, measureTextPt } from './text';
import type { DrawingItem } from './types';

/** Settled "Text and dimension sizes": notes 3/32"; labels and dimension text 1/8". */
export const DETAIL_NOTE_SIZE: PaperSize = '3/32';
export const DETAIL_LABEL_SIZE: PaperSize = '1/8';
/** The Defaults row detail_dimension_rounding's default (Q-0207: detail dimensions to 1/16"). */
export const DETAIL_DIMENSION_ROUNDING_IN = 1 / 16;
/** Settled "Break": the zigzag at a break line's middle, in paper inches (its length along the line, its height). */
export const BREAK_ZIG_LENGTH_IN = 1 / 4;
export const BREAK_ZIG_HEIGHT_IN = 1 / 8;
/** A keynote bubble's radius, in ems of its number (a 1/8" number sits in a 1/4" circle). */
export const KEYNOTE_BUBBLE_EM = 1;

// ---- Moves: attached leaders follow ----

type PointMap = (p: Point) => Point;

/**
 * The detail with each named shape replaced and every leader attached to one of them carried along: its arrow end
 * goes through the same point map as the shape, so it keeps its place on the shape.
 */
export function withShapesMoved(
  d: DetailData,
  moved: ReadonlyMap<string, { shape: DetailShape; map: PointMap }>,
): DetailData {
  if (moved.size === 0) return d;
  return {
    ...d,
    shapes: d.shapes.map((s) => moved.get(s.id)?.shape ?? s),
    leaders: d.leaders.map((l) => {
      const m = l.attachedTo === null ? undefined : moved.get(l.attachedTo);
      if (m === undefined) return l;
      const [end, ...rest] = l.points;
      return { ...l, points: [m.map(end!), ...rest] };
    }),
  };
}

/** The named shapes moved by (dx, dy) on the 1/16" grain, their attached leaders with them; null when none is named. */
export function moveShapesBy(
  d: DetailData,
  ids: readonly string[],
  dx: number,
  dy: number,
): DetailData | null {
  const set = new Set(ids);
  const map: PointMap = (p) => pointToGrain({ x: p.x + dx, y: p.y + dy });
  const moved = new Map<string, { shape: DetailShape; map: PointMap }>();
  for (const s of d.shapes)
    if (set.has(s.id)) moved.set(s.id, { shape: moveShape(s, dx, dy), map });
  return moved.size === 0 ? null : withShapesMoved(d, moved);
}

/** A part moved by (dx, dy): its shapes and the leaders attached to them (AC-EZD-805-1); null for no such part. */
export function movePart(d: DetailData, partId: string, dx: number, dy: number): DetailData | null {
  const part = d.parts.find((p) => p.id === partId);
  return part === undefined ? null : moveShapesBy(d, part.shapeIds, dx, dy);
}

/** The named shapes mirrored about x = axisX, their attached leaders' ends with them. */
export function mirrorShapesWith(d: DetailData, ids: readonly string[], axisX: number): DetailData {
  const set = new Set(ids);
  const map: PointMap = (p) => pointToGrain({ x: 2 * axisX - p.x, y: p.y });
  const moved = new Map<string, { shape: DetailShape; map: PointMap }>();
  for (const s of d.shapes)
    if (set.has(s.id)) moved.set(s.id, { shape: mirrorShape(s, axisX), map });
  return withShapesMoved(d, moved);
}

// ---- Edits ----

export const withLeader = (d: DetailData, l: DetailLeader): DetailData => ({
  ...d,
  leaders: [...d.leaders, l],
});
export const withText = (d: DetailData, t: DetailText): DetailData => ({
  ...d,
  texts: [...d.texts, t],
});
export const withDimension = (d: DetailData, dim: DetailDimension): DetailData => ({
  ...d,
  dimensions: [...d.dimensions, dim],
});
export const withBreak = (d: DetailData, b: DetailBreak): DetailData => ({
  ...d,
  breaks: [...d.breaks, b],
});

/** A dimension's typed override (EZD-216's rule): text with ink sets it; blank text clears it back to the measure. */
export function withDimensionOverride(d: DetailData, id: string, text: string): DetailData {
  const clean = text.trim();
  return {
    ...d,
    dimensions: d.dimensions.map((m) =>
      m.id === id ? { ...m, override: clean === '' ? null : clean } : m,
    ),
  };
}

/**
 * S10 Tool: Keynote "Places a numbered keynote bubble with leader; adds a row to Keynotes": a keynote numbered after
 * the highest, its bubble at `bubble`, and a leader from `target` (on shape `attachedTo`, or free) to the bubble.
 */
export function withPlacedKeynote(
  d: DetailData,
  o: {
    keynoteId: string;
    leaderId: string;
    target: Point;
    attachedTo: string | null;
    bubble: Point;
    layer: string;
  },
): DetailData {
  const n = d.keynotes.reduce((m, k) => Math.max(m, k.number), 0) + 1;
  const target = pointToGrain(o.target);
  const bubble = pointToGrain(o.bubble);
  return {
    ...d,
    keynotes: [...d.keynotes, { id: o.keynoteId, number: n, text: '', bubble }],
    leaders: [
      ...d.leaders,
      {
        id: o.leaderId,
        points: [target, bubble],
        attachedTo: o.attachedTo,
        text: '',
        partId: null,
        keynoteId: o.keynoteId,
        layer: o.layer,
      },
    ],
  };
}

/** Settled "Keynotes number 1…n and renumber after a delete": the keynote gone (with its bubble leader), the rest 1…n. */
export function withoutKeynote(d: DetailData, id: string): DetailData {
  const rest = d.keynotes.filter((k) => k.id !== id).sort((a, b) => a.number - b.number);
  const number = new Map(rest.map((k, i) => [k.id, i + 1]));
  return {
    ...d,
    keynotes: d.keynotes
      .filter((k) => k.id !== id)
      .map((k) => ({ ...k, number: number.get(k.id)! })),
    leaders: d.leaders.filter((l) => l.keynoteId !== id),
  };
}

/** What a leader's label reads: its keynote's number, else its part's name, else its typed text. */
export function leaderLabel(d: Pick<DetailData, 'keynotes' | 'parts'>, l: DetailLeader): string {
  if (l.keynoteId !== null) {
    const k = d.keynotes.find((x) => x.id === l.keynoteId);
    if (k !== undefined) return String(k.number);
  }
  if (l.partId !== null) {
    const p = d.parts.find((x) => x.id === l.partId);
    if (p !== undefined) return p.name;
  }
  return l.text;
}

// ---- Measures ----

function gcd(a: number, b: number): number {
  return b === 0 ? a : gcd(b, a % b);
}

/**
 * A detail length in inches, rounded to `step` (halves up) and shown to 1/16" fractions: 5.1875 at 1/16" reads
 * 5 3/16"; 16 reads 16".
 */
export function formatDetailLength(inches: number, step = DETAIL_DIMENSION_ROUNDING_IN): string {
  const s = step > 0 ? step : DETAIL_DIMENSION_ROUNDING_IN;
  const rounded = Math.floor(Math.abs(inches) / s + 0.5 + 1e-9) * s;
  const sixteenths = Math.round(rounded * 16);
  const whole = Math.floor(sixteenths / 16);
  let num = sixteenths - whole * 16;
  let den = 16;
  if (num > 0) {
    const g = gcd(num, den);
    num /= g;
    den /= g;
  }
  if (num === 0) return `${whole}"`;
  return whole === 0 ? `${num}/${den}"` : `${whole} ${num}/${den}"`;
}

/** Whole degrees, halves up (the plan's angular dimension rule). */
const formatDegrees = (deg: number): string => `${Math.floor(deg + 0.5)}°`;

type Angular = { vertex: Point; startDeg: number; endDeg: number; degrees: number; radius: number };

const degOf = (v: Point) => (Math.atan2(v.y, v.x) * 180) / Math.PI;

/** The smaller angle between the legs vertex→a and vertex→b, counter-clockwise from start to end; null when a leg has no length. */
function angularOf(dim: DetailDimension): Angular | null {
  const [vertex, a, b] = dim.points;
  if (vertex === undefined || a === undefined || b === undefined) return null;
  const va = sub(a, vertex);
  const vb = sub(b, vertex);
  if (Math.hypot(va.x, va.y) === 0 || Math.hypot(vb.x, vb.y) === 0) return null;
  let start = degOf(va);
  let end = degOf(vb);
  let sweep = (((end - start) % 360) + 360) % 360;
  if (sweep > 180) {
    [start, end] = [end, start];
    sweep = 360 - sweep;
  }
  const radius =
    dim.offset > 0 ? dim.offset : Math.min(Math.hypot(va.x, va.y), Math.hypot(vb.x, vb.y));
  return { vertex, startDeg: start, endDeg: end, degrees: sweep, radius };
}

/** What a dimension reads: the override when typed, else its measure ("{distance} o.c." for spacing). */
export function detailDimensionText(
  dim: DetailDimension,
  step = DETAIL_DIMENSION_ROUNDING_IN,
): string {
  if (dim.override !== null) return dim.override;
  if (dim.kind === 'angular') {
    const a = angularOf(dim);
    return a === null ? '' : formatDegrees(a.degrees);
  }
  const [p, q] = dim.points;
  const length = Math.hypot(q!.x - p!.x, q!.y - p!.y);
  const text = formatDetailLength(length, step);
  return dim.kind === 'spacing' ? `${text} o.c.` : text;
}

const centre = (s: DetailShape): Point => {
  const b = shapeBox(s);
  return { x: (b.minX + b.maxX) / 2, y: (b.minY + b.maxY) / 2 };
};

/**
 * Settled "spacing between two like shapes": the centres of two shapes of the same kind and size (within 1/16"), the
 * points a spacing dimension measures; null when the shapes differ or are the same one.
 */
export function spacingPoints(a: DetailShape, b: DetailShape): [Point, Point] | null {
  if (a.id === b.id || a.kind !== b.kind) return null;
  const ba = shapeBox(a);
  const bb = shapeBox(b);
  const near = (x: number, y: number) => Math.abs(x - y) <= 1 / 16 + 1e-9;
  if (!near(ba.maxX - ba.minX, bb.maxX - bb.minX) || !near(ba.maxY - ba.minY, bb.maxY - bb.minY))
    return null;
  const p = pointToGrain(centre(a));
  const q = pointToGrain(centre(b));
  return p.x === q.x && p.y === q.y ? null : [p, q];
}

/**
 * Settled "thickness is a linear dimension across a closed shape": the two points across the closed shape's thinner
 * side of its box, through `at` along the longer side; null for an open shape.
 */
export function thicknessPoints(s: DetailShape, at: Point): [Point, Point] | null {
  if (closedShapePolygon(s) === null) return null;
  const b = shapeBox(s);
  if (b.maxX - b.minX <= b.maxY - b.minY) {
    const y = clamp(at.y, b.minY, b.maxY);
    return [pointToGrain({ x: b.minX, y }), pointToGrain({ x: b.maxX, y })];
  }
  const x = clamp(at.x, b.minX, b.maxX);
  return [pointToGrain({ x, y: b.minY }), pointToGrain({ x, y: b.maxY })];
}

/** The offset that puts a two-point dimension's line through `p` (the tool's last click). */
export function dimensionOffsetThrough(a: Point, b: Point, p: Point): number {
  const l = Math.hypot(b.x - a.x, b.y - a.y);
  if (l === 0) return 0;
  const n = { x: -(b.y - a.y) / l, y: (b.x - a.x) / l };
  return (p.x - a.x) * n.x + (p.y - a.y) * n.y;
}

/** The break symbol's points: a straight line with the zigzag at its middle (`zig` model inches long, `height` high). */
export function breakPoints(a: Point, b: Point, zig: number, height: number): Point[] {
  const v = sub(b, a);
  const l = Math.hypot(v.x, v.y);
  if (l === 0) return [a, b];
  if (zig >= l) return [a, b];
  const u = { x: v.x / l, y: v.y / l };
  const n = { x: -u.y, y: u.x };
  const m = add(a, v, 0.5);
  return [
    a,
    add(m, u, -zig / 2),
    add(add(m, u, -zig / 6), n, height),
    add(add(m, u, zig / 6), n, -height),
    add(m, u, zig / 2),
    b,
  ];
}

// ---- Drawing items ----

const FONT = 'dm-mono-400' as const;

function textItem(
  objectId: string,
  text: string,
  sizePt: number,
  at: Point,
  rotationDeg = 0,
): DrawingItem {
  return {
    kind: 'text',
    layer: 'dimensions',
    objectId,
    text,
    font: FONT,
    sizePt,
    widthPt: measureTextPt(DRAWING_FONTS[FONT], text, sizePt),
    at,
    rotationDeg,
    align: 'center',
  };
}

const line = (objectId: string, from: Point, to: Point): DrawingItem => ({
  kind: 'line',
  role: 'dimension',
  layer: 'dimensions',
  objectId,
  from,
  to,
});

const unitOf = (v: Point): Point => {
  const l = Math.hypot(v.x, v.y);
  return l > 0 ? { x: v.x / l, y: v.y / l } : { x: 1, y: 0 };
};

function readingDeg(d: Point): number {
  let deg = degOf(d);
  if (deg <= -90) deg += 180;
  else if (deg > 90) deg -= 180;
  return deg;
}

/** The text sizes at a paper size: points and model inches per em. */
const sized = (size: PaperSize, scale: AnnotationScale) => {
  const sizePt = PAPER_SIZE_IN[size] * scale.paperPtPerIn;
  return { sizePt, em: sizePt * scale.modelInPerPt };
};

function arrowHead(id: string, end: Point, toward: Point, em: number): DrawingItem[] {
  const u = unitOf(sub(toward, end));
  const r = (ARROW_DEG * Math.PI) / 180;
  return [1, -1].map((s) => {
    const side = {
      x: u.x * Math.cos(r * s) - u.y * Math.sin(r * s),
      y: u.x * Math.sin(r * s) + u.y * Math.cos(r * s),
    };
    return line(id, end, add(end, side, ARROW_EM * em));
  });
}

function leaderItems(d: DetailData, l: DetailLeader, scale: AnnotationScale): DrawingItem[] {
  const { sizePt, em } = sized(DETAIL_LABEL_SIZE, scale);
  const out: DrawingItem[] = [];
  const pts = l.points;
  const end = pts[0]!;
  const last = pts[pts.length - 1]!;
  const label = leaderLabel(d, l);
  const bubble = l.keynoteId !== null && d.keynotes.some((k) => k.id === l.keynoteId);
  // A keynote's leader stops at its bubble's rim.
  const stop =
    bubble && pts.length >= 2
      ? add(last, unitOf(sub(pts[pts.length - 2]!, last)), KEYNOTE_BUBBLE_EM * em)
      : last;
  const path = [...pts.slice(0, -1), stop];
  for (let i = 0; i + 1 < path.length; i++) out.push(line(l.id, path[i]!, path[i + 1]!));
  if (pts.length >= 2) out.push(...arrowHead(l.id, end, pts[1]!, em));
  if (bubble) {
    out.push({
      kind: 'arc',
      role: 'dimension',
      layer: 'dimensions',
      objectId: l.id,
      center: last,
      radius: KEYNOTE_BUBBLE_EM * em,
      startAngle: 0,
      endAngle: 360,
    });
    out.push(textItem(l.id, label, sizePt, last));
  } else if (label.length > 0) {
    // The label beside the label end, on the side away from the arrow.
    const width = measureTextPt(DRAWING_FONTS[FONT], label, sizePt) * scale.modelInPerPt;
    const side = last.x >= end.x ? 1 : -1;
    out.push(
      textItem(l.id, label, sizePt, {
        x: last.x + side * (width / 2 + GAP_PAD_EM * em),
        y: last.y,
      }),
    );
  }
  return out;
}

function textItems(t: DetailText, scale: AnnotationScale): DrawingItem[] {
  const { sizePt, em } = sized(t.paperSize, scale);
  return t.text
    .split('\n')
    .map((s, i) =>
      textItem(t.id, s, sizePt, { x: t.position.x, y: t.position.y - i * LINE_HEIGHT_EM * em }),
    )
    .filter((i) => i.kind === 'text' && i.text.length > 0);
}

function underline(
  id: string,
  at: Point,
  rotationDeg: number,
  widthIn: number,
  em: number,
): DrawingItem {
  const a = (rotationDeg * Math.PI) / 180;
  const along = { x: Math.cos(a), y: Math.sin(a) };
  const down = { x: Math.sin(a), y: -Math.cos(a) };
  const mid = add(at, down, UNDERLINE_EM * em);
  return line(id, add(mid, along, -widthIn / 2), add(mid, along, widthIn / 2));
}

function dimensionItems(
  dim: DetailDimension,
  scale: AnnotationScale,
  step: number,
  nts: boolean,
): DrawingItem[] {
  const { sizePt, em } = sized(DETAIL_LABEL_SIZE, scale);
  const text = detailDimensionText(dim, step);
  const widthIn = measureTextPt(DRAWING_FONTS[FONT], text, sizePt) * scale.modelInPerPt;
  const id = dim.id;
  const out: DrawingItem[] = [];
  if (dim.kind === 'angular') {
    const a = angularOf(dim);
    if (a === null) return [];
    const dir = (deg: number) => ({
      x: Math.cos((deg * Math.PI) / 180),
      y: Math.sin((deg * Math.PI) / 180),
    });
    out.push(line(id, a.vertex, add(a.vertex, dir(a.startDeg), a.radius)));
    out.push(line(id, a.vertex, add(a.vertex, dir(a.endDeg), a.radius)));
    out.push({
      kind: 'arc',
      role: 'dimension',
      layer: 'dimensions',
      objectId: id,
      center: a.vertex,
      radius: a.radius,
      startAngle: a.startDeg,
      endAngle: a.endDeg,
    });
    const at = add(a.vertex, dir(a.startDeg + a.degrees / 2), a.radius + em);
    out.push(textItem(id, text, sizePt, at));
    if (nts && dim.override !== null) out.push(underline(id, at, 0, widthIn, em));
    return out;
  }
  const [p, q] = dim.points as [Point, Point];
  const length = Math.hypot(q.x - p.x, q.y - p.y);
  if (length === 0) return [];
  const dir = unitOf(sub(q, p));
  const normal = { x: -dir.y, y: dir.x };
  const from = add(p, normal, dim.offset);
  const to = add(q, normal, dim.offset);
  if (dim.offset !== 0) {
    out.push(line(id, p, from));
    out.push(line(id, q, to));
  }
  const mid = add(from, sub(to, from), 0.5);
  const half = widthIn / 2 + GAP_PAD_EM * em;
  const rotationDeg = readingDeg(dir);
  let at = mid;
  if (2 * half < length) {
    out.push(line(id, from, add(mid, dir, -half)));
    out.push(line(id, add(mid, dir, half), to));
  } else {
    out.push(line(id, from, to));
    at = add(mid, normal, em);
  }
  for (const e of [from, to])
    out.push(line(id, add(e, normal, -TICK_HALF_EM * em), add(e, normal, TICK_HALF_EM * em)));
  out.push(textItem(id, text, sizePt, at, rotationDeg));
  if (nts && dim.override !== null) out.push(underline(id, at, rotationDeg, widthIn, em));
  return out;
}

function breakItems(b: DetailBreak, scale: AnnotationScale): DrawingItem[] {
  const perPaperIn = scale.paperPtPerIn * scale.modelInPerPt;
  const pts = breakPoints(
    b.a,
    b.b,
    BREAK_ZIG_LENGTH_IN * perPaperIn,
    BREAK_ZIG_HEIGHT_IN * perPaperIn,
  );
  const out: DrawingItem[] = [];
  for (let i = 0; i + 1 < pts.length; i++) out.push(line(b.id, pts[i]!, pts[i + 1]!));
  return out;
}

/**
 * A detail's annotations on shown layers as drawing items: breaks, dimensions, leaders (with keynote bubbles and
 * labels) and text, all on the thinnest pen; `step` is the dimension rounding in inches. EZD-807 (S10 Tool: Dimension
 * "Typed overrides on NTS details are underlined"; Settled "Typed overrides when the scale is not NTS"): a typed
 * override is underlined only while the detail is NTS; at a true scale it reads plain, and switching back restores it.
 */
export function detailAnnotationItems(
  d: DetailData,
  shownLayers: ReadonlySet<string>,
  scale: AnnotationScale,
  step = DETAIL_DIMENSION_ROUNDING_IN,
): DrawingItem[] {
  const on = (x: { layer: string }) => shownLayers.has(x.layer);
  return [
    ...d.breaks.filter(on).flatMap((b) => breakItems(b, scale)),
    ...d.dimensions.filter(on).flatMap((m) => dimensionItems(m, scale, step, d.scale === 'nts')),
    ...d.leaders.filter(on).flatMap((l) => leaderItems(d, l, scale)),
    // EZD-912: the architect's text on the Architect reference layer draws with that layer (detailReferenceItems).
    ...d.texts
      .filter((t) => on(t) && t.heightIn === undefined)
      .flatMap((t) => textItems(t, scale)),
  ];
}
