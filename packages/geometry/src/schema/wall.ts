// EZD-202 Build step 4 (vault/plans/EZD-202.md section 3 `wallDataSchema`, Decided "Wall line"; Q-0575):
// `start` to `end` is the inside finished face; `thicknessSide` is where the thickness lies walking start to end.
// EZD-203 Build step 4 (vault/plans/EZD-203.md section 3 `schema/wall.ts`): `layers` listed from the left face to
// the right face walking start to end; their thicknesses add up to `thickness` within 1/64".
// EZD-294 Build step 1 (vault/plans/EZD-294.md Decided "Where the number lives", "Valid number"; Q-0625 (a)):
// `number` is the wall's fixed number in its project, optional so stored v3 documents without it still parse.
import * as z from 'zod/mini';
import { NUMBER_MAX } from '../numbers';
import { COMPARISON_TOLERANCE_IN } from '../tolerance';
import { levelSchema, objectStatusSchema, pointSchema } from './common';

export const THICKNESS_SIDES = ['left', 'right', 'center'] as const;

// EZD-644 (Q-0789; RC-030 to RC-034): glass block joins as a layer material. An added enum value only.
export const WALL_MATERIALS = ['stud', 'drywall', 'tile_backer', 'glass_block'] as const;

// EZD-644 (RC-030 "Standard glass block units at least 3-7/8 in. thick; thin units at least 3-1/8 in. (hollow) or 3 in.
// (solid)"): the unit type and its thickness in inches, on a glass block wall and on a glass block window infill.
export const GLASS_BLOCK_UNIT_TYPES = ['standard', 'thin', 'solid_thin'] as const;
export type GlassBlockUnitType = (typeof GLASS_BLOCK_UNIT_TYPES)[number];
export const glassBlockUnitSchema = z.strictObject({
  unitType: z.enum(GLASS_BLOCK_UNIT_TYPES),
  thickness: z.number().check(z.positive()),
});
export type GlassBlockUnit = z.infer<typeof glassBlockUnitSchema>;

// EZD-724 (13a #10 "some dimensions still come from a scan or scaled PDF rather than typed or laser entry"): where a
// wall's length came from when it was read off a scan or a scaled PDF. An import writes it (app/src/server/imports/
// finish-import.ts); typing the wall's length removes it. Absent on every other wall (drawn, typed, laser, CAD), so
// every stored wall stays valid and the schema version stays (migrate.ts rule).
export const WALL_LENGTH_SOURCES = ['scan', 'pdf'] as const;
export type WallLengthSource = (typeof WALL_LENGTH_SOURCES)[number];

// EZD-1007 (S07 "Apply finish"; vault/build/assumptions/EZD-1007.md Settled "Walls have no finish field"): the catalog
// finish worn by each face of the wall, left and right walking start to end (the faces `layers` runs between); null is
// no finish. Optional, absent reads as no finish on either face, so every stored wall stays valid and the version
// stays (migrate.ts rule; vault/build/assumptions/EZD-1007.md Open row replacing the Settled schema step).
const finishId = z.nullable(z.uuid());
export type WallFaceFinish = { left: string | null; right: string | null };

// EZD-3004 (2.5D build spec "Model data > Wall": cabinetHeights.base, cabinetHeights.wallTop): the box height of base
// cabinets on this wall and the top of its wall cabinets, in inches, both positive. Optional under schema version 9;
// absent reads as 34 1/2 and 84 through wallCabinetHeights (walls/wall.ts), so every stored wall stays valid.
export const wallCabinetHeightsSchema = z.strictObject({
  base: z.number().check(z.positive()),
  wallTop: z.number().check(z.positive()),
});
export type WallCabinetHeights = z.infer<typeof wallCabinetHeightsSchema>;

export const wallLayerSchema = z.strictObject({
  material: z.enum(WALL_MATERIALS),
  thickness: z.number().check(z.positive()),
});
export type WallLayer = z.infer<typeof wallLayerSchema>;

export const wallDataSchema = z
  .strictObject({
    geometry: z.strictObject({ start: pointSchema, end: pointSchema }),
    status: objectStatusSchema,
    level: levelSchema,
    attributes: z.strictObject({
      thickness: z.number().check(z.positive()),
      thicknessSide: z.enum(THICKNESS_SIDES),
      height: z.number().check(z.positive()),
      topCutToCeiling: z.boolean(),
      bearing: z.boolean(),
      layers: z.array(wallLayerSchema).check(z.minLength(1)),
      // EZD-366 Build step 2 (vault/plans/EZD-366.md; D-099): no number above NUMBER_MAX.
      number: z.optional(z.int().check(z.gte(1), z.lte(NUMBER_MAX))),
      lengthSource: z.optional(z.enum(WALL_LENGTH_SOURCES)),
      // EZD-644: optional, absent reads as not given, so every stored wall stays valid and the version stays.
      glassBlockUnit: z.optional(z.nullable(glassBlockUnitSchema)),
      // EZD-1007: the finish on each face; absent is none.
      finishItemId: z.optional(z.strictObject({ left: finishId, right: finishId })),
      // EZD-3004: base cabinet height and wall-cabinet top on this wall; absent reads as the defaults.
      cabinetHeights: z.optional(wallCabinetHeightsSchema),
    }),
  })
  .check(
    z.refine(
      (d) =>
        Math.abs(
          d.attributes.layers.reduce((sum, layer) => sum + layer.thickness, 0) -
            d.attributes.thickness,
        ) <= COMPARISON_TOLERANCE_IN,
    ),
  );
export type WallData = z.infer<typeof wallDataSchema>;
