// EZD-804 (S10 Hatch swatch "Applies hatch to the selected closed region", Tool: Hatch "Click a closed region to fill
// with the active hatch"; vault/build/assumptions/EZD-804.md Settled "The ten standard hatches", "Closed region for
// Hatch and Extrude", "Custom hatches"): a detail's closed regions and its hatches as EZD-238 drawing items.
// - A closed region is a rectangle, circle or closed polyline, or a loop of lines and arcs whose ends meet within
//   1/64" (coordsEqual). A click fills the smallest closed region holding the point.
// - The ten standard patterns are drawn at paper size (paper inches, turned into model inches by the scale the detail
//   draws at), so the canvas and the printed sheet show the same pattern. Patterns are anchored to the detail's
//   origin and never random, so a hatch draws the same every time.
// Real inches, y up. Pure; no DOM.
import type { DetailData, DetailHatch, DetailHatchFill, DetailShape, Point } from '../schema';
import { pointsEqual } from '../tolerance';
import { arcOutline, insideShape, normalizeAngle } from './detail-shapes';
import { hatchSegments } from './hatch';
import type { DrawingItem, Segment } from './types';

/** A closed region: its polygon (arcs as short chords), its anchor shape and, for a loop, the loop's shapes in order. */
export type DetailRegion = { shapeId: string; edges: string[] | null; polygon: Point[] };

const TAU = 2 * Math.PI;

/** The signed area of a polygon (counter-clockwise positive). */
export function polygonArea(pts: readonly Point[]): number {
  let a = 0;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++)
    a += (pts[j]!.x + pts[i]!.x) * (pts[i]!.y - pts[j]!.y);
  return a / 2;
}

/** Even-odd test: is p inside the polygon? */
export function insidePolygon(pts: readonly Point[], p: Point): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const a = pts[i]!;
    const b = pts[j]!;
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x)
      inside = !inside;
  }
  return inside;
}

/** The polygon of a closed shape (rectangle, circle, closed polyline); null for an open shape. */
export function closedShapePolygon(s: DetailShape): Point[] | null {
  switch (s.kind) {
    case 'rectangle':
      return [s.a, { x: s.b.x, y: s.a.y }, s.b, { x: s.a.x, y: s.b.y }];
    case 'circle':
      return arcOutline(s.center, s.radius, 0, TAU).slice(0, -1);
    case 'polyline':
      return s.closed ? [...s.points] : null;
    default:
      return null;
  }
}

// ---- Loops of lines and arcs ----

type Edge = { id: string; points: Point[] };

// A line or an arc as its points from one end to the other; other shapes are not loop edges.
function edgeOf(s: DetailShape): Edge | null {
  if (s.kind === 'line') return { id: s.id, points: [s.a, s.b] };
  if (s.kind === 'arc') return { id: s.id, points: arcOutline(s.center, s.radius, s.start, s.end) };
  return null;
}

type Half = { edge: number; from: number; to: number; angle: number; points: Point[] };

/**
 * The faces of the plan graph the lines and arcs make, ends joined within 1/64": each bounded face is a loop, counter-
 * clockwise, with the shapes on its edge in order (an edge passed on both sides, a spur, is not part of the loop).
 */
