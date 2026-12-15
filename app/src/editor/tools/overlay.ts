// Tool overlay (EZD-210b; vault/plans/EZD-210b.md section 3 C1-C4, Decided "Overlay shapes", "Overlay writes";
// Q-0589 (a); 11 rule 4): the rubber band and the snap marker as SVG path data in canvas-region px, written
// straight onto the elements on pointer moves and camera changes. No React.
// EZD-211b: opening preview, dims, ticks, chips, hinge dot (vault/plans/EZD-211b.md Decided "openingOverlay",
// "Overlay writes").
// EZD-212b (vault/plans/EZD-212b.md D9): the dashed Move preview path.
// EZD-212c (vault/plans/EZD-212c.md D8): resize handles, wall chip leaders and ticks, chips and the size chip.
// EZD-223 (S03 Sketch): the page's sketch strokes and the stroke being drawn, as one path.
// EZD-231 (04 Tool rail Measure): the measure is the band; its distance chip sits 16 px above the band's middle.
import {
  DRAWING_FONTS,
  doorSymbol,
  formatChipDistance,
  measureTextPt,
  formatLength,
  openingSpan,
  sketchPoints,
  PLAN_DISPLAY_DENOMINATOR,
  wallFaceLines,
  type OpeningObject,
  type PickShape,
  type SketchShape,
  type Point,
  type SnapKind,
} from '@ezdraft/geometry';
import type { DrawingFrame, OpeningFrame } from './drawing-controller';
import { SIZE_CHIP_OFFSET_PX, type LabelBox, type SelectionFrame } from './selection-edit';
import type { SnapMarkerShape } from './snap-marker';

export type OverlayElement = {
  setAttribute(name: string, value: string): void;
  removeAttribute(name: string): void;
};

export type OverlayShapes = {
  band: string | null;
  marker: { kind: SnapKind; shape: SnapMarkerShape; d: string } | null;
};

export type ChipPlace = { x: number; y: number; text: string };

export type OpeningShapes = {
  span: string;
  leaf: string | null;
  arc: string | null;
  dims: string;
  ticks: string;
  left: ChipPlace | null;
  right: ChipPlace | null;
  dot: Point | null;
};

export type ChipElements = {
  slot: { style: { transform: string; display: string } };
  button: { textContent: string | null };
};

export type OpeningElements = {
  group: OverlayElement;
  span: OverlayElement;
  leaf: OverlayElement;
  arc: OverlayElement;
  dims: OverlayElement;
  ticks: OverlayElement;
  dot: OverlayElement;
  chips: readonly [ChipElements, ChipElements];
};

export type SelectionShapes = {
  handles: readonly Point[];
  active: number | null;
  leaders: string;
  ticks: string;
  left: ChipPlace | null;
  right: ChipPlace | null;
  size: ChipPlace | null;
};

export type SelectionElements = {
  handles: readonly [OverlayElement, OverlayElement];
  leaders: OverlayElement;
  ticks: OverlayElement;
  chips: readonly [ChipElements, ChipElements];
  size: ChipElements;
};

export const n = (v: number): string => String(Math.round(v * 10) / 10);
export const xy = (p: Point): string => `${n(p.x)} ${n(p.y)}`;
const add = (p: Point, u: Point, k: number): Point => ({ x: p.x + u.x * k, y: p.y + u.y * k });

function unit(v: Point): Point {
  const len = Math.hypot(v.x, v.y);
  return len > 0 ? { x: v.x / len, y: v.y / len } : { x: 1, y: 0 };
}

// The screen direction of a model direction; `(1, 0)` when there is none.
function screenUnit(dir: Point | null, toScreen: (p: Point) => Point): Point {
  if (dir === null) return { x: 1, y: 0 };
  const o = toScreen({ x: 0, y: 0 });
  const d = toScreen(dir);
  return unit({ x: d.x - o.x, y: d.y - o.y });
}

