// EZD-811 (S03 Detail callout "Place a callout bubble linked to a detail; click an existing bubble to open the detail",
// "Draw a section line to start a 'cut from the model' detail"; 03f Annotation; vault/build/assumptions/EZD-811.md
// Settled "Plan bubble data"): a detail callout on the plan, on one level, linked to its detail.
// - `geometry.points`: a bubble's one point, or a section line's two ends (model inches).
// - `attributes.kind`: `bubble` (a click) or `section` (a two-point line, the detail cut from the model).
// - `attributes.detailId`: the project detail it opens. The callout is written with its detail in one edit (Open row
//   "Callout and detail are stored together"), so it always names one.
// A new type, so the schema version stays.
// EZD-2035 (Q-0914 "B"; S10 Entry points "section line on a plan or elevation"): a section cut from an elevation names
// the wall face it was drawn on (`attributes.elevation`: the wall and its left or right face, walking the wall start
// to end). Its two points are then in wall terms, not plan inches: x the distance along the wall from its start, y the
// height above the floor, so the cabinet run elevation and the Elevations sheet draw it in their own frames. Only a
// section is cut from an elevation. An optional field, so the schema version stays.
import * as z from 'zod/mini';
import { levelSchema, pointSchema } from './common';

export const DETAIL_CALLOUT_KINDS = ['bubble', 'section'] as const;
export type DetailCalloutKind = (typeof DETAIL_CALLOUT_KINDS)[number];

export const ELEVATION_FACE_SIDES = ['left', 'right'] as const;
export const elevationFaceSchema = z.strictObject({
  wallId: z.uuid(),
  side: z.enum(ELEVATION_FACE_SIDES),
});
export type ElevationFace = z.infer<typeof elevationFaceSchema>;

export const detailCalloutDataSchema = z
  .strictObject({
    geometry: z.strictObject({
      points: z.array(pointSchema).check(z.minLength(1), z.maxLength(2)),
    }),
    level: levelSchema,
    attributes: z.strictObject({
      kind: z.enum(DETAIL_CALLOUT_KINDS),
      detailId: z.uuid(),
      elevation: z.optional(elevationFaceSchema),
    }),
  })
  .check(
    z.refine((d) => d.geometry.points.length === (d.attributes.kind === 'bubble' ? 1 : 2)),
    z.refine((d) => d.attributes.elevation === undefined || d.attributes.kind === 'section'),
  );
export type DetailCalloutData = z.infer<typeof detailCalloutDataSchema>;
