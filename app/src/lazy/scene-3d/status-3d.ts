// EZD-1008 (S07 Layout "Status bar adds Camera, Target, Option, Ridge, frame rate"; S07 Data shown "Status bar: camera
// mode, projection, field of view, target, option, ridge/plate, frame rate"; board S07ThreeD status bar; vault/build/
// assumptions/EZD-1008.md Settled "Status bar"): what the 3D status bar reads besides the camera (Status3d.tsx).
// - `targetRoom`: the room on the open floor holding the orbit target (model inches, +z up, so x and y are the plan's),
//   with its ridge and plate heights when its ceiling is a single slope or vaulted; null outside every room.
// - `createFpsMeter`: the frames drawn over the last second of camera movement. Option waits for EZD-1010.
import {
  pointInRing,
  roomPlateHeight,
  roomRidgeHeight,
  type Point,
  type RoomData,
  type WallData,
} from '@ezdraft/geometry';
import { resolveOpenFloor } from '../../editor/floors/floors';

type Objects = Parameters<typeof resolveOpenFloor>[0];

export type TargetRoom = {
  readonly name: string;
  /** Ridge and plate heights (inches) of a sloped or vaulted ceiling; null for any other. */
  readonly slope: { readonly ridge: number; readonly plate: number } | null;
};

const onLevel = (d: { level?: unknown }, level: string) =>
  typeof d.level === 'string' && d.level.toLowerCase() === level.toLowerCase();

export function targetRoom(objects: Objects, chosenFloor: string | null, at: Point): TargetRoom | null {
  const level = resolveOpenFloor(objects, chosenFloor);
  if (level === null) return null;
  const rooms: { id: string; data: RoomData }[] = [];
  const walls: { id: string; data: WallData }[] = [];
  for (const [id, v] of objects) {
    const data = v.data as { level?: unknown };
    if (!onLevel(data, level)) continue;
    if (v.type === 'room') rooms.push({ id, data: v.data as unknown as RoomData });
    else if (v.type === 'wall') walls.push({ id, data: v.data as unknown as WallData });
  }
  const room = rooms.find((r) => pointInRing(at, r.data.geometry.boundary));
  if (room === undefined) return null;
  const a = room.data.attributes;
  const sloped = a.ceilingType === 'single_slope' || a.ceilingType === 'vaulted';
  const ridge = sloped ? roomRidgeHeight(room.data) : null;
  const plate = ridge === null ? null : roomPlateHeight(room, walls);
  return { name: a.name, slope: ridge !== null && plate !== null ? { ridge, plate } : null };
}

/** The window of movement the frame rate is read over, and the least of it read (a first move gives no rate). */
export const FPS_WINDOW_MS = 1000;
export const FPS_MIN_SPAN_MS = 250;

export type FpsMeter = {
  /** A camera move at `at` (ms) with `frames` drawn so far: the frames per second over the last second of movement, or
   * null while less than a quarter second of it is known. */
  move(at: number, frames: number): number | null;
};

export function createFpsMeter(): FpsMeter {
  let samples: { at: number; frames: number }[] = [];
  return {
    move(at, frames) {
      samples.push({ at, frames });
      samples = samples.filter((s) => s.at >= at - FPS_WINDOW_MS);
      const first = samples[0]!;
      const span = at - first.at;
      if (span < FPS_MIN_SPAN_MS) return null;
      return Math.round(((frames - first.frames) * 1000) / span);
    },
  };
}
