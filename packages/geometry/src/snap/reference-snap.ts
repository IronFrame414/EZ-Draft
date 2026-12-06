// EZD-902 (S11 "Snap to reference": snap, measure and dimension on reference geometry; S03 "Overlay: Architect DXF"
// "Reference is locked under the model; snap and measure work on it"; vault/build/assumptions/EZD-902.md Settled
// "Snap, measure, dimension"): the architect reference's snap index. Each visible layer's snap index joins the
// EZD-206 snap queries (endpoint, midpoint, intersection, nearest on segment) with the same capture distance.
//
// A layer arrives as the reference worker built it (app lib/reference/layer-geometry.ts): its linework vertices,
// the buffer's own snap points (endpoints, vertices, centres, insertion points, grouped by grid cell; EZD-901a), and
// a grid over the linework built here by `referenceSegmentGrid`, in the worker, so the page only looks cells up.
// Coordinates are the layer's own (inches from the reference origin); the index adds the origin.
// Pure: no DOM; vec.ts's clamp is its one helper import.
import type { Point } from '../schema';
import { clamp } from '../vec';

export type ReferenceSnapGrid = {
  originX: number;
  originY: number;
  cellSize: number;
  cols: number;
  rows: number;
};

export type ReferenceSegmentGrid = {
  grid: ReferenceSnapGrid;
  // (cols x rows + 1) offsets into `items`, row-major.
  cells: Uint32Array;
  // Segment numbers, grouped by cell.
  items: Uint32Array;
};

export type ReferenceSnapLayer = {
  // xyz vertices, two per segment; the first `segments` segments are snapped (pattern-hatch lines come after).
  lines: Float32Array;
  segments: number;
  // One per snapped segment: 1 when its middle is a snap (straight entities: lines and polylines), else 0
  // (an arc, circle or curve drawn as chords has no midpoint on each chord).
  straight: Uint8Array;
  // EZD-907 (Pick on a reference entity): one per snapped segment, the entity it belongs to (its ordinal in the
  // layer; an entity's segments are consecutive), and one per entity its DXF type code (the converter's codes).
  segmentEntity?: Uint32Array;
  entityTypes?: Uint8Array;
  // EZD-906 (Tool: Convert): one per entity, its record index in the layer's buffer (EZD-901a's entity table; the
  // conversion job reads picks by that index).
  entityRecord?: Uint32Array;
  // EZD-912 (Q-0786 "Text and hatches are kept as lines and text"): the layer's text, one entry per drawn line of
  // text, read back from the buffer's glyph pens in the worker (app lib/reference/layer-geometry.ts).
  texts?: ReferenceText[];
  segmentGrid: ReferenceSegmentGrid;
  // The buffer's snap points, xy, grouped by cell, and its (cols x rows + 1) cell offsets (counted in points).
  points: Float32Array;
  pointGrid: ReferenceSnapGrid;
  pointCells: Uint32Array;
};

/**
 * EZD-912: one line of reference text, in the layer's own inches: the pen of its first character (on the baseline),
 * the font size (`em`), its turn in radians, its drawn width along the baseline and its characters.
 */
export type ReferenceText = { x: number; y: number; em: number; rot: number; width: number; text: string };

/** EZD-907: the reference entity a click is on: its layer, DXF type code and segments (xy pairs, plan inches). */
export type ReferenceEntityHit = {
  layer: string;
  type: number | null;
  segments: number[];
  // EZD-906: the entity's record index in its layer's buffer, when the layer keeps it.
  record?: number;
};

/** Grid cells across the larger side of a layer's linework (as EZD-901a's snap point grid). */
export const REFERENCE_SEGMENT_GRID_CELLS = 64;
/** At most this many segments near the pointer are crossed with each other for intersections. */
export const REFERENCE_INTERSECTION_SEGMENTS = 256;

