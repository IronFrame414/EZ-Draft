// EZD-644 (Q-0789; 03f Objects inside model_json; vault/build/assumptions/EZD-644.md "Fields of the new types"): a
// stair. `point` is the middle of the bottom nosing and `axis` the unit direction of travel going up. Lengths are
// inches. The first fields are the ones rules R3-096 to R3-109 measure; the nullable ones are code data a rule asks
// for (R3-102 nosing projection, R3-106 handrail height, R3-108 handrail profile, R3-025 under-stair enclosed, EB-041
// existing handrail sound), null when not given. A new type, so the version stays.
import * as z from 'zod/mini';
import { levelSchema, objectStatusSchema, pointSchema, unitVectorSchema } from './common';

export const STAIR_SHAPES = ['straight', 'winder', 'spiral'] as const;
export type StairShape = (typeof STAIR_SHAPES)[number];
// Shared with the ramp (R3-105, R3-111).
export const HANDRAIL_SIDES = ['none', 'one_side', 'both_sides'] as const;
export type HandrailSides = (typeof HANDRAIL_SIDES)[number];
export const STAIR_LOCATIONS = ['interior', 'exterior'] as const;
export type StairLocation = (typeof STAIR_LOCATIONS)[number];
// R3-108: Type I, Type II, or neither. EZD-645 (vault/build/assumptions/EZD-645.md Settled "Handrail profile values":
// Type I round, Type I non-round, Type II, Not graspable): `type_1` is Type I round, `type_1_non_round` is added, and
// `other` is Not graspable. Added at the end, so stored values still read.
export const HANDRAIL_PROFILES = ['type_1', 'type_2', 'other', 'type_1_non_round'] as const;
export type HandrailProfile = (typeof HANDRAIL_PROFILES)[number];

const positive = z.number().check(z.positive());
const notNegative = z.number().check(z.gte(0));

export const stairDataSchema = z.strictObject({
  geometry: z.strictObject({ point: pointSchema, axis: unitVectorSchema }),
  status: objectStatusSchema,
  level: levelSchema,
  attributes: z.strictObject({
    shape: z.enum(STAIR_SHAPES),
    width: positive,
    riserCount: z.int().check(z.gte(1)),
    riserHeight: positive,
    treadDepth: positive,
    solidRisers: z.boolean(),
    handrails: z.enum(HANDRAIL_SIDES),
    headroom: positive,
    topLanding: notNegative,
    bottomLanding: notNegative,
    location: z.enum(STAIR_LOCATIONS),
    nosingProjection: z.nullable(notNegative),
    handrailHeight: z.nullable(positive),
    handrailProfile: z.nullable(z.enum(HANDRAIL_PROFILES)),
    underStairEnclosed: z.nullable(z.boolean()),
    existingHandrailSound: z.nullable(z.boolean()),
  }),
});
export type StairData = z.infer<typeof stairDataSchema>;
