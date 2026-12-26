// EZD-3043 (2.5D build spec "Generated views > Elevations": "One per wall face, viewed from inside the room"; "Geometry
// and height rules > Walls": "For a wall between two rooms, each face belongs to the room on its side"; AC-EZD-3043-1):
// the wall faces of one level that the Elevation screen lists. A face bounds a room when a point just off the middle of
// its inside length, on its side, lies in a room on the same level; a wall between two rooms gives two faces. Every
// status counts (a demo wall still bounds the room until it comes out). Order: wall number ascending, walls with no
// number yet after the numbered ones in model order; then the left face before the right
// (vault/build/assumptions/EZD-3043.md).
import { pointInRing } from '../rooms/area';
import type { ModelObject } from '../schema';
import {
  pointAtOffset,
  wallInsideLength,
  wallInsideNormal,
  wallInsideRange,
  type WallFaceSide,
} from '../walls/frame';
import type { WallObject } from '../walls/wall';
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
