// EZD-202 Build step 5 (vault/plans/EZD-202.md section 3 `openingDataSchema`, Decided "Opening position"): an
// absolute `center`; `hostWallId` is null for an opening off a wall.
// EZD-294 Build step 2 (vault/plans/EZD-294.md Decided "Where the number lives", "Valid number"; Q-0625 (a)):
// `number` is the opening's fixed number in its project, per kind.
// EZD-204a Build step 1 (vault/plans/EZD-204a.md section 1, Decided "Opening v4"; Q-0630 rows 4, 14, 38; Q-0633
// G11; Q-0640 rows 2, 7; Q-0508): version 4 adds `axis`, `swing`, `hand`, `impactRating`, `shutterType` and
// `roughOpeningMode`, with one refine over doors, shutters and the flagged axis.
// EZD-644 (Q-0789; R3-004, RC-040, RC-030 to RC-032; vault/build/assumptions/EZD-644.md): the garage door joins as a
// kind; like a window it has no swing and no hand. Code data joins as optional fields, absent reading as not given:
// `glazed`, `designPressure` (psf), `productApproval` and `opener` (an automatic opener) for a garage door, `infill`
// and `glassBlockUnit` for a glass block window. An added enum value and optional fields only, so every stored
// opening stays valid and the version stays.
// EZD-1602 (S09 Controls "Product card drag"; 03-data-model.md#Q-0704; vault/build/assumptions/EZD-1602.md): a door or
// window placed from the catalog links its item in `catalogItemId` (null: none). An optional field, absent reading as
// null, so every stored opening stays valid and the version stays (migrate.ts rule; as EZD-644).
// EZD-3005 (2.5D build spec "Model data > Opening"; audit decisions rows 1 and 8; vault/build/assumptions/EZD-3005.md):
// a hosted opening's place is `geometry.offset`, inches along its host wall from the wall's start (on the stored
// inside-face line) to its centre; `center` and `axis` are worked out from it (openings/offsets.ts `atWallOffset`).
// `offset` is null for an opening with no host wall, and optional so every earlier stored opening still parses (no
// saved project is migrated, decision row 8). The cased opening joins as a kind: no leaf, no swing or hand, sill 0.
import * as z from 'zod/mini';
import { NUMBER_MAX } from '../numbers';
import { levelSchema, objectStatusSchema, pointSchema } from './common';
import { glassBlockUnitSchema } from './wall';

export const DOOR_SWINGS = ['left', 'right'] as const;
export const DOOR_HANDS = ['left', 'right'] as const;
export const IMPACT_RATINGS = ['not_rated', 'impact_rated', 'shutter'] as const;
export const SHUTTER_TYPES = [
  'accordion',
  'roll_down',
  'storm_panel',
  'colonial',
  'bahama',
] as const;
export const ROUGH_OPENING_MODES = ['auto', 'typed'] as const;
export const AXIS_UNIT_TOLERANCE = 1e-9;
export const OPENING_KINDS = ['door', 'window', 'garage_door', 'cased_opening'] as const;
export type OpeningKind = (typeof OPENING_KINDS)[number];
export const OPENING_INFILLS = ['glass_block'] as const;
export type OpeningInfill = (typeof OPENING_INFILLS)[number];

export type DoorSwing = (typeof DOOR_SWINGS)[number];
export type DoorHand = (typeof DOOR_HANDS)[number];
export type ImpactRating = (typeof IMPACT_RATINGS)[number];
export type ShutterType = (typeof SHUTTER_TYPES)[number];
export type RoughOpeningMode = (typeof ROUGH_OPENING_MODES)[number];

export const openingDataShape = z.strictObject({
  geometry: z.strictObject({
    center: pointSchema,
    hostWallId: z.nullable(z.uuid()),
    axis: z.nullable(pointSchema),
    offset: z.optional(z.nullable(z.number())),
  }),
  status: objectStatusSchema,
  level: levelSchema,
  attributes: z.strictObject({
    kind: z.enum(OPENING_KINDS),
    width: z.number().check(z.positive()),
    height: z.number().check(z.positive()),
    roughOpening: z.strictObject({
      width: z.number().check(z.positive()),
      height: z.number().check(z.positive()),
    }),
    sillHeight: z.number().check(z.gte(0)),
    // EZD-366 Build step 3 (vault/plans/EZD-366.md; D-099): no number above NUMBER_MAX.
    number: z.optional(z.int().check(z.gte(1), z.lte(NUMBER_MAX))),
    catalogItemId: z.optional(z.nullable(z.uuid())),
    swing: z.nullable(z.enum(DOOR_SWINGS)),
    hand: z.nullable(z.enum(DOOR_HANDS)),
    impactRating: z.enum(IMPACT_RATINGS),
    shutterType: z.nullable(z.enum(SHUTTER_TYPES)),
    roughOpeningMode: z.enum(ROUGH_OPENING_MODES),
    glazed: z.optional(z.nullable(z.boolean())),
    designPressure: z.optional(z.nullable(z.number().check(z.positive()))),
    productApproval: z.optional(
      z.nullable(z.string().check(z.trim(), z.minLength(1), z.maxLength(200))),
    ),
    opener: z.optional(z.nullable(z.boolean())),
    infill: z.optional(z.nullable(z.enum(OPENING_INFILLS))),
    glassBlockUnit: z.optional(z.nullable(glassBlockUnitSchema)),
  }),
});

export const openingDataSchema = openingDataShape.check(
  z.refine((d) => {
    const a = d.attributes;
    const g = d.geometry;
    const doorFields =
      a.kind === 'door' ? a.swing !== null && a.hand !== null : a.swing === null && a.hand === null;
    const shutter = a.shutterType === null || a.impactRating === 'shutter';
    const hostedAxis = g.hostWallId === null || g.axis === null;
    const unitAxis =
      g.axis === null || Math.abs(Math.hypot(g.axis.x, g.axis.y) - 1) <= AXIS_UNIT_TOLERANCE;
    // EZD-3005: a cased opening has a sill of 0. An offset is read only on a hosted opening; the writers set it null
    // off every wall, but a stale one on a flagged opening is not refused, so no edit that clears the host drops it.
    const cased = a.kind !== 'cased_opening' || a.sillHeight === 0;
    return doorFields && shutter && hostedAxis && unitAxis && cased;
  }),
);
export type OpeningData = z.infer<typeof openingDataSchema>;
