// EZD-3043 (2.5D build spec "Generated views > Elevations": "One per wall face, viewed from inside the room"; "Geometry
// and height rules > Walls": "For a wall between two rooms, each face belongs to the room on its side"; AC-EZD-3043-1):
// the wall faces of one level that the Elevation screen lists. A face bounds a room when a point just off the middle of
// its inside length, on its side, lies in a room on the same level; a wall between two rooms gives two faces. Every
// status counts (a demo wall still bounds the room until it comes out). Order: wall number ascending, walls with no
// number yet after the numbered ones in model order; then the left face before the right
// (vault/build/assumptions/EZD-3043.md).
import { CABINET_COUNTERTOP_THICKNESS } from '../cabinets/heights';
import type { CabinetRun, CabinetRunMember } from '../cabinets/run';
import { pointInRing } from '../rooms/area';
import type { CabinetRunOverhang, DeviceRunSide, ModelObject, Point } from '../schema';
import {
  pointAtOffset,
  wallInsideLength,
  wallInsideNormal,
  wallInsideRange,
  type WallFaceSide,
} from '../walls/frame';
import { wallFaceLines, type WallObject } from '../walls/wall';
import { elevationFrameOf, elevationMirrored, type Frame } from './orientation';

/** How far off the face the room is looked for, inches (a point on a room's edge may test outside it). */
export const ELEVATION_FACE_NUDGE_IN = 0.5;

export type ElevationFace = {
  readonly wallId: string;
  readonly side: WallFaceSide;
  /** The wall's fixed number in its project; null until the server numbers it. */
  readonly number: number | null;
  /** The room this face bounds. */
  readonly roomId: string;
  readonly roomName: string;
  /** The face's inside length (walls/frame.ts), inches: the elevation's width. */
  readonly insideLength: number;
  /** The wall's height, inches: the elevation's height. */
  readonly height: number;
  /** EZD-3016: whether offsets on this face are mirrored for the viewer, and the face's frame. */
  readonly mirrored: boolean;
  readonly frame: Frame;
};

const SIDES: readonly WallFaceSide[] = ['left', 'right'];
const key = (id: string) => id.toLowerCase();

type Room = Extract<ModelObject, { type: 'room' }>;

/** Every wall face of `level` that bounds a room, one per inside face, by wall number then side. */
export function elevationFaces(objects: readonly ModelObject[], level: string): ElevationFace[] {
  const lvl = key(level);
  // Only this floor's walls: a wall upstairs that ends over a corner here is no join (as elevationFrame reads them).
  const walls = objects.filter(
    (o): o is WallObject => o.type === 'wall' && key(o.data.level) === lvl,
  );
  const onLevel = walls;
  const rooms = objects.filter((o): o is Room => o.type === 'room' && key(o.data.level) === lvl);
  const out: { face: ElevationFace; order: number }[] = [];
  onLevel.forEach((wall, order) => {
    for (const side of SIDES) {
      const n = wallInsideNormal(wall, side);
      const range = wallInsideRange(wall, side, walls);
      if (n === null || range === null) continue;
      const mid = pointAtOffset(wall, (range[0] + range[1]) / 2, side);
      const probe = {
        x: mid.x + n.x * ELEVATION_FACE_NUDGE_IN,
        y: mid.y + n.y * ELEVATION_FACE_NUDGE_IN,
      };
      const room = rooms.find((r) => pointInRing(probe, r.data.geometry.boundary));
      if (room === undefined) continue;
      const number = wall.data.attributes.number;
      out.push({
        order,
        face: {
          wallId: wall.id,
          side,
          number: typeof number === 'number' ? number : null,
          roomId: room.id,
          roomName: room.data.attributes.name,
          insideLength: wallInsideLength(wall, side, walls),
          height: wall.data.attributes.height,
          mirrored: elevationMirrored(wall, side),
          frame: elevationFrameOf(wall, side, walls),
        },
      });
    }
  });
  const byNumber = (a: ElevationFace, b: ElevationFace) =>
    a.number === b.number
      ? 0
      : a.number === null
        ? 1
        : b.number === null
          ? -1
          : a.number - b.number;
  return out
    .sort(
      (a, b) =>
        byNumber(a.face, b.face) ||
        a.order - b.order ||
        SIDES.indexOf(a.face.side) - SIDES.indexOf(b.face.side),
    )
    .map((x) => x.face);
}

// EZD-3053 (decision "Spec Q9": "every side of an island or peninsula run gets its own elevation, viewed from outside
// the run facing that side, in the Elevation tab's picker with the wall faces"; "A peninsula's attached end has no
// elevation"; AC-EZD-3053-1, -2, -4; vault/build/assumptions/EZD-3053.md): the sides of the level's island and
// peninsula runs, listed after the wall faces. Sides are named in the run's own frame (EZD-3007): front is the axis's
// left, back the opposite face, left the run's start end and right its far end, the names its overhang uses. A
// peninsula's attached end is the end nearer its attachedWallId's faces; a peninsula with no attached wall keeps all
// four sides. Runs in model order, each run's sides front, back, left, right.

// The run readers below repeat cabinets/hosting.ts's rules (cabinetRunKind, cabinetRunBaseHeight, cabinetRunOverhang,
// cabinetRowMembers) on the run's own fields: importing those from this lazy code made the editor's first-load chunks
// export them, past the editor route's download budget (CLAUDE.md rule 11).
const MEMBER_TYPES: ReadonlySet<string> = new Set<CabinetRunMember['type']>([
  'cabinet_box',
  'cabinet_filler',
  'cabinet_panel',
  'cabinet_corner',
  'cabinet_shelf',
]);
const RUN_SIDES: readonly DeviceRunSide[] = ['front', 'back', 'left', 'right'];
/** The project's island_base_height when the caller has none (cabinets/hosting.ts ISLAND_BASE_HEIGHT_DEFAULT). */
const ISLAND_BASE_HEIGHT_IN = 34.5;

