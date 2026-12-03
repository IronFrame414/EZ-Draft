// EZD-644 (Q-0789; 03f; 03-data-model Q-0704 row 2 polygon precedent; vault/build/assumptions/EZD-644.md "Footprints
// of lofts, pools and spas", "Fields of the new types"; R3-110, R3-146): a loft or mezzanine, placed as a rectangle
// and stored as a polygon. `roomId` is the room below it (null: that room was deleted). Clear heights are inches
// above and below the loft floor. A new type, so the version stays.
import * as z from 'zod/mini';
import { levelSchema, objectStatusSchema, polygonSchema } from './common';

export const LOFT_ACCESSES = ['stair', 'ladder', 'alternating_tread'] as const;
export type LoftAccess = (typeof LOFT_ACCESSES)[number];

const positive = z.number().check(z.positive());

export const loftDataSchema = z.strictObject({
  geometry: z.strictObject({ boundary: polygonSchema }),
  status: objectStatusSchema,
  level: levelSchema,
  attributes: z.strictObject({
    roomId: z.nullable(z.uuid()),
    clearHeightAbove: positive,
    clearHeightBelow: positive,
    access: z.enum(LOFT_ACCESSES),
    sleepingLoft: z.boolean(),
  }),
});
export type LoftData = z.infer<typeof loftDataSchema>;