export function lineLoops(shapes: readonly DetailShape[]): DetailRegion[] {
  const edges = shapes.map(edgeOf).filter((e): e is Edge => e !== null);
  const nodes: Point[] = [];
  const nodeOf = (p: Point): number => {
    const i = nodes.findIndex((n) => pointsEqual(n, p));
    if (i >= 0) return i;
    nodes.push(p);
    return nodes.length - 1;
  };
  const halves: Half[] = [];
  const out = new Map<number, number[]>();
  edges.forEach((e, k) => {
    const a = nodeOf(e.points[0]!);
    const b = nodeOf(e.points[e.points.length - 1]!);
    if (a === b) return;
    const dir = (p: Point, q: Point) => Math.atan2(q.y - p.y, q.x - p.x);
    const fwd = e.points;
    const back = [...e.points].reverse();
    for (const [from, to, pts] of [
      [a, b, fwd],
      [b, a, back],
    ] as const) {
      halves.push({ edge: k, from, to, angle: normalizeAngle(dir(pts[0]!, pts[1]!)), points: pts });
      out.set(from, [...(out.get(from) ?? []), halves.length - 1]);
    }
  });
  for (const list of out.values()) list.sort((x, y) => halves[x]!.angle - halves[y]!.angle);
  // The twin of half h is h ^ 1 (pushed in pairs).
  const used = new Set<number>();
  const loops: DetailRegion[] = [];
  for (let start = 0; start < halves.length; start++) {
    if (used.has(start)) continue;
    const face: number[] = [];
    let h = start;
    // Walk with the face on the left: at each node take the next half clockwise from the way back.
    while (!used.has(h)) {
      used.add(h);
      face.push(h);
      const twin = h ^ 1;
      const around = out.get(halves[h]!.to)!;
      const i = around.indexOf(twin);
      h = around[(i - 1 + around.length) % around.length]!;
    }
    if (h !== start) continue;
    const polygon: Point[] = [];
    for (const f of face) polygon.push(...halves[f]!.points.slice(0, -1));
    if (polygonArea(polygon) <= 0) continue;
    const count = new Map<number, number>();
    for (const f of face) count.set(halves[f]!.edge, (count.get(halves[f]!.edge) ?? 0) + 1);
    const ids = face
      .filter((f) => count.get(halves[f]!.edge) === 1)
      .map((f) => edges[halves[f]!.edge]!.id);
    if (ids.length < 2) continue;
    loops.push({ shapeId: ids[0]!, edges: ids, polygon });
  }
  return loops;
}

/** Every closed region of the shapes: closed shapes, then loops of lines and arcs. */
export function closedRegions(shapes: readonly DetailShape[]): DetailRegion[] {
  const out: DetailRegion[] = [];
  for (const s of shapes) {
    const polygon = closedShapePolygon(s);
    if (polygon !== null) out.push({ shapeId: s.id, edges: null, polygon });
  }
  return [...out, ...lineLoops(shapes)];
}

/** S10 Tool: Hatch: the smallest closed region holding p; null when p is in none. */
export function regionAt(shapes: readonly DetailShape[], p: Point): DetailRegion | null {
  let best: DetailRegion | null = null;
  let bestArea = Infinity;
  const byId = new Map(shapes.map((s) => [s.id, s]));
  for (const r of closedRegions(shapes)) {
    const s = byId.get(r.shapeId);
    const inside =
      r.edges === null && s !== undefined ? insideShape(s, p) : insidePolygon(r.polygon, p);
    if (!inside) continue;
    const area = Math.abs(polygonArea(r.polygon));
    if (area < bestArea) {
      best = r;
      bestArea = area;
    }
  }
  return best;
}

/** The region a stored hatch fills: its closed shape, or its loop chained end to end; null once it no longer closes. */
export function hatchPolygon(
  h: Pick<DetailHatchFill, 'shapeId' | 'edges'>,
  shapes: readonly DetailShape[],
): Point[] | null {
  const byId = new Map(shapes.map((s) => [s.id, s]));
  if (h.edges === undefined) {
    const s = byId.get(h.shapeId);
    return s === undefined ? null : closedShapePolygon(s);
  }
  const polygon: Point[] = [];
  let at: Point | null = null;
  let first: Point | null = null;
  for (const id of h.edges) {
    const s = byId.get(id);
    const e = s === undefined ? null : edgeOf(s);
    if (e === null) return null;
    let pts = e.points;
    if (at !== null) {
      if (pointsEqual(pts[pts.length - 1]!, at)) pts = [...pts].reverse();
      else if (!pointsEqual(pts[0]!, at)) return null;
    } else if (h.edges.length > 1) {
      // Orient the first edge so its far end meets the second.
      const next = byId.get(h.edges[1]!);
      const ne = next === undefined ? null : edgeOf(next);
      if (ne === null) return null;
      const end = pts[pts.length - 1]!;
      const meets = (p: Point) =>
        pointsEqual(p, ne.points[0]!) || pointsEqual(p, ne.points[ne.points.length - 1]!);
      if (!meets(end)) pts = [...pts].reverse();
    }
    first ??= pts[0]!;
    polygon.push(...pts.slice(0, -1));
    at = pts[pts.length - 1]!;
  }
  return at !== null && first !== null && pointsEqual(at, first) && polygon.length >= 3
    ? polygon
    : null;
}

