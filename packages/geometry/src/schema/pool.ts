// EZD-644 (Q-0789; 03f; 03-data-model Q-0704 row 2 polygon precedent; vault/build/assumptions/EZD-644.md "Footprints
// of lofts, pools and spas", "Fields of the new types"; NE4-104 to NE4-114): a pool, or a spa or hot tub. `boundary`
// is its inside wall, placed as a rectangle and stored as a polygon. The nullable fields are code data, null when not
// given: a listed integral GFCI (NE4-110) and the rim height above the floor in inches. A new type, so the version
// stays.
import * as z from 'zod/mini';
import { levelSchema, objectStatusSchema, polygonSchema } from './common';

export const POOL_KINDS = ['pool', 'spa'] as const;
export type PoolKind = (typeof POOL_KINDS)[number];

export const poolDataSchema = z.strictObject({
  geometry: z.strictObject({ boundary: polygonSchema }),
  status: objectStatusSchema,
  level: levelSchema,
  attributes: z.strictObject({
    kind: z.enum(POOL_KINDS),
    indoor: z.boolean(),
    selfContained: z.boolean(),
    integralGfci: z.nullable(z.boolean()),
    rimHeight: z.nullable(z.number().check(z.gte(0))),
  }),
});
export type PoolData = z.infer<typeof poolDataSchema>;
