// EZD-3010 (2.5D build spec "Model data > Ceiling": roomId, kind flat | soffit | tray | vaulted, height "Flat height",
// soffits "Outline, drop height", tray "Inset, step height", vault "Ridge line, low and high heights"; audit "One
// Ceiling record per room ... Reshape, mostly renaming"; AC-EZD-3010-1..4): the spec's one ceiling record per room,
// read from where the pieces are stored today. Nothing stored changes: the room keeps its ceilingType and ceiling
// attributes, soffits stay `soffit` objects and trays stay `ceiling_shape` objects, so the schema version stays.
//
// - kind: 'vaulted' for a vaulted or single slope ceiling type; 'tray' for a tray or coffered type, or a tray
//   ceiling_shape on the room; 'soffit' for any other room with a soffit in it; else 'flat'.
// - height: the flat height, the stored ceiling height when there is one (per-wall heights), else the room's wall
//   height (EZD-501 "default flat at wall height", read by roomPlateHeight; 96" when no wall is around the room).
// - soffits: the soffits on the room's level whose outline's middle is inside the room (the rule the 3D soffit uses),
//   each with its outline, its drop and its underside (height less the drop).
// - tray: the room's tray ceiling_shape (lowest id when there are several), its outline and its depth as the step.
// - vault: the stored ridge line, the low height the 3D ceiling surface uses, and the ridge height.
import type { ModelObject, Point, RoomData } from '../schema';
import { pointInRing } from '../rooms/area';
import { DEFAULT_WALL_HEIGHT_IN } from '../walls/wall';
import { ceilingSurface } from '../scene3d/ceiling-mesh';
import { roomPlateHeight } from './beams';

export const CEILING_RECORD_KINDS = ['flat', 'soffit', 'tray', 'vaulted'] as const;
export type CeilingRecordKind = (typeof CEILING_RECORD_KINDS)[number];

export type CeilingRecordSoffit = {
  soffitId: string;
  outline: Point[];
  dropHeight: number;
  /** Inches above the floor: the record's height less the drop. */
  underside: number;
};

export type CeilingRecord = {
  roomId: string;
  kind: CeilingRecordKind;
  height: number;
  soffits: CeilingRecordSoffit[];
  tray: { shapeId: string; inset: Point[]; stepHeight: number } | null;
  vault: { ridge: { start: Point; end: Point }; lowHeight: number; highHeight: number } | null;
};

type Room = { id: string; data: RoomData };
type Of<T extends ModelObject['type']> = Extract<ModelObject, { type: T }>;
const lower = (id: string) => id.toLowerCase();
const copy = (ring: readonly Point[]): Point[] => ring.map((p) => ({ x: p.x, y: p.y }));

function outlineMiddle(ring: readonly Point[]): Point {
  return {
    x: ring.reduce((n, p) => n + p.x, 0) / ring.length,
    y: ring.reduce((n, p) => n + p.y, 0) / ring.length,
  };
}

/** The room's one ceiling record, the single reader every view uses. */
export function roomCeilingRecord(room: Room, objects: readonly ModelObject[]): CeilingRecord {
  const a = room.data.attributes;
  const type = a.ceilingType ?? 'flat';
  const walls = objects.filter((o): o is Of<'wall'> => o.type === 'wall');
  const height = roomPlateHeight(room, walls) ?? DEFAULT_WALL_HEIGHT_IN;
  const id = lower(room.id);
  const level = lower(room.data.level);

  const soffits: CeilingRecordSoffit[] = objects
    .filter(
      (o): o is Of<'soffit'> =>
        o.type === 'soffit' &&
        lower(o.data.level) === level &&
        pointInRing(outlineMiddle(o.data.geometry.boundary), room.data.geometry.boundary),
    )
    .map((s) => ({
      soffitId: s.id,
      outline: copy(s.data.geometry.boundary),
      dropHeight: s.data.attributes.dropHeight,
      underside: height - s.data.attributes.dropHeight,
    }));

  const trayShape =
    objects
      .filter(
        (o): o is Of<'ceiling_shape'> =>
          o.type === 'ceiling_shape' &&
          o.data.attributes.kind === 'tray' &&
          lower(o.data.geometry.roomId) === id,
      )
      .sort((p, q) => (lower(p.id) < lower(q.id) ? -1 : lower(p.id) > lower(q.id) ? 1 : 0))[0] ??
    null;
  const tray =
    trayShape === null
      ? null
      : {
          shapeId: trayShape.id,
          inset: copy(trayShape.data.geometry.boundary),
          stepHeight: trayShape.data.attributes.depth,
        };

  const sloped = type === 'vaulted' || type === 'single_slope';
  const ridge = a.ceiling?.ridge ?? null;
  const vault =
    sloped && ridge !== null
      ? {
          ridge: { start: { ...ridge.start }, end: { ...ridge.end } },
          lowHeight: ceilingSurface(room, walls).low,
          highHeight: ridge.height,
        }
      : null;

  const kind: CeilingRecordKind = sloped
    ? 'vaulted'
    : type === 'tray' || type === 'coffered' || tray !== null
      ? 'tray'
      : soffits.length > 0
        ? 'soffit'
        : 'flat';

  return { roomId: room.id, kind, height, soffits, tray, vault };
}
