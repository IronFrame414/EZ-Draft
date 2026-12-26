// EZD-3153 (2.5D build spec "Starting a model" item 2: walls "detected automatically and then confirmed. The user then
// sets wall heights"; decision "Spec Q3. Layout import": "a review step where the user confirms or corrects before it
// becomes the model"; decision 1 "Keep inside-face"; AC-EZD-3153-1): the stored objects Confirm writes for a layout
// import, built only from what the import saved (the session's items and the reviewer's corrections), never from the
// browser. The layout is solved again here (lib/imports/layout-review.ts, with the drawn-to-scale scale of EZD-3154),
// and nothing is built while anything is unresolved.
//   - Each solved wall is a wall on its inside-face line (decision 1), the default layers (1/2" drywall, 3 1/2" stud,
//     1/2" drywall: 4 1/2"), the project's wall height (Defaults wall_height, 96" when not set) and the status new work
//     takes (Existing until the original layout is set, EZD-3038). The thickness lies on the side away from the
//     room the wall bounds; a wall between two rooms is centred on its line; a wall bounding none keeps the Wall
//     tool's open-chain side (right) (vault/build/assumptions/EZD-3153.md).
//   - Each door, window or cased opening is on its host wall at its offset (the solved centre along the wall from
//     its start), the kind's default size with the written width when one was read.
//   - Rooms are detected from the walls as for drawn walls (rooms/sync.ts reconcileRooms, with the floor's walls and
//     rooms already in the model); only new rooms are written, since Finish import only adds objects.
// Pure: no Supabase.
import {
  autoRoughOpening,
  createOpeningData,
  createWallData,
  CURRENT_SCHEMA_VERSION,
  defaultOpeningSize,
  findRoomOutlines,
  parseStoredObject,
  pointInRing,
  reconcileRooms,
  type ModelObject,
  type ObjectStatus,
  type OpeningKind,
  type WallObject,
} from '@ezdraft/geometry';
import {
  layoutConfirmBlocked,
  solveLayoutReview,
  type LayoutReviewData,
} from '../../lib/imports/layout-review';

type ThicknessSide = 'left' | 'right' | 'center';

export type LayoutStored = {
  id: string;
  type: 'wall' | 'opening' | 'room';
  schema_version: number;
  data: unknown;
};

export type LayoutBuilt = {
  objects: LayoutStored[];
  imported: { walls: number; windows: number; doors: number; rooms: number };
  /** Walls and openings confirmed, and walls and openings the reviewer deleted. */
  counts: { accepted: number; deleted: number };
};

/** How far past the line a side is probed for a room (more than half the 4 1/2" wall). */
const SIDE_PROBE_IN = 3;

// The side each wall's thickness lies on: away from the room it bounds (decision 1: the line is the inside face).
function thicknessSides(walls: readonly WallObject[], level: string): Map<string, ThicknessSide> {
  const centred = walls.map((w): WallObject => ({
    ...w,
    data: { ...w.data, attributes: { ...w.data.attributes, thicknessSide: 'center' } },
  }));
  const rings = findRoomOutlines(centred, level).map((o) => o.boundary);
  const inRoom = (p: { x: number; y: number }) => rings.some((r) => pointInRing(p, r));
  const out = new Map<string, ThicknessSide>();
  for (const w of walls) {
    const { start, end } = w.data.geometry;
    const len = Math.hypot(end.x - start.x, end.y - start.y);
    const mid = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
    // The left normal walking start to end.
    const n = { x: -(end.y - start.y) / len, y: (end.x - start.x) / len };
    const left = inRoom({ x: mid.x + n.x * SIDE_PROBE_IN, y: mid.y + n.y * SIDE_PROBE_IN });
    const right = inRoom({ x: mid.x - n.x * SIDE_PROBE_IN, y: mid.y - n.y * SIDE_PROBE_IN });
    out.set(w.id, left && right ? 'center' : right ? 'left' : 'right');
  }
  return out;
}

/**
 * The walls, openings and rooms Confirm writes for this layout, or 'unresolved' while the layout has anything left to
 * resolve (or no wall), or null when a solved item cannot become a valid object.
 */
export function layoutObjects(
  layout: Pick<LayoutReviewData, 'items' | 'corrections' | 'scale'>,
  ctx: {
    level: string;
    status: ObjectStatus;
    wallHeight: number;
    /** The floor's objects already in the model (walls, room lines and rooms), for room detection. */
    existing: readonly ModelObject[];
    newId: () => string;
  },
): LayoutBuilt | 'unresolved' | null {
  const review = solveLayoutReview(layout.items, layout.corrections, layout.scale ?? null);
  if (layoutConfirmBlocked(review)) return 'unresolved';
  const { solved } = review;

  const walls: WallObject[] = [];
  const wallIds = new Map<string, string>();
  for (const w of solved.walls) {
    const made = createWallData({
      start: w.from,
      end: w.to,
      level: ctx.level,
      status: ctx.status,
      height: ctx.wallHeight,
    });
    if (!made.ok) return null;
    const id = ctx.newId();
    wallIds.set(w.id, id);
    walls.push({ id, type: 'wall', data: made.data });
  }
  const sides = thicknessSides(walls, ctx.level);
  for (const w of walls) {
    w.data = { ...w.data, attributes: { ...w.data.attributes, thicknessSide: sides.get(w.id)! } };
  }

  const openings: ModelObject[] = [];
  let doors = 0;
  let windows = 0;
  for (const o of solved.openings) {
    const hostId = wallIds.get(o.wall);
    const host = walls.find((w) => w.id === hostId);
    if (!host) return null;
    const kind = o.kind as OpeningKind;
    const { start, end } = host.data.geometry;
    const len = Math.hypot(end.x - start.x, end.y - start.y);
    const t = len === 0 ? 0 : o.centerIn / len;
    const center = { x: start.x + (end.x - start.x) * t, y: start.y + (end.y - start.y) * t };
    const data = createOpeningData({ kind, host, center, status: ctx.status });
    if (o.widthIn !== null && o.widthIn > 0) {
      const size = { width: o.widthIn, height: defaultOpeningSize(kind).height };
      data.attributes = {
        ...data.attributes,
        width: size.width,
        roughOpening: autoRoughOpening(kind, size),
      };
    }
    openings.push({ id: ctx.newId(), type: 'opening', data } as ModelObject);
    if (kind === 'window') windows += 1;
    else doors += 1;
  }

  const rooms = reconcileRooms(
    [...ctx.existing, ...walls],
    ctx.level,
    ctx.newId,
    ctx.status,
  ).create;

  const objects: LayoutStored[] = [];
  for (const o of [...walls, ...openings, ...rooms] as ModelObject[]) {
    const stored = {
      id: o.id,
      type: o.type as LayoutStored['type'],
      schema_version: CURRENT_SCHEMA_VERSION,
      data: o.data,
    };
    if (!parseStoredObject(stored).ok) return null;
    objects.push(stored);
  }
  const deleted = layout.items.filter(
    (i) =>
      (i.type === 'layout_wall' || i.type === 'layout_opening') &&
      layout.corrections[i.id]?.deleted === true,
  ).length;
  return {
    objects,
    imported: { walls: walls.length, windows, doors, rooms: rooms.length },
    counts: { accepted: walls.length + openings.length, deleted },
  };
}
