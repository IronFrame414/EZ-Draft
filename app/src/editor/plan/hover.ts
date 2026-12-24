// EZD-207b Build step 4 (vault/plans/EZD-207b.md section 1 Decided "Hit test", "Quad", "Tolerance", "Index sync",
// "Highlight shape"; C3-C5; P206 seam "EZD-207 hover"; Q-0563; 11 rule 4): the wall under a point through the
// EZD-206 spatial index (one query, never a scan), the index kept current per changed wall, and the highlight fill.
// EZD-208a Build step 3 (vault/plans/EZD-208a.md section 3 A1-A3; section 1 R11): the hover modes, the picker and
// body lookup types, and one object set's drawn geometry for the selection and the hover.
import {
  CORNER_CONFLICT_MARKER_PREFIX,
  SNAP_CAPTURE_PX,
  createWallSnapIndex,
  parseStoredObject,
  pointInRing,
  wallFaceLines,
  type DrawingLayer,
  type DrawingList,
  type Point,
  type WallObject,
  type WallSnapIndex,
} from '@ezdraft/geometry';
import { objectShownBy, type PhaseFilter } from '../../lib/plan/phase-view';
import type { Objects } from '../model/patches';
import { buildPlanBatches } from './batches';

export const HOVER_CAPTURE_PX = SNAP_CAPTURE_PX;
export const HOVER_FILL_OPACITY = 0.35;
export const HIGHLIGHT_RENDER_ORDER = 2.5;

export const HIGHLIGHT_LINE_RENDER_ORDER = 3.6;

export type HoverMode = 'wall' | 'select' | 'off';

export type HoverPicker = (screen: Point) => string | null;

export type BodyLookup = (id: string) => readonly Point[] | null;

// EZD-218 (Q-0676 (a)): a room's boundary, drawn as lines with no fill when it is selected or hovered.
export type OutlineLookup = (id: string) => readonly Point[] | null;

export type ObjectGeometry = { fill: Float32Array; body: Float32Array; segments: Float32Array };

const OBJECT_LAYERS: ReadonlySet<DrawingLayer> = new Set(['existing', 'demo', 'new', 'flagged']);

export function wallQuad(wall: WallObject): Point[] {
  const { left, right } = wallFaceLines(wall.data);
  return [left.start, left.end, right.end, right.start];
}

