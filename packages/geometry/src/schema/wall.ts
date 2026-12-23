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

// EZD-3122 (2.5D build spec "Selections and materials > Wall zones": "A wall face splits horizontally into bands, such
// as wainscot to 36", tile to 48" and paint above"; "Model data > Wall" faces hold surface zones; audit decision row 1
// keeps the inside-face line; vault/build/assumptions/EZD-3122.md): each face, left and right walking start to end,
// holds an ordered list of bands from the floor up. `top` is inches above the floor; the last band has no top (null) and
// runs to the wall's height. `selectionId` is the band's selection, null for none. An empty list is no bands: the face
// is one zone wearing finishItemId for that side. Optional, so every stored wall stays valid and the version stays.
export const wallFaceBandSchema = z.strictObject({
  id: z.uuid(),
  top: z.nullable(z.number().check(z.positive())),
  selectionId: z.nullable(z.uuid()),
});
export type WallFaceBand = z.infer<typeof wallFaceBandSchema>;
export const wallFacesSchema = z.strictObject({
  left: z.array(wallFaceBandSchema),
  right: z.array(wallFaceBandSchema),
});
export type WallFaces = z.infer<typeof wallFacesSchema>;

/**
 * True when a face's bands are well formed for a wall `height` inches high: no bands, or bands whose tops rise strictly,
 * every top below the height, and only the last band with no top.
 */
export function wallFaceBandsValid(bands: readonly WallFaceBand[], height: number): boolean {
  let below = 0;
  for (const [i, { top }] of bands.entries()) {
    if (i === bands.length - 1) return top === null;
    if (top === null || top <= below || top >= height) return false;
    below = top;
  }
  return true;
}

// EZD-3123 (2.5D build spec "Selections and materials > Wall zones": a face "also splits by area, such as backsplash
// between counter and wall cabinets, or a shower tile area to a set height"; "Zones follow the model";
// vault/build/assumptions/EZD-3123.md): each face, left and right walking start to end, may hold area zones, each with
// its own selection. A backsplash stores only `setTop`, inches above the floor it runs to where no wall cabinet sits
// above the counter; its extent is worked out from the cabinets every time (walls/face-zones.ts), so nothing else is
// stored. An area (a shower tile area) stores `start` and `end`, inches from the wall's start along its line, and
// `top`, inches above the floor. Optional, so every stored wall stays valid and the version stays.
export const WALL_FACE_AREA_KINDS = ['backsplash', 'area'] as const;
export type WallFaceAreaKind = (typeof WALL_FACE_AREA_KINDS)[number];
export const wallFaceAreaSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    id: z.uuid(),
    kind: z.literal('backsplash'),
    setTop: z.number().check(z.positive()),
    selectionId: z.nullable(z.uuid()),
  }),
  z
    .strictObject({
      id: z.uuid(),
      kind: z.literal('area'),
      start: z.number().check(z.gte(0)),
      end: z.number().check(z.positive()),
      top: z.number().check(z.positive()),
      selectionId: z.nullable(z.uuid()),
    })
    .check(z.refine((a) => a.end > a.start)),
]);
export type WallFaceArea = z.infer<typeof wallFaceAreaSchema>;
export const wallFaceAreasSchema = z.strictObject({
  left: z.array(wallFaceAreaSchema),
  right: z.array(wallFaceAreaSchema),
});
export type WallFaceAreas = z.infer<typeof wallFaceAreasSchema>;

/** True when no area zone on a face reaches above a wall `height` inches high (its top or set top). */
export const wallFaceAreasValid = (areas: readonly WallFaceArea[], height: number): boolean =>
  areas.every((a) => (a.kind === 'area' ? a.top : a.setTop) <= height);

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
      // EZD-3122: the horizontal bands of each face; absent is no bands on either face.
      faces: z.optional(wallFacesSchema),
      // EZD-3123: the area zones of each face (backsplash, shower tile area); absent is none on either face.
      faceAreas: z.optional(wallFaceAreasSchema),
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
    // EZD-3122: each face's band tops rise, stay below the wall's height, and only the last band has no top.
    z.refine((d) => {
      const faces = d.attributes.faces;
      const h = d.attributes.height;
      return (
        faces === undefined ||
        (wallFaceBandsValid(faces.left, h) && wallFaceBandsValid(faces.right, h))
      );
    }),
    // EZD-3123: no area zone reaches above the wall's height.
    z.refine((d) => {
      const areas = d.attributes.faceAreas;
      const h = d.attributes.height;
      return (
        areas === undefined ||
        (wallFaceAreasValid(areas.left, h) && wallFaceAreasValid(areas.right, h))
      );
    }),
  );
export type WallData = z.infer<typeof wallDataSchema>;