// ---- Patterns ----

/** Clip a segment to a polygon (even-odd): the parts of it inside. */
export function clipSegment(polygon: readonly Point[], a: Point, b: Point): Segment[] {
  const ts = [0, 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const p = polygon[j]!;
    const q = polygon[i]!;
    const ex = q.x - p.x;
    const ey = q.y - p.y;
    const den = dx * ey - dy * ex;
    if (den === 0) continue;
    const t = ((p.x - a.x) * ey - (p.y - a.y) * ex) / den;
    const u = ((p.x - a.x) * dy - (p.y - a.y) * dx) / den;
    if (t > 0 && t < 1 && u >= 0 && u <= 1) ts.push(t);
  }
  ts.sort((x, y) => x - y);
  const at = (t: number): Point => ({ x: a.x + t * dx, y: a.y + t * dy });
  const out: Segment[] = [];
  for (let i = 1; i < ts.length; i++) {
    const t0 = ts[i - 1]!;
    const t1 = ts[i]!;
    if (t1 - t0 < 1e-9) continue;
    if (insidePolygon(polygon, at((t0 + t1) / 2))) {
      out.push({ from: at(t0), to: at(t1) });
    }
  }
  return out;
}

const clipChain = (polygon: readonly Point[], pts: readonly Point[]): Segment[] => {
  const out: Segment[] = [];
  for (let i = 1; i < pts.length; i++) out.push(...clipSegment(polygon, pts[i - 1]!, pts[i]!));
  return out;
};

type Box = { minX: number; minY: number; maxX: number; maxY: number };
const boxOf = (pts: readonly Point[]): Box => ({
  minX: Math.min(...pts.map((p) => p.x)),
  minY: Math.min(...pts.map((p) => p.y)),
  maxX: Math.max(...pts.map((p) => p.x)),
  maxY: Math.max(...pts.map((p) => p.y)),
});

/** The most marks one pattern draws; a larger region coarsens its stipple so a hatch stays quick to draw. */
const MAX_MARKS = 40000;

// A whole number hashed to [0, 1): the same cell always jitters the same way.
const hash = (i: number, j: number, k: number): number => {
  let h = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k, 83492791)) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
};

/** Paper inches of each pattern's spacing (Settled "The ten standard hatches"). */
export const HATCH_PAPER_IN = {
  /** Wood: wavy grain lines, apart, wave height and wave length. */
  woodSpacing: 1 / 8,
  woodAmplitude: 1 / 32,
  woodWave: 1 / 2,
  /** Steel: tight 45° lines. */
  steel: 1 / 32,
  /** CMU: 45° crosshatch. */
  cmu: 1 / 8,
  /** Plywood: parallel lines with the grain. */
  plywood: 1 / 16,
  /** Gypsum stipple, MDF dense stipple, concrete stipple: the grid a dot sits in. */
  gypsum: 1 / 16,
  mdf: 1 / 32,
  concrete: 1 / 16,
  /** Concrete's small triangles: one per cell of this size, this wide. */
  concreteAggregate: 1 / 4,
  concreteTriangle: 1 / 16,
  /** Tile: square grid. */
  tile: 1 / 4,
  /** A custom hatch until its look is set in Settings (EZD-817): 45° lines this far apart. */
  custom: 3 / 32,
  /** Epoxy/grout's solid fill: lines closer than the Cut pen is wide. */
  solid: 1 / 64,
  /** A stipple dot's length (its round cap makes it a dot). */
  dot: 1 / 128,
} as const;

