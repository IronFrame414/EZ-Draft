// EZD-3011 (2.5D build spec "Model data > Room" and "Geometry and height rules > Rooms and areas": "Open plans: a room
// boundary can be closed with a non-wall room line the user draws"; audit row "Room line for open plans | None | New
// object"): a room line on the plan, on one level, from `geometry.start` to `geometry.end` (model inches). It is not a
// wall, so it has no thickness, height or phase. Its two ends must differ: a line of no length closes nothing.
// This ticket is the stored shape only; room detection reads it in EZD-3026 and the tool is EZD-3060.
// A new type, so the schema version stays.
import * as z from 'zod/mini';
import { levelSchema, pointSchema } from './common';

export const roomLineDataSchema = z
  .strictObject({
    geometry: z.strictObject({ start: pointSchema, end: pointSchema }),
    level: levelSchema,
  })
  .check(
    z.refine(
      (d) => d.geometry.start.x !== d.geometry.end.x || d.geometry.start.y !== d.geometry.end.y,
    ),
  );
export type RoomLineData = z.infer<typeof roomLineDataSchema>;
