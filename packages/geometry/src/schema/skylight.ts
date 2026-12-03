// EZD-644 (Q-0789; 03f; vault/build/assumptions/EZD-644.md "Fields of the new types"; R3-074, EN-058): a skylight or
// tubular skylight, a rectangle like an attic hatch: `center`, and `axis` the unit direction its width runs along.
// The impact rating takes the opening's values. The nullable fields are code data, null when not given: glazing type,
// product approval, roof slope (rise in 12), curb height, U-factor, SHGC, height above the floor and design pressure
// (psf). A new type, so the version stays.
import * as z from 'zod/mini';
import { levelSchema, objectStatusSchema, pointSchema, unitVectorSchema } from './common';
import { IMPACT_RATINGS } from './opening';

export const SKYLIGHT_KINDS = ['skylight', 'tubular'] as const;
export type SkylightKind = (typeof SKYLIGHT_KINDS)[number];
// R3-074: the glazing types the rule allows.
export const SKYLIGHT_GLAZINGS = [
  'laminated',
  'fully_tempered',
  'heat_strengthened',
  'wired',
  'approved_plastic',
] as const;
export type SkylightGlazing = (typeof SKYLIGHT_GLAZINGS)[number];

const positive = z.number().check(z.positive());
const notNegative = z.number().check(z.gte(0));
const text = z.string().check(z.trim(), z.minLength(1), z.maxLength(200));

export const skylightDataSchema = z.strictObject({
  geometry: z.strictObject({ center: pointSchema, axis: unitVectorSchema }),
  status: objectStatusSchema,
  level: levelSchema,
  attributes: z.strictObject({
    kind: z.enum(SKYLIGHT_KINDS),
    width: positive,
    depth: positive,
    impactRating: z.enum(IMPACT_RATINGS),
    glazing: z.nullable(z.enum(SKYLIGHT_GLAZINGS)),
    productApproval: z.nullable(text),
    roofSlope: z.nullable(notNegative),
    curbHeight: z.nullable(notNegative),
    uFactor: z.nullable(positive),
    shgc: z.nullable(z.number().check(z.gte(0), z.lte(1))),
    heightAboveFloor: z.nullable(positive),
    designPressure: z.nullable(positive),
  }),
});
export type SkylightData = z.infer<typeof skylightDataSchema>;