function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function pickWall(index: WallSnapIndex, p: Point, toleranceIn: number): string | null {
  if (!Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  if (!Number.isFinite(toleranceIn) || !(toleranceIn > 0)) return null;
  const t = toleranceIn;
  const ids = index.spatial.query({ minX: p.x - t, minY: p.y - t, maxX: p.x + t, maxY: p.y + t });
  let best: { id: string; d: number } | null = null;
  for (const id of ids) {
    const w = index.getWall(id);
    if (w === undefined) continue;
    const quad = wallQuad(w);
    let d = 0;
    if (!pointInRing(p, quad)) {
      d = Infinity;
      for (let i = 0; i < quad.length; i++) {
        d = Math.min(d, distanceToSegment(p, quad[i], quad[(i + 1) % quad.length]));
      }
    }
    if (d <= t && (best === null || d < best.d)) best = { id, d };
  }
  return best === null ? null : best.id;
}

export function objectGeometry(
  list: DrawingList | null,
  ids: ReadonlySet<string>,
  bodyOf: BodyLookup | null,
  outlineOf: OutlineLookup | null = null,
): ObjectGeometry {
  if (list === null || ids.size === 0) {
    return { fill: new Float32Array(0), body: new Float32Array(0), segments: new Float32Array(0) };
  }
  const kept = list.items.filter(
    (item) =>
      (item.kind === 'line' || item.kind === 'arc' || item.kind === 'fill') &&
      OBJECT_LAYERS.has(item.layer) &&
      ids.has(item.objectId.toLowerCase()),
  );
  const fill: number[] = [];
  const segments: number[] = [];
  for (const batch of buildPlanBatches({ ...list, items: kept })) {
    const target = batch.kind === 'fill' ? fill : segments;
    for (const v of batch.positions) target.push(v);
  }
  const body: number[] = [];
  if (bodyOf !== null) {
    for (const id of ids) {
      const q = bodyOf(id);
      if (q === null) continue;
      const [p0, p1, p2, p3] = q as readonly [Point, Point, Point, Point];
      for (const v of [p0, p1, p2, p0, p2, p3]) body.push(v.x, v.y, 0);
      for (const [a, b] of [
        [p0, p1],
        [p1, p2],
        [p2, p3],
        [p3, p0],
      ] as const) {
        segments.push(a.x, a.y, 0, b.x, b.y, 0);
      }
    }
  }
  if (outlineOf !== null) {
    for (const id of ids) {
      const ring = outlineOf(id);
      if (ring === null) continue;
      for (let i = 0; i < ring.length; i++) {
        const a = ring[i]!;
        const b = ring[(i + 1) % ring.length]!;
        segments.push(a.x, a.y, 0, b.x, b.y, 0);
      }
    }
  }
  return {
    fill: Float32Array.from(fill),
    body: Float32Array.from(body),
    segments: Float32Array.from(segments),
  };
}

export type HoverIndex = {
  readonly index: WallSnapIndex;
  readonly floorId: string | null;
  // EZD-214: a wall the phase view hides is not in the index; a new filter version resyncs in full.
  sync(
    objects: Objects,
    floorId: string | null,
    changedIds: readonly string[],
    phase?: PhaseFilter | null,
  ): number;
};

function wallOnFloor(
  id: string,
  objects: Objects,
  floorId: string | null,
  phase: PhaseFilter | null,
): WallObject | null {
  const value = objects.get(id);
  if (value === undefined || floorId === null) return null;
  const r = parseStoredObject({
    id,
    type: value.type,
    schema_version: value.schemaVersion,
    data: value.data,
  });
  if (!r.ok || r.object.type !== 'wall') return null;
  // EZD-3036: a wall on a hidden model layer (Walls, or Demo for a demo wall) is not hovered.
  if (!objectShownBy(phase, 'wall', r.object.data.status, undefined, id)) return null;
  return r.object.data.level.toLowerCase() === floorId.toLowerCase() ? r.object : null;
}

export function createHoverIndex(): HoverIndex {
  let index = createWallSnapIndex([]);
  let floor: string | null = null;
  let version: number | null = null;
  return {
    get index() {
      return index;
    },
    get floorId() {
      return floor;
    },
    sync(objects, floorId, changedIds, phase = null) {
      const v = phase === null ? null : phase.version();
      if (floorId !== floor || v !== version) {
        index = createWallSnapIndex([]);
        floor = floorId;
        version = v;
        let count = 0;
        for (const id of objects.keys()) {
          const w = wallOnFloor(id, objects, floorId, phase);
          if (w !== null) {
            index.upsertWall(w);
            count += 1;
          }
        }
        return count;
      }
      let count = 0;
      for (const id of changedIds) {
        const w = wallOnFloor(id, objects, floorId, phase);
        if (w !== null) {
          index.upsertWall(w);
          count += 1;
        } else if (index.removeWall(id)) {
          count += 1;
        }
      }
      return count;
    },
  };
}

// EZD-3021 (AC-EZD-3021-3; vault/build/assumptions/EZD-3021.md): the corner conflict marker under a model point, by
// its drawn triangle's box grown by `toleranceIn` (the hover capture), so the plan can show the marker's hover text.
// Null when no marker is there.
export function cornerConflictMarkerAt(
  list: DrawingList | null,
  p: Point,
  toleranceIn: number,
): string | null {
  if (list === null || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return null;
  const boxes = new Map<string, { minX: number; minY: number; maxX: number; maxY: number }>();
  for (const item of list.items) {
    if (item.kind !== 'line' || !item.objectId.startsWith(CORNER_CONFLICT_MARKER_PREFIX)) continue;
    const b = boxes.get(item.objectId) ?? {
      minX: Infinity,
      minY: Infinity,
      maxX: -Infinity,
      maxY: -Infinity,
    };
    for (const q of [item.from, item.to]) {
      b.minX = Math.min(b.minX, q.x);
      b.minY = Math.min(b.minY, q.y);
      b.maxX = Math.max(b.maxX, q.x);
      b.maxY = Math.max(b.maxY, q.y);
    }
    boxes.set(item.objectId, b);
  }
  const t = Math.max(0, toleranceIn);
  for (const [id, b] of boxes) {
    if (p.x >= b.minX - t && p.x <= b.maxX + t && p.y >= b.minY - t && p.y <= b.maxY + t)
      return id;
  }
  return null;
}