function markerPath(frame: DrawingFrame, toScreen: (p: Point) => Point): string | null {
  const m = frame.marker;
  if (m === null) return null;
  const s = toScreen(m.at);
  const at = (dx: number, dy: number) => xy({ x: s.x + dx, y: s.y + dy });
  switch (m.shape) {
    case 'square':
      return `M ${at(-5, -5)} L ${at(5, -5)} L ${at(5, 5)} L ${at(-5, 5)} Z`;
    case 'triangle':
      return `M ${at(0, -6)} L ${at(5, 3)} L ${at(-5, 3)} Z`;
    case 'cross':
      return `M ${at(-4, 0)} L ${at(4, 0)} M ${at(0, -4)} L ${at(0, 4)}`;
    case 'bar': {
      const u = screenUnit(frame.wallDirection, toScreen);
      return `M ${xy(add(s, u, -6))} L ${xy(add(s, u, 6))}`;
    }
    case 'arc': {
      const c = frame.anchor === null ? s : toScreen(frame.anchor);
      const u0 = screenUnit(frame.referenceDirection, toScreen);
      const u1 = frame.anchor === null ? u0 : unit({ x: s.x - c.x, y: s.y - c.y });
      const deg = m.angleDeg;
      if (deg !== null && deg > 0 && deg < 180) {
        const f = u0.x * u1.y - u0.y * u1.x > 0 ? 1 : 0;
        return `M ${xy(add(c, u0, 16))} A 16 16 0 0 ${f} ${xy(add(c, u1, 16))}`;
      }
      return `M ${xy(c)} L ${xy(add(c, u1, 16))}`;
    }
  }
}

export function overlayShapes(
  frame: DrawingFrame | null,
  toScreen: (p: Point) => Point,
): OverlayShapes {
  if (frame === null) return { band: null, marker: null };
  let band: string | null = null;
  if (frame.from !== null && frame.to !== null) {
    const a = toScreen(frame.from);
    const b = toScreen(frame.to);
    band = frame.rect
      ? `M ${n(a.x)} ${n(a.y)} L ${n(b.x)} ${n(a.y)} L ${n(b.x)} ${n(b.y)} L ${n(a.x)} ${n(b.y)} Z`
      : `M ${xy(a)} L ${xy(b)}`;
  }
  const d = markerPath(frame, toScreen);
  const marker =
    d === null || frame.marker === null
      ? null
      : { kind: frame.marker.kind, shape: frame.marker.shape, d };
  return { band, marker };
}

const sub = (a: Point, b: Point): Point => ({ x: a.x - b.x, y: a.y - b.y });

