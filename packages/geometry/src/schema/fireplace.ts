// EZD-644 (Q-0789; 03f; vault/build/assumptions/EZD-644.md "Fields of the new types"; RC-084 to RC-093, RC-100): a
// fireplace with its hearth and chimney, placed against a wall like a fixture: `center` is the middle of the firebox
// opening and `axis` the unit direction the opening's width runs along. Lengths are inches. `hearthFront` is the
// hearth extension's depth in front of the opening and `hearthSides` its width beyond each side (RC-089), 0 for none.
// The nullable fields are code data, null when not given. A new type, so the version stays.
import * as z from 'zod/mini';
import { levelSchema, objectStatusSchema, pointSchema, unitVectorSchema } from './common';

export const FIREPLACE_CONSTRUCTIONS = ['masonry', 'factory_built', 'masonry_heater'] as const;
export type FireplaceConstruction = (typeof FIREPLACE_CONSTRUCTIONS)[number];
export const FIREPLACE_FUELS = ['wood', 'vented_gas', 'gas_logs', 'unvented_gas_logs'] as const;
export type FireplaceFuel = (typeof FIREPLACE_FUELS)[number];
export const CHIMNEY_KINDS = ['masonry', 'factory_built', 'none'] as const;
export type ChimneyKind = (typeof CHIMNEY_KINDS)[number];
export const FIREPLACE_SURROUNDS = ['masonry_veneer', 'tile', 'other'] as const;
export type FireplaceSurround = (typeof FIREPLACE_SURROUNDS)[number];

const positive = z.number().check(z.positive());
const notNegative = z.number().check(z.gte(0));

export const fireplaceDataSchema = z.strictObject({
  geometry: z.strictObject({ center: pointSchema, axis: unitVectorSchema }),
  status: objectStatusSchema,
  level: levelSchema,
  attributes: z.strictObject({
    construction: z.enum(FIREPLACE_CONSTRUCTIONS),
    fuel: z.enum(FIREPLACE_FUELS),
    openingWidth: positive,
    openingHeight: positive,
    hearthFront: notNegative,
    hearthSides: notNegative,
    chimney: z.enum(CHIMNEY_KINDS),
    surround: z.enum(FIREPLACE_SURROUNDS),
    glassDoors: z.boolean(),
    exteriorAir: z.boolean(),
    fireboxDepth: z.nullable(positive),
    rumford: z.nullable(z.boolean()),
    hearthThickness: z.nullable(positive),
    extensionThickness: z.nullable(positive),
    fireboxFloorAbove: z.nullable(notNegative),
    mantelHeight: z.nullable(notNegative),
    mantelProjection: z.nullable(notNegative),
    nearestTrim: z.nullable(notNegative),
    manufacturerModel: z.nullable(z.string().check(z.trim(), z.minLength(1), z.maxLength(200))),
  }),
});
export type FireplaceData = z.infer<typeof fireplaceDataSchema>;