/** The grid over the first `segments` segments of `lines` (xyz, two vertices each); runs in the worker. */
export function referenceSegmentGrid(lines: Float32Array, segments: number): ReferenceSegmentGrid {
  if (segments <= 0) {
    return {
      grid: { originX: 0, originY: 0, cellSize: 1, cols: 0, rows: 0 },
      cells: new Uint32Array(1),
      items: new Uint32Array(0),
    };
  }
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let s = 0; s < segments; s++) {
    const r = s * 6;
    for (const k of [0, 3]) {
      const x = lines[r + k]!;
      const y = lines[r + k + 1]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  const cellSize = Math.max(1, Math.max(maxX - minX, maxY - minY) / REFERENCE_SEGMENT_GRID_CELLS);
  const cols = Math.floor((maxX - minX) / cellSize) + 1;
  const rows = Math.floor((maxY - minY) / cellSize) + 1;
  const grid = { originX: minX, originY: minY, cellSize, cols, rows };
  const range = (s: number) => {
    const r = s * 6;
    const x0 = Math.min(lines[r]!, lines[r + 3]!);
    const x1 = Math.max(lines[r]!, lines[r + 3]!);
    const y0 = Math.min(lines[r + 1]!, lines[r + 4]!);
    const y1 = Math.max(lines[r + 1]!, lines[r + 4]!);
    return cellRange(grid, x0, y0, x1, y1);
  };
  const counts = new Uint32Array(cols * rows + 1);
  for (let s = 0; s < segments; s++) {
    const [c0, r0, c1, r1] = range(s);
    for (let row = r0; row <= r1; row++)
      for (let col = c0; col <= c1; col++) counts[row * cols + col + 1]! += 1;
  }
  for (let i = 1; i < counts.length; i++) counts[i]! += counts[i - 1]!;
  const cells = counts.slice();
  const fill = counts.slice(0, cols * rows);
  const items = new Uint32Array(cells[cols * rows]!);
  for (let s = 0; s < segments; s++) {
    const [c0, r0, c1, r1] = range(s);
    for (let row = r0; row <= r1; row++)
      for (let col = c0; col <= c1; col++) items[fill[row * cols + col]!++] = s;
  }
  return { grid, cells, items };
}

// The grid cells (inclusive) a box covers, clamped to the grid.
function cellRange(
  g: ReferenceSnapGrid,
  minX: number,
  minY: number,
  maxX: number,
  maxY: number,
): [number, number, number, number] {
  return [
    clamp(Math.floor((minX - g.originX) / g.cellSize), 0, g.cols - 1),
    clamp(Math.floor((minY - g.originY) / g.cellSize), 0, g.rows - 1),
    clamp(Math.floor((maxX - g.originX) / g.cellSize), 0, g.cols - 1),
    clamp(Math.floor((maxY - g.originY) / g.cellSize), 0, g.rows - 1),
  ];
}

// Whether a box reaches the grid at all.
const touches = (g: ReferenceSnapGrid, minX: number, minY: number, maxX: number, maxY: number) =>
  g.cols > 0 &&
  g.rows > 0 &&
  maxX >= g.originX &&
  maxY >= g.originY &&
  minX <= g.originX + g.cols * g.cellSize &&
  minY <= g.originY + g.rows * g.cellSize;

export type ReferenceCandidate = { point: Point; dist: number };

/** The nearest reference snaps of each kind within `radius` of the cursor (plan inches). */
export type ReferenceCandidates = {
  // Endpoints, vertices, centres, insertion points and linework intersections.
  endpoint: ReferenceCandidate | null;
  midpoint: ReferenceCandidate | null;
  // The nearest point on a line.
  nearest: ReferenceCandidate | null;
};

export type ReferenceSnapKinds = { endpoints: boolean; midpoints: boolean; faces: boolean };

export interface ReferenceSnapIndex {
  /** The plan position of the layers' (0, 0): the reference origin. */
  setOrigin(origin: Point): void;
  addLayer(name: string, layer: ReferenceSnapLayer): void;
  /** EZD-904's Snap on/off per layer; on by default. */
  setLayerSnap(name: string, on: boolean): void;
  /** EZD-904: a hidden layer (its eye off) neither snaps nor is hit; shown by default; kept for layers added later. */
  setLayerShown(name: string, shown: boolean): void;
  clear(): void;
  layerCount(): number;
  candidates(cursor: Point, radius: number, kinds: ReferenceSnapKinds): ReferenceCandidates;
  /** Whether a reference line passes within `tolerance` of the point (plan inches). */
  hit(p: Point, tolerance: number): boolean;
  /** EZD-907: the shown entity nearest the point within `tolerance` (plan inches), or null. */
  entityAt(p: Point, tolerance: number): ReferenceEntityHit | null;
  /**
   * EZD-912 (the gray copy a section or callout started on the reference keeps, Q-0786): the layers as they were
   * added, each with whether it is shown (their line vertices, pattern-hatch lines too, and their text, in the
   * layers' own inches; the caller keeps the shown ones, so this stays one short line of the first download), the origin
   * to add, and, from the plan, how the file sits on it (EZD-903; absent or null: as the file has it). Optional so
   * stand-in indexes need not have it. The lookups are @ezdraft/geometry/detail referenceSegmentsIn and
   * referenceTextsOf, kept out of the editor's first download.
   */
  shownLayers?(): {
    origin: Point;
    // EZD-906: each layer's name (the Convert tool's box select, @ezdraft/geometry/detail referenceRecordsIn).
    layers: readonly { name?: string; shown: boolean; layer: ReferenceSnapLayer }[];
    placement?: { x: number; y: number; rotationDeg: number } | null;
  };
}

type Entry = { name: string; layer: ReferenceSnapLayer; on: boolean; shown: boolean };

function better(
  best: ReferenceCandidate | null,
  x: number,
  y: number,
  c: Point,
): ReferenceCandidate | null {
  const dist = Math.hypot(x - c.x, y - c.y);
  return best === null || dist < best.dist ? { point: { x, y }, dist } : best;
}

function nearestOn(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  c: Point,
): { x: number; y: number } {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((c.x - ax) * dx + (c.y - ay) * dy) / len2));
  return { x: ax + t * dx, y: ay + t * dy };
}

