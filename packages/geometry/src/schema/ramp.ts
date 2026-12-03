// EZD-644 (Q-0789; 03f; vault/build/assumptions/EZD-644.md "Fields of the new types"; R3-111): a ramp, placed as a
// rectangle by drag, bottom edge first: `boundary` is its four corners and the edge from boundary[0] to boundary[1] is
// the bottom. `rise` and `run` are inches (slope is rise over run); landings are depths in inches, 0 for none. The
// handrail height is null when not given. A new type, so the version stays.
import * as z from 'zod/mini';
import { levelSchema, objectStatusSchema, pointSchema } from './common';
import { HANDRAIL_SIDES } from './stair';
import { isRectangle } from './tile-shower';

const positive = z.number().check(z.positive());
const notNegative = z.number().check(z.gte(0));

export const rampDataSchema = z.strictObject({
  geometry: z.strictObject({
    boundary: z.array(pointSchema).check(z.length(4), z.refine(isRectangle)),
  }),
  status: objectStatusSchema,
  level: levelSchema,
  attributes: z.strictObject({
    width: positive,
    rise: positive,
    run: positive,
    servesEgressDoor: z.boolean(),
    handrails: z.enum(HANDRAIL_SIDES),
    handrailHeight: z.nullable(positive),
    topLanding: notNegative,
    bottomLanding: notNegative,
  }),
});
export type RampData = z.infer<typeof rampDataSchema>;