export function openingOverlay(
  frame: OpeningFrame,
  toScreen: (p: Point) => Point,
): OpeningShapes | null {
  const offsets = frame.offsets;
  if (offsets === null) return null;
  const host = frame.host;
  const { start, end } = host.data.geometry;
  const length = Math.hypot(end.x - start.x, end.y - start.y);
  const d = { x: (end.x - start.x) / length, y: (end.y - start.y) / length };
  const P = (s: number): Point => add(start, d, s);
  const object: OpeningObject = { id: '', type: 'opening', data: frame.data };
  const span = openingSpan(object, host);
  if (span === null) return null;
  const c = frame.data.geometry.center;
  const nm = frame.chipSide === 'left' ? { x: -d.y, y: d.x } : { x: d.y, y: -d.x };
  const u = unit(sub(toScreen(add(c, nm, 1)), toScreen(c)));

  let spanPath = '';
  if (!frame.owned) {
    const faces = wallFaceLines(host.data);
    const on = (line: { start: Point; end: Point }, s: number): Point =>
      toScreen(add(line.start, d, s));
    spanPath =
      `M ${xy(on(faces.left, span.lo))} L ${xy(on(faces.left, span.hi))} ` +
      `L ${xy(on(faces.right, span.hi))} L ${xy(on(faces.right, span.lo))} Z`;
  }

  const sym = frame.data.attributes.kind === 'door' ? doorSymbol(object, host) : null;
  let leaf: string | null = null;
  let arc: string | null = null;
  if (sym !== null && !frame.owned) {
    const H = toScreen(sym.hinge);
    const E = toScreen(sym.leafEnd);
    const onCircle = (deg: number): Point =>
      toScreen({
        x: sym.hinge.x + sym.radius * Math.cos((deg * Math.PI) / 180),
        y: sym.hinge.y + sym.radius * Math.sin((deg * Math.PI) / 180),
      });
    const a0 = onCircle(sym.startAngle);
    const a1 = onCircle(sym.endAngle);
    const far = (p: Point) => Math.hypot(p.x - E.x, p.y - E.y);
    const C = far(a0) >= far(a1) ? a0 : a1;
    const edge = toScreen({ x: sym.hinge.x + sym.radius, y: sym.hinge.y });
    const r = Math.hypot(edge.x - H.x, edge.y - H.y);
    const f = (C.x - H.x) * (E.y - H.y) - (C.y - H.y) * (E.x - H.x) > 0 ? 1 : 0;
    leaf = `M ${xy(H)} L ${xy(E)}`;
    arc = `M ${xy(C)} A ${n(r)} ${n(r)} 0 0 ${f} ${xy(E)}`;
  }

  let dims = '';
  let ticks = '';
  let left: ChipPlace | null = null;
  let right: ChipPlace | null = null;
  if (frame.chips) {
    const dimParts: string[] = [];
    const tickParts: string[] = [];
    const side = (corner: { at: number }, offset: number): ChipPlace => {
      const near =
        Math.abs(span.lo - corner.at) <= Math.abs(span.hi - corner.at) ? span.lo : span.hi;
      const K = add(toScreen(P(corner.at)), u, 36);
      const e = add(toScreen(P(near)), u, 36);
      dimParts.push(`M ${xy(K)} L ${xy(e)}`);
      for (const q of [K, e]) tickParts.push(`M ${xy(add(q, u, -8))} L ${xy(add(q, u, 8))}`);
      return {
        x: (K.x + e.x) / 2,
        y: (K.y + e.y) / 2,
        text: formatLength(offset, PLAN_DISPLAY_DENOMINATOR),
      };
    };
    left = side(offsets.leftCorner, offsets.left);
    right = side(offsets.rightCorner, offsets.right);
    dims = dimParts.join(' ');
    ticks = tickParts.join(' ');
  }

  const dot = frame.dot && sym !== null ? toScreen(sym.hinge) : null;
  return { span: spanPath, leaf, arc, dims, ticks, left, right, dot };
}

function showPath(el: OverlayElement, d: string | null): void {
  if (d === null || d === '') {
    el.setAttribute('display', 'none');
    return;
  }
  el.removeAttribute('display');
  el.setAttribute('d', d);
}

function showChip(el: ChipElements, place: ChipPlace | null): void {
  if (place === null) {
    el.slot.style.display = 'none';
    return;
  }
  el.slot.style.display = '';
  el.slot.style.transform = `translate(${n(place.x)}px, ${n(place.y)}px) translate(-50%, -50%)`;
  el.button.textContent = place.text;
}

function drawOpening(
  els: OpeningElements,
  frame: DrawingFrame | null,
  toScreen: (p: Point) => Point,
): void {
  const shapes =
    frame === null || frame.opening === null ? null : openingOverlay(frame.opening, toScreen);
  if (shapes === null) {
    for (const el of [els.group, els.dims, els.ticks, els.dot]) el.setAttribute('display', 'none');
    for (const chip of els.chips) chip.slot.style.display = 'none';
    return;
  }
  if (shapes.span === '' && shapes.leaf === null && shapes.arc === null) {
    els.group.setAttribute('display', 'none');
  } else {
    els.group.removeAttribute('display');
  }
  showPath(els.span, shapes.span);
  showPath(els.leaf, shapes.leaf);
  showPath(els.arc, shapes.arc);
  showPath(els.dims, shapes.dims);
  showPath(els.ticks, shapes.ticks);
  if (shapes.dot === null) {
    els.dot.setAttribute('display', 'none');
  } else {
    els.dot.removeAttribute('display');
    els.dot.setAttribute('cx', n(shapes.dot.x));
    els.dot.setAttribute('cy', n(shapes.dot.y));
  }
  showChip(els.chips[0], shapes.left);
  showChip(els.chips[1], shapes.right);
}

