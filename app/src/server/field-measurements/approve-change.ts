// EZD-1413 (S21 Controls "Approve | Updates the model with the field value; then lists every conflict the change creates
// (Round 12)"; Data shown "measurement value as sent, model value, difference"; vault/build/assumptions/EZD-1413.md
// Settled "What Approve changes"): what a field measurement measures in the model, the model's value of it, the change
// Approve saves and the conflicts it creates. Pure: the route reads the objects and their seqs and saves the change
// through saveObjects (save_objects under the edit lock), as EZD-919's Update plan to match does.
// - EZD-310's typed-value rules (lib/imports/review-conflicts.ts typedFix): a wall keeps its start and its end moves
//   along the wall to the field length; an opening keeps its centre and takes the field width (an Auto rough opening
//   follows it); a cabinet member keeps its place in its run (its A side, the run's start side) and takes the field
//   width; a fixture keeps the side nearest point A and takes the field width.
// - The change sets the field value, it does not add the difference, so an Approve sent again changes nothing more.
// - The conflicts are EZD-310's list (itemConflicts) run on the model before the change: the walls, openings and rooms
//   of the object's floor read as review items, the field value as the typed value.
import {
  autoRoughOpening,
  CURRENT_SCHEMA_VERSION,
  type ModelObject,
  type Point,
} from '@ezdraft/geometry';
import type { ReviewItem, ReviewOpening, ReviewRoom, ReviewWall } from '../../lib/imports/review';
import { itemConflicts, typedFix, type Conflict } from '../../lib/imports/review-conflicts';
import type { ObjectChange } from '../model/model';

export type MeasuredKind = 'wall' | 'opening' | 'cabinet' | 'fixture';

export type Measured = {
  kind: MeasuredKind;
  object: ModelObject;
  /** The model's value of what was measured, inches: a wall's length, else the width. */
  modelValue: number;
};

const lower = (s: string) => s.toLowerCase();
const len = (a: Point, b: Point) => Math.hypot(b.x - a.x, b.y - a.y);
const unit = (a: Point, b: Point): Point => {
  const l = len(a, b);
  return l === 0 ? { x: 1, y: 0 } : { x: (b.x - a.x) / l, y: (b.y - a.y) / l };
};

const widthOf = (o: ModelObject): number | null => {
  const w = (o.data as { attributes?: { width?: unknown } }).attributes?.width;
  return typeof w === 'number' && Number.isFinite(w) && w > 0 ? w : null;
};

/** The measured object and its model value; null when the measurement names none, or one the model no longer has. */
export function measuredObject(
  objects: readonly ModelObject[],
  objectId: string | null,
): Measured | null {
  if (objectId === null) return null;
  const object = objects.find((o) => lower(o.id) === lower(objectId));
  if (object === undefined) return null;
  if (object.type === 'wall') {
    const { start, end } = object.data.geometry;
    return { kind: 'wall', object, modelValue: len(start, end) };
  }
  const width = widthOf(object);
  if (width === null) return null;
  if (object.type === 'opening') return { kind: 'opening', object, modelValue: width };
  if (object.type === 'fixture') return { kind: 'fixture', object, modelValue: width };
  if (object.type.startsWith('cabinet_')) return { kind: 'cabinet', object, modelValue: width };
  return null;
}