function stipple(
  polygon: readonly Point[],
  cellIn: number,
  dotIn: number,
  seed: number,
): Segment[] {
  const b = boxOf(polygon);
  let cell = cellIn;
  while (((b.maxX - b.minX) / cell) * ((b.maxY - b.minY) / cell) > MAX_MARKS) cell *= 2;
  const out: Segment[] = [];
  for (let i = Math.floor(b.minX / cell); i * cell <= b.maxX; i++)
    for (let j = Math.floor(b.minY / cell); j * cell <= b.maxY; j++) {
      const p = { x: (i + hash(i, j, seed)) * cell, y: (j + hash(i, j, seed + 1)) * cell };
      if (!insidePolygon(polygon, p)) continue;
      out.push({ from: p, to: { x: p.x + dotIn, y: p.y } });
    }
  return out;
}

function waves(polygon: readonly Point[], k: number): Segment[] {
  const b = boxOf(polygon);
  const spacing = HATCH_PAPER_IN.woodSpacing * k;
  const amp = HATCH_PAPER_IN.woodAmplitude * k;
  const wave = HATCH_PAPER_IN.woodWave * k;
  const step = wave / 16;
  const out: Segment[] = [];
  for (let j = Math.floor((b.minY - amp) / spacing); j * spacing <= b.maxY + amp; j++) {
    const pts: Point[] = [];
    for (let x = Math.floor(b.minX / step) * step; x <= b.maxX + step; x += step)
      pts.push({ x, y: j * spacing + amp * Math.sin((TAU * x) / wave) });
    out.push(...clipChain(polygon, pts));
  }
  return out;
}

// Insulation batt: one looping line along the region's long side, the loops as tall as the region is thick.
function batt(polygon: readonly Point[]): Segment[] {
  const b = boxOf(polygon);
  const wide = b.maxX - b.minX >= b.maxY - b.minY;
  const len = wide ? b.maxX - b.minX : b.maxY - b.minY;
  const thick = wide ? b.maxY - b.minY : b.maxX - b.minX;
  if (!(thick > 0)) return [];
  const pitch = thick / 2;
  const r = thick / 4;
  const pts: Point[] = [];
  const turns = Math.ceil(len / pitch) + 1;
  for (let i = 0; i <= turns * 24; i++) {
    const t = (i / 24) * TAU;
    const along = (pitch * t) / TAU - r * Math.sin(t);
    const across = (thick / 2) * 0.9 * Math.cos(t);
    pts.push(
      wide
        ? { x: b.minX + along, y: (b.minY + b.maxY) / 2 + across }
        : { x: (b.minX + b.maxX) / 2 + across, y: b.minY + along },
    );
  }
  return clipChain(polygon, pts);
}

function triangles(polygon: readonly Point[], k: number): Segment[] {
  const b = boxOf(polygon);
  const cell = HATCH_PAPER_IN.concreteAggregate * k;
  const side = HATCH_PAPER_IN.concreteTriangle * k;
  const out: Segment[] = [];
  if (((b.maxX - b.minX) / cell) * ((b.maxY - b.minY) / cell) > MAX_MARKS) return out;
  for (let i = Math.floor(b.minX / cell); i * cell <= b.maxX; i++)
    for (let j = Math.floor(b.minY / cell); j * cell <= b.maxY; j++) {
      const c = {
        x: (i + 0.2 + 0.6 * hash(i, j, 7)) * cell,
        y: (j + 0.2 + 0.6 * hash(i, j, 8)) * cell,
      };
      const turn = hash(i, j, 9) * TAU;
      const corner = (n: number): Point => ({
        x: c.x + (side / Math.sqrt(3)) * Math.cos(turn + (n * TAU) / 3),
        y: c.y + (side / Math.sqrt(3)) * Math.sin(turn + (n * TAU) / 3),
      });
      out.push(...clipChain(polygon, [corner(0), corner(1), corner(2), corner(0)]));
    }
  return out;
}

const lines = (polygon: Point[], angles: readonly number[], spacing: number): Segment[] =>
  angles.flatMap((a) => hatchSegments(polygon, a, spacing));

/**
 * A pattern's marks in a region, for a detail drawn at `paperPerModelIn` paper inches per model inch. `solid` is true
 * for Epoxy/grout's solid dark fill: 45° lines 1/64" apart, drawn with the Cut pen (0.50 mm) so they overlap and print
 * solid black.
 */