// EZD-1984: a chip is 26 px tall, 12 px padding each side of 13 px DM Mono (DrawingTools.module.css .chip).
export const CHIP_HEIGHT_PX = 26;
export const CHIP_PAD_PX = 12;
export const CHIP_FONT_PX = 13;
// EZD-1984: the least clear space kept between a moved chip and a room label.
export const LABEL_GAP_PX = 4;

export function chipHalfSize(text: string): { w: number; h: number } {
  const w = measureTextPt(DRAWING_FONTS['dm-mono-400'], text, CHIP_FONT_PX) + 2 * CHIP_PAD_PX;
  return { w: w / 2, h: CHIP_HEIGHT_PX / 2 };
}

type Rect = { x0: number; y0: number; x1: number; y1: number };

function labelRect(b: LabelBox, toScreen: (p: Point) => Point): Rect {
  const p = toScreen({ x: b.at.x - b.halfWidth, y: b.at.y - b.halfHeight });
  const q = toScreen({ x: b.at.x + b.halfWidth, y: b.at.y + b.halfHeight });
  return {
    x0: Math.min(p.x, q.x),
    y0: Math.min(p.y, q.y),
    x1: Math.max(p.x, q.x),
    y1: Math.max(p.y, q.y),
  };
}

// The open range of t on one axis where a chip centred at m + t·d overlaps [lo, hi]; null when never.
function axisRange(m: number, d: number, lo: number, hi: number): [number, number] | null {
  if (Math.abs(d) < 1e-9) return m > lo && m < hi ? [-Infinity, Infinity] : null;
  const a = (lo - m) / d;
  const b = (hi - m) / d;
  return a < b ? [a, b] : [b, a];
}

