// EZD-909a (phase-09 EZD-909a "a markup or model object is affected when it was snapped to a changed entity or lies
// within the tolerance of it"; S11 Validation "which markups and model objects sit on changed areas";
// vault/build/assumptions/EZD-909a.md Settled "Affected"): geometry only, with no new data. A markup or model object
// is affected when any of its points or segments is within the tolerance of a changed entity's old or new geometry
// (its drawn segments, snap points and glyph origins). A snapped point lies on its entity, so distance 0 covers
// "snapped to". Everything here is in the reference file's inches: markup points are stored in the DXF's own units
// (times inchesPerUnit), model objects are in plan inches and come back through the inverse alignment.
import { wallFaceLines, type WallObject } from '@ezdraft/geometry';
import type { ReferenceEntity } from '../reference-dxf/convert';
import type { ReferenceChange } from './diff';

export type Pt = { x: number; y: number };
export type Shapes = { points: Pt[]; segments: Array<[Pt, Pt]> };

// Keys whose {x, y} values are directions or offsets, not places (a fixture's axis, a beam set's shift).
const NOT_PLACES = new Set(['axis', 'direction', 'dir', 'normal', 'shift', 'offset']);

const isPt = (v: unknown): v is Pt =>
  typeof v === 'object' &&
  v !== null &&
  typeof (v as Pt).x === 'number' &&
  typeof (v as Pt).y === 'number' &&
  Number.isFinite((v as Pt).x) &&
  Number.isFinite((v as Pt).y);

// Every place in a stored geometry: each {x, y}, each run of points in an array as a path (closed when `closed`),
// and two named points (start/end, from/to, a/b) as a segment.
export function shapesOf(value: unknown, closed = false): Shapes {
  const out: Shapes = { points: [], segments: [] };
  const walk = (v: unknown) => {
    if (isPt(v)) {
      out.points.push({ x: v.x, y: v.y });
      return;
    }
    if (Array.isArray(v)) {
      const run = v.filter(isPt);
      for (let i = 0; i + 1 < run.length; i++) out.segments.push([run[i], run[i + 1]]);
      if (closed && run.length > 2) out.segments.push([run[run.length - 1], run[0]]);
      for (const x of v) walk(x);
      return;
    }
    if (typeof v !== 'object' || v === null) return;
    const o = v as Record<string, unknown>;
    for (const [a, b] of [
      ['start', 'end'],
      ['from', 'to'],
      ['a', 'b'],
    ] as const) {
      if (isPt(o[a]) && isPt(o[b])) out.segments.push([o[a] as Pt, o[b] as Pt]);
    }
    for (const [k, x] of Object.entries(o)) if (!NOT_PLACES.has(k)) walk(x);
  };
  walk(value);
  return out;
}

// A markup's places in file inches. A cloud is drawn around the box of its corners, so the box's sides count too.
export function markupShapes(kind: string, geometry: unknown, inchesPerUnit: number): Shapes {
  const s = shapesOf(geometry);
  const k = (p: Pt): Pt => ({ x: p.x * inchesPerUnit, y: p.y * inchesPerUnit });
  const out: Shapes = { points: s.points.map(k), segments: s.segments.map(([a, b]) => [k(a), k(b)]) };
  if (kind === 'cloud' && out.points.length >= 2) {
    const xs = out.points.map((p) => p.x);
    const ys = out.points.map((p) => p.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const c = [
      { x: x0, y: y0 },
      { x: x1, y: y0 },
      { x: x1, y: y1 },
      { x: x0, y: y1 },
    ];
    for (let i = 0; i < 4; i++) out.segments.push([c[i], c[(i + 1) % 4]]);
  }
  return out;
}

export type Alignment = { offset_x: number; offset_y: number; rotation_deg: number } | null;

// A model object's places in file inches: its stored geometry (a room's boundary closed), a wall's two faces too,
// through the inverse of the alignment (a file point p sits on the plan at R p + offset; EZD-903).
export function objectShapes(type: string, data: unknown, alignment: Alignment): Shapes {
  const geometry = (data as { geometry?: unknown } | null)?.geometry;
  const s = shapesOf(geometry, type === 'room');
  if (type === 'wall') {
    try {
      const { left, right } = wallFaceLines(data as WallObject['data']);
      s.segments.push([left.start, left.end], [right.start, right.end]);
    } catch {
      // A wall without a usable thickness keeps its centre line only.
    }
  }
  if (!alignment) return s;
  const t = (-alignment.rotation_deg * Math.PI) / 180;
  const cos = Math.cos(t);
  const sin = Math.sin(t);
  const back = (p: Pt): Pt => {
    const x = p.x - alignment.offset_x;
    const y = p.y - alignment.offset_y;
    return { x: cos * x - sin * y, y: sin * x + cos * y };
  };
  return { points: s.points.map(back), segments: s.segments.map(([a, b]) => [back(a), back(b)]) };
}

function pointSegment(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

const cross = (o: Pt, a: Pt, b: Pt) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);

function segmentsCross(a: Pt, b: Pt, c: Pt, d: Pt): boolean {
  const d1 = cross(c, d, a);
  const d2 = cross(c, d, b);
  const d3 = cross(a, b, c);
  const d4 = cross(a, b, d);
  return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
}

function segmentSegment(a: Pt, b: Pt, c: Pt, d: Pt): number {
  if (segmentsCross(a, b, c, d)) return 0;
  return Math.min(pointSegment(a, c, d), pointSegment(b, c, d), pointSegment(c, a, b), pointSegment(d, a, b));
}

// A changed entity's geometry: segments and marks (x, y pairs), with their box.
export type ChangeGeometry = { segs: number[]; marks: number[]; box: [number, number, number, number] };

export function changeGeometry(entities: ReadonlyArray<ReferenceEntity | null>): ChangeGeometry {
  const segs: number[] = [];
  const marks: number[] = [];
  for (const e of entities) {
    if (!e) continue;
    segs.push(...e.segs);
    marks.push(...e.marks);
  }
  let box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity];
  const grow = (x: number, y: number) => {
    box = [Math.min(box[0], x), Math.min(box[1], y), Math.max(box[2], x), Math.max(box[3], y)];
  };
  for (let i = 0; i < segs.length; i += 2) grow(segs[i], segs[i + 1]);
  for (let i = 0; i < marks.length; i += 2) grow(marks[i], marks[i + 1]);
  return { segs, marks, box };
}