/** A run's kind: its own, else 'island' off every wall and 'wall' on one (cabinetRunKind). */
export const runKindOf = (run: CabinetRun) =>
  run.data.attributes.kind ?? (run.data.geometry.hostWallId === null ? 'island' : 'wall');
/** A run's base height: its own, else the project's island_base_height (cabinetRunBaseHeight). */
export const runBaseHeightOf = (run: CabinetRun, islandBaseHeight?: number): number =>
  run.data.attributes.baseHeight ?? islandBaseHeight ?? ISLAND_BASE_HEIGHT_IN;
/** A run's counter overhang, 0 on every side when it has none (cabinetRunOverhang). */
export const runOverhangOf = (run: CabinetRun): CabinetRunOverhang =>
  run.data.attributes.overhang ?? { front: 0, back: 0, left: 0, right: 0 };
/** The run's base row members found in `objects`, in row order (cabinetRowMembers). */
export function runBaseMembers(run: CabinetRun, objects: readonly ModelObject[]): CabinetRunMember[] {
  const byId = new Map(objects.map((o) => [o.id.toLowerCase(), o]));
  const out: CabinetRunMember[] = [];
  for (const id of run.data.attributes.base) {
    const o = byId.get(id.toLowerCase());
    if (o !== undefined && MEMBER_TYPES.has(o.type)) out.push(o as CabinetRunMember);
  }
  return out;
}

export type RunSideFace = {
  readonly runId: string;
  readonly side: DeviceRunSide;
  readonly kind: 'island' | 'peninsula';
  readonly runName: string;
  /** The elevation's width, inches: the run's length (front, back) or depth (ends) plus the overhangs either side. */
  readonly width: number;
  /** The counter top over the run's base height, inches: the elevation's height. */
  readonly height: number;
};

/** A run's base row length (the members' widths end to end) and depth (its deepest base member), inches. */
export function runLengthDepth(
  run: CabinetRun,
  objects: readonly ModelObject[],
): { length: number; depth: number } {
  const members = runBaseMembers(run, objects);
  let length = 0;
  let depth = 0;
  for (const m of members) {
    const geometry = m.data.geometry;
    const at =
      geometry !== undefined &&
      geometry.host.kind === 'run' &&
      geometry.host.runId.toLowerCase() === run.id.toLowerCase()
        ? geometry.offset
        : length;
    length = Math.max(length, at + m.data.attributes.width);
    depth = Math.max(depth, m.data.attributes.depth);
  }
  return { length, depth };
}

// The distance from p to the nearer of the wall's two face lines (as infinite lines).
function distanceToFaces(wall: WallObject, p: Point): number {
  const faces = wallFaceLines(wall.data);
  return Math.min(
    ...[faces.left, faces.right].map((l) => {
      const dx = l.end.x - l.start.x;
      const dy = l.end.y - l.start.y;
      const len = Math.hypot(dx, dy);
      if (len === 0) return Math.hypot(p.x - l.start.x, p.y - l.start.y);
      return Math.abs((p.x - l.start.x) * dy - (p.y - l.start.y) * dx) / len;
    }),
  );
}

/** A peninsula's end that meets its attached wall ('left' its start end, 'right' its far end), or null. */
export function peninsulaAttachedEnd(
  run: CabinetRun,
  objects: readonly ModelObject[],
): 'left' | 'right' | null {
  if (runKindOf(run) !== 'peninsula') return null;
  const wallId = run.data.attributes.attachedWallId;
  if (wallId === undefined) return null;
  const wall = objects.find(
    (o): o is WallObject => o.type === 'wall' && o.id.toLowerCase() === wallId.toLowerCase(),
  );
  if (wall === undefined) return null;
  const { start, axis } = run.data.geometry;
  const { length, depth } = runLengthDepth(run, objects);
  const front = { x: -axis.y, y: axis.x };
  const mid = (u: number): Point => ({
    x: start.x + axis.x * u + (front.x * depth) / 2,
    y: start.y + axis.y * u + (front.y * depth) / 2,
  });
  return distanceToFaces(wall, mid(0)) <= distanceToFaces(wall, mid(length)) ? 'left' : 'right';
}

/** Every side of `level`'s island and peninsula runs that has an elevation, after the wall faces in the picker. */
export function runSideFaces(
  objects: readonly ModelObject[],
  level: string,
  islandBaseHeight?: number,
): RunSideFace[] {
  const lvl = key(level);
  const out: RunSideFace[] = [];
  for (const o of objects) {
    if (o.type !== 'cabinet_run' || key(o.data.level) !== lvl) continue;
    const kind = runKindOf(o);
    if (kind !== 'island' && kind !== 'peninsula') continue;
    const attached = peninsulaAttachedEnd(o, objects);
    const { length, depth } = runLengthDepth(o, objects);
    const oh = runOverhangOf(o);
    const height = runBaseHeightOf(o, islandBaseHeight) + CABINET_COUNTERTOP_THICKNESS;
    for (const side of RUN_SIDES) {
      if (side === attached) continue;
      const width =
        side === 'front' || side === 'back'
          ? length + oh.left + oh.right
          : depth + oh.front + oh.back;
      out.push({ runId: o.id, side, kind, runName: o.data.attributes.name, width, height });
    }
  }
  return out;
}