// EZD-1984 (audit F19): a wall chip at the middle of its leader stays there unless it would cover a room label;
// then it moves the least distance that clears every label by LABEL_GAP_PX: along its leader while it stays on
// the leader, or square to it (along the wall), whichever is shorter (along the leader first on a tie, then toward
// the leader's start, then up or left).
export function clearOfLabels(
  place: ChipPlace,
  a: Point,
  b: Point,
  rects: readonly Rect[],
): ChipPlace {
  if (rects.length === 0) return place;
  const half = chipHalfSize(place.text);
  const grown = rects.map((r) => ({
    x0: r.x0 - half.w - LABEL_GAP_PX,
    y0: r.y0 - half.h - LABEL_GAP_PX,
    x1: r.x1 + half.w + LABEL_GAP_PX,
    y1: r.y1 + half.h + LABEL_GAP_PX,
  }));
  const inside = (r: Rect, x: number, y: number) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1;
  if (!grown.some((r) => inside(r, place.x, place.y))) return place;
  const blocked = (d: Point): [number, number][] =>
    grown.flatMap((r) => {
      const ix = axisRange(place.x, d.x, r.x0, r.x1);
      const iy = axisRange(place.y, d.y, r.y0, r.y1);
      if (ix === null || iy === null) return [];
      const lo = Math.max(ix[0], iy[0]);
      const hi = Math.min(ix[1], iy[1]);
      return lo < hi ? [[lo, hi] as [number, number]] : [];
    });
  const L = Math.hypot(b.x - a.x, b.y - a.y);
  const u = L < 0.5 ? { x: 1, y: 0 } : { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
  // The square direction points up the screen (or left when the leader is level with y).
  let v = { x: -u.y, y: u.x };
  if (v.y > 1e-9 || (Math.abs(v.y) <= 1e-9 && v.x > 0)) v = { x: -v.x, y: -v.y };
  const options: { t: number; d: Point; rank: number }[] = [];
  for (const [d, rank, limit] of [
    [u, 0, L / 2],
    [v, 1, Infinity],
  ] as const) {
    const ranges = blocked(d);
    const free = (t: number) => ranges.every(([lo, hi]) => !(t > lo + 1e-9 && t < hi - 1e-9));
    for (const t of ranges.flatMap((r) => r)) {
      if (Number.isFinite(t) && Math.abs(t) <= limit && free(t)) options.push({ t, d, rank });
    }
  }
  if (options.length === 0) return place;
  options.sort((p, q) =>
    Math.abs(Math.abs(p.t) - Math.abs(q.t)) > 1e-9
      ? Math.abs(p.t) - Math.abs(q.t)
      : p.rank !== q.rank
        ? p.rank - q.rank
        : p.rank === 0
          ? p.t - q.t
          : q.t - p.t,
  );
  const best = options[0]!;
  return { x: place.x + best.d.x * best.t, y: place.y + best.d.y * best.t, text: place.text };
}

// D8: the selection's handles, wall chip leaders with 12 px end ticks, chips and size chip in region px.
export function selectionShapes(
  sel: SelectionFrame | null | undefined,
  toScreen: (p: Point) => Point,
): SelectionShapes {
  if (sel === null || sel === undefined)
    return {
      handles: [],
      active: null,
      leaders: '',
      ticks: '',
      left: null,
      right: null,
      size: null,
    };
  const leaderParts: string[] = [];
  const tickParts: string[] = [];
  let left: ChipPlace | null = null;
  let right: ChipPlace | null = null;
  const rects = (sel.labels ?? []).map((l) => labelRect(l, toScreen));
  for (const chip of sel.wallChips) {
    const a = toScreen(chip.from);
    const b = toScreen(chip.to);
    const L = Math.hypot(b.x - a.x, b.y - a.y);
    if (L >= 0.5) {
      leaderParts.push(`M ${xy(a)} L ${xy(b)}`);
      const u = { x: (b.x - a.x) / L, y: (b.y - a.y) / L };
      const v = { x: -u.y, y: u.x };
      for (const q of [a, b]) tickParts.push(`M ${xy(add(q, v, -6))} L ${xy(add(q, v, 6))}`);
    }
    const place = clearOfLabels(
      { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, text: formatChipDistance(chip.distance) },
      a,
      b,
      rects,
    );
    if (chip.side === 'left') left = place;
    else right = place;
  }
  let size: ChipPlace | null = null;
  if (sel.size !== null) {
    const s = toScreen(sel.size.at);
    const u = screenUnit(sel.size.normal, toScreen);
    size = {
      x: s.x + SIZE_CHIP_OFFSET_PX * u.x,
      y: s.y + SIZE_CHIP_OFFSET_PX * u.y,
      text: sel.size.text,
    };
  }
  return {
    handles: sel.handles.map(toScreen),
    active: sel.active,
    leaders: leaderParts.join(' '),
    ticks: tickParts.join(' '),
    left,
    right,
    size,
  };
}

// EZD-2114 (AC-EZD-2114-2): a duct run has a handle per movable point, so more than the two handle elements may be
// needed. A handle element that can be cloned (an SVG circle) is copied beside the last one as needed; the copies
// stay for later frames and hide when unused.
type Cloneable = OverlayElement & {
  cloneNode(deep: boolean): unknown;
  parentNode: { insertBefore(node: unknown, before: unknown): unknown } | null;
  nextSibling: unknown;
};
const cloneable = (el: OverlayElement): el is Cloneable =>
  typeof (el as Partial<Cloneable>).cloneNode === 'function' &&
  (el as Partial<Cloneable>).parentNode != null;

function handleElements(base: readonly OverlayElement[], extra: OverlayElement[], need: number): OverlayElement[] {
  const all = [...base, ...extra];
  while (all.length < need) {
    const last = all[all.length - 1];
    if (last === undefined || !cloneable(last)) break;
    const copy = last.cloneNode(false) as OverlayElement;
    copy.setAttribute('data-index', String(all.length));
    last.parentNode!.insertBefore(copy, last.nextSibling);
    extra.push(copy);
    all.push(copy);
  }
  return all;
}

function drawSelection(
  els: SelectionElements,
  frame: DrawingFrame | null,
  toScreen: (p: Point) => Point,
  extra: OverlayElement[] = [],
): void {
  const shapes = selectionShapes(frame?.selection, toScreen);
  handleElements(els.handles, extra, shapes.handles.length).forEach((el, i) => {
    const p = shapes.handles[i];
    if (p === undefined) {
      el.setAttribute('display', 'none');
      return;
    }
    el.setAttribute('cx', n(p.x));
    el.setAttribute('cy', n(p.y));
    if (i === shapes.active) el.setAttribute('data-active', 'true');
    else el.removeAttribute('data-active');
    el.removeAttribute('display');
  });
  showPath(els.leaders, shapes.leaders);
  showPath(els.ticks, shapes.ticks);
  showChip(els.chips[0], shapes.left);
  showChip(els.chips[1], shapes.right);
  showChip(els.size, shapes.size);
}

export function previewPath(
  shapes: readonly PickShape[],
  toScreen: (p: Point) => Point,
): string | null {
  if (shapes.length === 0) return null;
  return shapes
    .map((s) =>
      s.kind !== 'bar'
        ? `M ${s.points.map((q) => xy(toScreen(q))).join(' L ')} Z`
        : `M ${xy(toScreen(s.from))} L ${xy(toScreen(s.to))}`,
    )
    .join(' ');
}

export function sketchPath(
  shapes: readonly SketchShape[],
  live: readonly Point[] | null,
  toScreen: (p: Point) => Point,
): string | null {
  const runs = shapes.map((s) => sketchPoints(s));
  if (live !== null && live.length > 0) runs.push([...live]);
  const parts = runs
    .filter((r) => r.length > 0)
    .map((r) => `M ${r.map((p) => xy(toScreen(p))).join(' L ')}`);
  return parts.length === 0 ? null : parts.join(' ');
}

export function createToolOverlay(
  els: {
    band: OverlayElement;
    marker: OverlayElement;
    opening?: OpeningElements;
    preview?: OverlayElement;
    selection?: SelectionElements;
    sketch?: OverlayElement;
    // EZD-2037: the selected sketch stroke.
    sketchSelected?: OverlayElement;
    measure?: ChipElements;
  },
  toScreen: (p: Point) => Point,
): { draw(frame: DrawingFrame | null): void } {
  const extraHandles: OverlayElement[] = [];
  return {
    draw(frame) {
      if (els.opening !== undefined) drawOpening(els.opening, frame, toScreen);
      if (els.selection !== undefined) drawSelection(els.selection, frame, toScreen, extraHandles);
      if (els.sketch !== undefined) {
        const d = sketchPath(frame?.sketch?.shapes ?? [], frame?.sketch?.live ?? null, toScreen);
        if (d === null) els.sketch.setAttribute('display', 'none');
        else {
          els.sketch.setAttribute('d', d);
          els.sketch.removeAttribute('display');
        }
      }
      if (els.sketchSelected !== undefined) {
        const picked = frame?.sketch?.selected ?? null;
        const d = picked === null ? null : sketchPath([picked], null, toScreen);
        if (d === null) els.sketchSelected.setAttribute('display', 'none');
        else {
          els.sketchSelected.setAttribute('d', d);
          els.sketchSelected.removeAttribute('display');
        }
      }
      if (els.measure !== undefined) {
        const m = frame?.measure;
        let place: ChipPlace | null = null;
        if (m && frame.from !== null && frame.to !== null) {
          const a = toScreen(frame.from);
          const b = toScreen(frame.to);
          place = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 - 16, text: m };
        }
        showChip(els.measure, place);
      }
      if (els.preview !== undefined) {
        const d = previewPath(frame?.preview ?? [], toScreen);
        if (d === null) {
          els.preview.setAttribute('display', 'none');
        } else {
          els.preview.setAttribute('d', d);
          els.preview.removeAttribute('display');
        }
      }
      const shapes = overlayShapes(frame, toScreen);
      if (shapes.band === null) {
        els.band.setAttribute('display', 'none');
      } else {
        els.band.removeAttribute('display');
        els.band.setAttribute('d', shapes.band);
      }
      if (shapes.marker === null) {
        els.marker.setAttribute('display', 'none');
        els.marker.removeAttribute('data-snap-kind');
        els.marker.removeAttribute('data-shape');
      } else {
        els.marker.setAttribute('d', shapes.marker.d);
        els.marker.setAttribute('data-snap-kind', shapes.marker.kind);
        els.marker.setAttribute('data-shape', shapes.marker.shape);
        els.marker.removeAttribute('display');
      }
    },
  };
}