// The crossing of two segments (both ends included), or null when they are parallel or miss.
function crossing(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  cx: number,
  cy: number,
  dx: number,
  dy: number,
): { x: number; y: number } | null {
  const rx = bx - ax;
  const ry = by - ay;
  const sx = dx - cx;
  const sy = dy - cy;
  const den = rx * sy - ry * sx;
  if (den === 0) return null;
  const t = ((cx - ax) * sy - (cy - ay) * sx) / den;
  const u = ((cx - ax) * ry - (cy - ay) * rx) / den;
  const eps = 1e-9;
  if (t < -eps || t > 1 + eps || u < -eps || u > 1 + eps) return null;
  return { x: ax + t * rx, y: ay + t * ry };
}

export function createReferenceSnapIndex(): ReferenceSnapIndex {
  // EZD-904: the hidden layers' names, kept across clear (a layout switch adds the layers again).
  const hidden = new Set<string>();
  let origin: Point = { x: 0, y: 0 };
  let entries: Entry[] = [];

  // The snapped segments of one layer whose cells meet the box (local coordinates), each once.
  const segmentsNear = (
    l: ReferenceSnapLayer,
    minX: number,
    minY: number,
    maxX: number,
    maxY: number,
    out: number[],
  ) => {
    const { grid, cells, items } = l.segmentGrid;
    if (!touches(grid, minX, minY, maxX, maxY)) return;
    const [c0, r0, c1, r1] = cellRange(grid, minX, minY, maxX, maxY);
    const seen = new Set<number>();
    for (let row = r0; row <= r1; row++) {
      for (let col = c0; col <= c1; col++) {
        const cell = row * grid.cols + col;
        for (let i = cells[cell]!; i < cells[cell + 1]!; i++) {
          const s = items[i]!;
          if (seen.has(s)) continue;
          seen.add(s);
          out.push(s);
        }
      }
    }
  };

  const candidatesOf = (
    cursor: Point,
    radius: number,
    kinds: ReferenceSnapKinds,
    everyLayer: boolean,
  ): ReferenceCandidates => {
    let endpoint: ReferenceCandidate | null = null;
    let midpoint: ReferenceCandidate | null = null;
    let nearest: ReferenceCandidate | null = null;
    if (!(radius > 0) || !Number.isFinite(cursor.x) || !Number.isFinite(cursor.y)) {
      return { endpoint, midpoint, nearest };
    }
    // The cursor in the layers' own coordinates.
    const c = { x: cursor.x - origin.x, y: cursor.y - origin.y };
    const minX = c.x - radius;
    const minY = c.y - radius;
    const maxX = c.x + radius;
    const maxY = c.y + radius;
    // Intersections: the snapped segments near the cursor, across every snapped layer.
    const crossings: Array<[Float32Array, number]> = [];
    for (const { layer: l, on, shown } of entries) {
      if (!shown || (!on && !everyLayer)) continue;
      if (kinds.endpoints && touches(l.pointGrid, minX, minY, maxX, maxY)) {
        const g = l.pointGrid;
        const [c0, r0, c1, r1] = cellRange(g, minX, minY, maxX, maxY);
        for (let row = r0; row <= r1; row++) {
          for (let col = c0; col <= c1; col++) {
            const cell = row * g.cols + col;
            for (let i = l.pointCells[cell]!; i < l.pointCells[cell + 1]!; i++) {
              endpoint = better(endpoint, l.points[2 * i]!, l.points[2 * i + 1]!, c);
            }
          }
        }
      }
      if (!kinds.endpoints && !kinds.midpoints && !kinds.faces) continue;
      const near: number[] = [];
      segmentsNear(l, minX, minY, maxX, maxY, near);
      for (const s of near) {
        const r = s * 6;
        const ax = l.lines[r]!;
        const ay = l.lines[r + 1]!;
        const bx = l.lines[r + 3]!;
        const by = l.lines[r + 4]!;
        if (kinds.midpoints && l.straight[s] === 1) {
          midpoint = better(midpoint, (ax + bx) / 2, (ay + by) / 2, c);
        }
        if (kinds.faces) {
          const q = nearestOn(ax, ay, bx, by, c);
          nearest = better(nearest, q.x, q.y, c);
        }
        if (kinds.endpoints && crossings.length < REFERENCE_INTERSECTION_SEGMENTS) {
          crossings.push([l.lines, r]);
        }
      }
    }
    if (kinds.endpoints) {
      for (let i = 0; i < crossings.length; i++) {
        const [la, ra] = crossings[i]!;
        for (let j = i + 1; j < crossings.length; j++) {
          const [lb, rb] = crossings[j]!;
          const p = crossing(
            la[ra]!,
            la[ra + 1]!,
            la[ra + 3]!,
            la[ra + 4]!,
            lb[rb]!,
            lb[rb + 1]!,
            lb[rb + 3]!,
            lb[rb + 4]!,
          );
          if (p !== null) endpoint = better(endpoint, p.x, p.y, c);
        }
      }
    }
    const toPlan = (k: ReferenceCandidate | null): ReferenceCandidate | null =>
      k === null || k.dist > radius
        ? null
        : { point: { x: k.point.x + origin.x, y: k.point.y + origin.y }, dist: k.dist };
    return { endpoint: toPlan(endpoint), midpoint: toPlan(midpoint), nearest: toPlan(nearest) };
  };

  return {
    setOrigin(o) {
      origin = { x: o.x, y: o.y };
    },
    addLayer(name, layer) {
      const on = entries.find((e) => e.name === name)?.on ?? true;
      entries.push({ name, layer, on, shown: !hidden.has(name) });
    },
    setLayerSnap(name, on) {
      for (const e of entries) if (e.name === name) e.on = on;
    },
    setLayerShown(name, shown) {
      if (shown) hidden.delete(name);
      else hidden.add(name);
      for (const e of entries) if (e.name === name) e.shown = shown;
    },
    clear() {
      entries = [];
    },
    layerCount: () => entries.length,
    candidates: (cursor, radius, kinds) => candidatesOf(cursor, radius, kinds, false),
    // A click hits any loaded layer's lines, whether or not the layer snaps.
    hit: (p, tolerance) =>
      candidatesOf(p, tolerance, { endpoints: false, midpoints: false, faces: true }, true)
        .nearest !== null,
    entityAt(p, tolerance) {
      if (!(tolerance > 0) || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
      const c = { x: p.x - origin.x, y: p.y - origin.y };
      let best: { entry: Entry; s: number; dist: number } | null = null;
      for (const entry of entries) {
        if (!entry.shown) continue;
        const l = entry.layer;
        const near: number[] = [];
        segmentsNear(l, c.x - tolerance, c.y - tolerance, c.x + tolerance, c.y + tolerance, near);
        for (const s of near) {
          const r = s * 6;
          const q = nearestOn(l.lines[r]!, l.lines[r + 1]!, l.lines[r + 3]!, l.lines[r + 4]!, c);
          const dist = Math.hypot(q.x - c.x, q.y - c.y);
          if (dist <= tolerance && (best === null || dist < best.dist)) best = { entry, s, dist };
        }
      }
      if (best === null) return null;
      const { layer: l, name } = best.entry;
      // The entity's consecutive segments (only the one segment when the layer keeps no entities).
      let first = best.s;
      let last = best.s;
      const own = l.segmentEntity;
      const ordinal = own?.[best.s];
      if (own !== undefined && ordinal !== undefined) {
        while (first > 0 && own[first - 1] === ordinal) first -= 1;
        while (last + 1 < l.segments && own[last + 1] === ordinal) last += 1;
      }
      const segments: number[] = [];
      for (let s = first; s <= last; s++) {
        const r = s * 6;
        segments.push(
          l.lines[r]! + origin.x,
          l.lines[r + 1]! + origin.y,
          l.lines[r + 3]! + origin.x,
          l.lines[r + 4]! + origin.y,
        );
      }
      const type = ordinal !== undefined ? (l.entityTypes?.[ordinal] ?? null) : null;
      // EZD-906: undefined when the layer keeps no record indexes (or the hit has no entity).
      return { layer: name, type, segments, record: l.entityRecord?.[ordinal ?? -1] };
    },
    shownLayers: () => ({ origin, layers: entries }),
  };
}