export function hatchPatternSegments(
  pattern: DetailHatch,
  polygon: Point[],
  paperPerModelIn: number,
): { solid: boolean; segments: Segment[] } {
  const k = 1 / paperPerModelIn;
  const P = HATCH_PAPER_IN;
  const marks = (segments: Segment[]) => ({ solid: false, segments });
  switch (pattern) {
    case 'wood':
      return marks(waves(polygon, k));
    case 'steel':
      return marks(lines(polygon, [45], P.steel * k));
    case 'gypsum':
      return marks(stipple(polygon, P.gypsum * k, P.dot * k, 1));
    case 'cmu':
      return marks(lines(polygon, [45, 135], P.cmu * k));
    case 'plywood':
      return marks(lines(polygon, [0], P.plywood * k));
    case 'mdf':
      return marks(stipple(polygon, P.mdf * k, P.dot * k, 3));
    case 'concrete':
      return marks([...stipple(polygon, P.concrete * k, P.dot * k, 5), ...triangles(polygon, k)]);
    case 'insulation':
      return marks(batt(polygon));
    case 'tile':
      return marks(lines(polygon, [0, 90], P.tile * k));
    case 'epoxy_grout':
      return { solid: true, segments: lines(polygon, [45], P.solid * k) };
    case 'custom':
      return marks(lines(polygon, [45], P.custom * k));
  }
}

/** A detail's paper inches per model inch at its own scale (NTS draws as 1 1/2" = 1'-0"). */
export const detailPaperPerModelIn = (scaleInPerFt: number): number => scaleInPerFt / 12;

/**
 * The detail's hatches as drawing items (real inches), only those on a shown layer whose region still closes; each
 * hatch draws with the light pen (Beyond, 0.18 mm), Epoxy/grout's solid fill with the Cut pen (0.50 mm).
 */
export function detailHatchItems(
  d: Pick<DetailData, 'shapes' | 'hatches'>,
  shownLayers: ReadonlySet<string>,
  paperPerModelIn: number,
): DrawingItem[] {
  const items: DrawingItem[] = [];
  if (!(paperPerModelIn > 0)) return items;
  const shapes = d.shapes.filter((s) => shownLayers.has(s.layer));
  for (const h of d.hatches) {
    if (!shownLayers.has(h.layer)) continue;
    const polygon = hatchPolygon(h, shapes);
    if (polygon === null) continue;
    const base = { layer: 'new' as const, objectId: h.id };
    const p = hatchPatternSegments(h.pattern, polygon, paperPerModelIn);
    items.push({
      ...base,
      kind: 'hatch',
      role: p.solid ? 'cut' : 'beyond',
      boundary: polygon,
      segments: p.segments,
    });
  }
  return items;
}

/**
 * The detail with `pattern` filling `region`: a hatch already on that region takes the new pattern (one hatch per
 * region), otherwise a new hatch on `layer`.
 */
export function withHatch(
  d: DetailData,
  region: Pick<DetailRegion, 'shapeId' | 'edges'>,
  pattern: { pattern: DetailHatch; libraryHatchId: string | null },
  o: { id: string; layer: string },
): DetailData {
  const key = (h: { shapeId: string; edges?: readonly string[] | null }) =>
    h.edges === undefined || h.edges === null ? h.shapeId : [...h.edges].sort().join(',');
  const target = key(region);
  const libraryHatchId = pattern.pattern === 'custom' ? pattern.libraryHatchId : null;
  const at = d.hatches.findIndex((h) => key(h) === target);
  if (at >= 0)
    return {
      ...d,
      hatches: d.hatches.map((h, i) =>
        i === at ? { ...h, pattern: pattern.pattern, libraryHatchId } : h,
      ),
    };
  const hatch: DetailHatchFill = {
    id: o.id,
    pattern: pattern.pattern,
    libraryHatchId,
    shapeId: region.shapeId,
    ...(region.edges === null ? {} : { edges: region.edges }),
    layer: o.layer,
  };
  return { ...d, hatches: [...d.hatches, hatch] };
}