/** The object as Approve leaves it: the field value set by the kind's rule. */
export function approvedData(m: Measured, measured: number, pointA: Point): Record<string, unknown> {
  const o = m.object;
  if (o.type === 'wall') {
    const { start, end } = o.data.geometry;
    const u = unit(start, end);
    return {
      ...o.data,
      geometry: { ...o.data.geometry, end: { x: start.x + u.x * measured, y: start.y + u.y * measured } },
    };
  }
  if (o.type === 'opening') {
    const a = o.data.attributes;
    return {
      ...o.data,
      attributes: {
        ...a,
        width: measured,
        roughOpening:
          a.roughOpeningMode === 'auto' ? autoRoughOpening(a.kind, { width: measured, height: a.height }) : a.roughOpening,
      },
    };
  }
  if (o.type === 'fixture') {
    const { center, axis } = o.data.geometry;
    const half = o.data.attributes.width / 2;
    const e1 = { x: center.x - axis.x * half, y: center.y - axis.y * half };
    const e2 = { x: center.x + axis.x * half, y: center.y + axis.y * half };
    // The side nearest point A stays; the centre moves half the change away from it.
    const keepFirst = len(e1, pointA) <= len(e2, pointA);
    const kept = keepFirst ? e1 : e2;
    const s = keepFirst ? 1 : -1;
    return {
      ...o.data,
      geometry: {
        ...o.data.geometry,
        center: { x: kept.x + s * axis.x * (measured / 2), y: kept.y + s * axis.y * (measured / 2) },
      },
      attributes: { ...o.data.attributes, width: measured },
    };
  }
  const data = o.data as { attributes: Record<string, unknown> };
  const attributes: Record<string, unknown> = { ...data.attributes, width: measured };
  // A filler's scribe allowance is at most its width (schema cabinet.ts).
  if (typeof attributes.scribe === 'number' && attributes.scribe > measured) attributes.scribe = measured;
  return { ...data, attributes };
}

/** The one save change of an Approve. */
export function approveChange(
  m: Measured,
  measured: number,
  pointA: Point,
  baseSeq: number,
): ObjectChange {
  return {
    id: m.object.id,
    baseSeq,
    deleted: false,
    type: m.object.type,
    schemaVersion: CURRENT_SCHEMA_VERSION,
    data: approvedData(m, measured, pointA),
  };
}

const levelOf = (o: ModelObject): string | null => {
  const l = (o.data as { level?: unknown }).level;
  return typeof l === 'string' ? l : null;
};

/** The walls, openings and rooms of a floor as EZD-310 review items (number: order on the floor, from 1). */
export function reviewItemsOf(objects: readonly ModelObject[], level: string | null): ReviewItem[] {
  const on = objects.filter((o) => levelOf(o) === level);
  const walls: ReviewWall[] = [];
  const openings: ReviewOpening[] = [];
  const rooms: ReviewRoom[] = [];
  for (const o of on) {
    if (o.type === 'wall') {
      walls.push({
        id: o.id,
        type: 'wall',
        number: walls.length + 1,
        side: 'north',
        confidence: 100,
        geometry: { start: { ...o.data.geometry.start }, end: { ...o.data.geometry.end } },
        thickness: null,
      });
    } else if (o.type === 'opening') {
      const a = o.data.attributes;
      openings.push({
        id: o.id,
        type: 'opening',
        kind: a.kind === 'window' ? 'window' : 'door',
        number: a.number ?? openings.length + 1,
        confidence: 100,
        hostWallId: o.data.geometry.hostWallId,
        width: a.width,
        center: { ...o.data.geometry.center },
      });
    } else if (o.type === 'room') {
      rooms.push({
        id: o.id,
        type: 'room',
        number: rooms.length + 1,
        confidence: 100,
        boundary: o.data.geometry.boundary.map((p) => ({ ...p })),
        closed: true,
        areaSqIn: 0,
        name: o.data.attributes.name,
      });
    }
  }
  return [...walls, ...openings, ...rooms];
}

export type ApproveConflict = Conflict & {
  /** An opening's kind and number, for its name ("Door 2"); absent for a room gap. */
  opening?: { kind: 'door' | 'window'; number: number };
};

/**
 * Every conflict the field value creates (EZD-310 itemConflicts on the model before the change), or none for a
 * cabinet or fixture (EZD-310 lists walls and openings only) or a value within the tolerance.
 */
export function approveConflicts(
  objects: readonly ModelObject[],
  m: Measured,
  measured: number,
  tolerance: number,
): ApproveConflict[] {
  if (m.kind !== 'wall' && m.kind !== 'opening') return [];
  const items = reviewItemsOf(objects, levelOf(m.object));
  const item = items.find((i) => lower(i.id) === lower(m.object.id));
  if (item === undefined) return [];
  const fix = typedFix(item, measured);
  if (fix === null) return [];
  return itemConflicts(items, { [item.id]: fix }, item.id, tolerance).map((c) => {
    if (c.kind !== 'opening_offset') return c;
    const o = items.find((i): i is ReviewOpening => i.type === 'opening' && i.id === c.id);
    return o === undefined ? c : { ...c, opening: { kind: o.kind, number: o.number } };
  });
}
