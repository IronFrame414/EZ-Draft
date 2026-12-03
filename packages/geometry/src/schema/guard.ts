// EZD-644 (Q-0789; 03f; vault/build/assumptions/EZD-644.md "Fields of the new types"): a guard rail, a line through
// two or more points along an open edge. `height` is inches above the walking surface (R3-113) and `infill` what
// fills it (R3-069 glass). The nullable fields are code data, null when not given: the largest opening in the infill
// (R3-114), the drop from the walking surface to the floor or grade below (R3-112, EB-039) and whether an existing
// guard is sound (EB-039, EB-042). A new type, so the version stays.
import * as z from 'zod/mini';
import { levelSchema, objectStatusSchema, pointSchema } from './common';

export const GUARD_INFILLS = ['balusters', 'cable', 'glass', 'solid'] as const;
export type GuardInfill = (typeof GUARD_INFILLS)[number];

const positive = z.number().check(z.positive());

export const guardDataSchema = z.strictObject({
  geometry: z.strictObject({ points: z.array(pointSchema).check(z.minLength(2)) }),
  status: objectStatusSchema,
  level: levelSchema,
  attributes: z.strictObject({
    height: positive,
    infill: z.enum(GUARD_INFILLS),
    largestOpening: z.nullable(positive),
    dropHeight: z.nullable(z.number().check(z.gte(0))),
    existingSound: z.nullable(z.boolean()),
  }),
});
export type GuardData = z.infer<typeof guardDataSchema>;