const EPS = 1e-9;

// Whether any place of `s` is within `tol` of the change's geometry (inclusive).
export function touches(s: Shapes, g: ChangeGeometry, tol: number): boolean {
  const lim = tol + EPS;
  const [bx0, by0, bx1, by1] = g.box;
  const outside = (x0: number, y0: number, x1: number, y1: number) =>
    x1 < bx0 - lim || x0 > bx1 + lim || y1 < by0 - lim || y0 > by1 + lim;
  const segAt = (i: number): [Pt, Pt] => [
    { x: g.segs[i], y: g.segs[i + 1] },
    { x: g.segs[i + 2], y: g.segs[i + 3] },
  ];
  for (const p of s.points) {
    if (outside(p.x, p.y, p.x, p.y)) continue;
    for (let i = 0; i < g.segs.length; i += 4) {
      const [a, b] = segAt(i);
      if (pointSegment(p, a, b) <= lim) return true;
    }
    for (let i = 0; i < g.marks.length; i += 2) {
      if (Math.hypot(p.x - g.marks[i], p.y - g.marks[i + 1]) <= lim) return true;
    }
  }
  for (const [a, b] of s.segments) {
    if (outside(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.max(a.x, b.x), Math.max(a.y, b.y))) continue;
    for (let i = 0; i < g.segs.length; i += 4) {
      const [c, d] = segAt(i);
      if (segmentSegment(a, b, c, d) <= lim) return true;
    }
    for (let i = 0; i < g.marks.length; i += 2) {
      if (pointSegment({ x: g.marks[i], y: g.marks[i + 1] }, a, b) <= lim) return true;
    }
  }
  return false;
}

export type AffectedInput = {
  changes: ReferenceChange[];
  oldEntities: readonly ReferenceEntity[];
  newEntities: readonly ReferenceEntity[];
  markups: ReadonlyArray<{ id: string; shapes: Shapes }>;
  objects: ReadonlyArray<{ id: string; shapes: Shapes }>;
  toleranceIn: number;
};

export type AffectedChange = ReferenceChange & { markupIds: string[]; objectIds: string[] };

// Each change with the markups and model objects on it, and the ids of all of them.
export function markAffected(input: AffectedInput): {
  changes: AffectedChange[];
  markupIds: string[];
  objectIds: string[];
} {
  const key = (space: number, layer: string, index: number) => `${space}\u0000${layer}\u0000${index}`;
  const oldBy = new Map(input.oldEntities.map((e) => [key(e.space, e.layer, e.index), e]));
  const newBy = new Map(input.newEntities.map((e) => [key(e.space, e.layer, e.index), e]));
  const markupIds = new Set<string>();
  const objectIds = new Set<string>();
  const changes = input.changes.map((c) => {
    const g = changeGeometry([
      c.old ? (oldBy.get(key(c.space, c.layer, c.old.index)) ?? null) : null,
      c.new ? (newBy.get(key(c.space, c.layer, c.new.index)) ?? null) : null,
    ]);
    // Markups and model objects sit on model space (the plan), never on a paper-space layout's sheet.
    const onModel = c.space === 0;
    const m = onModel ? input.markups.filter((x) => touches(x.shapes, g, input.toleranceIn)).map((x) => x.id) : [];
    const o = onModel ? input.objects.filter((x) => touches(x.shapes, g, input.toleranceIn)).map((x) => x.id) : [];
    m.forEach((id) => markupIds.add(id));
    o.forEach((id) => objectIds.add(id));
    return { ...c, markupIds: m, objectIds: o };
  });
  return { changes, markupIds: [...markupIds].sort(), objectIds: [...objectIds].sort() };
}
