// EZD-3150 (2.5D build spec "Starting a model" item 2; decision "Spec Q3. Layout import": automatic detection in v1,
// by AI, because hand drawings are not to scale; AC-EZD-3150-1..4): the checked output of the sketch read
// (layout.read_sketch), shared by the browser and the server. A read answers what the drawing shows for the user to
// confirm; it never changes the model. Corners are in image pixels from the top-left, y down (the image's own rows;
// the EZD-3073 calibration counts from the bottom-left, so a later step flips y by the image height). A wall joins two
// listed corners; an opening sits on a listed wall at `at`, the fraction of the wall from its `from` corner to the
// opening's center; a written dimension measures a listed wall or the span between two listed corners. `inches` is
// the text read by the shared feet-and-inches parser, or null when the parser cannot read it (never guessed). A name
// that is not in its list, or an id used twice, is refused here. Pure: no React, no Supabase.
import * as z from 'zod/mini';

export const SKETCH_READ_PURPOSE = 'layout.read_sketch';

// The largest stored image the read sends (Q-0637 photo row, the panel photo limit: 4,000,000 bytes) and its types.
export const SKETCH_MAX_BYTES = 4_000_000;
export const SKETCH_IMAGE_TYPES = ['image/jpeg', 'image/png'] as const;
export type SketchImageType = (typeof SKETCH_IMAGE_TYPES)[number];

export const SKETCH_MAX_CORNERS = 400;
export const SKETCH_MAX_WALLS = 400;
export const SKETCH_MAX_OPENINGS = 200;
export const SKETCH_MAX_DIMENSIONS = 400;
export const SKETCH_TEXT_MAX = 40;
export const SKETCH_ID_MAX = 64;

export const SKETCH_OPENING_KINDS = ['door', 'window', 'cased_opening'] as const;
export type SketchOpeningKind = (typeof SKETCH_OPENING_KINDS)[number];

const id = z.string().check(z.minLength(1), z.maxLength(SKETCH_ID_MAX));
const pixel = z.number().check(z.gte(0), z.lte(1_000_000));
const written = z.string().check(z.minLength(1), z.maxLength(SKETCH_TEXT_MAX));
const inches = z.nullable(z.number().check(z.positive()));

export const sketchCornerSchema = z.strictObject({ id, x: pixel, y: pixel });
export type SketchCorner = z.infer<typeof sketchCornerSchema>;

export const sketchWallSchema = z
  .strictObject({ id, from: id, to: id })
  .check(z.refine((w) => w.from !== w.to));
export type SketchWall = z.infer<typeof sketchWallSchema>;

export const sketchOpeningSchema = z.strictObject({
  kind: z.enum(SKETCH_OPENING_KINDS),
  wall: id,
  at: z.number().check(z.gte(0), z.lte(1)),
  widthText: z.nullable(written),
  widthIn: inches,
});
export type SketchOpening = z.infer<typeof sketchOpeningSchema>;

export const sketchMeasuresSchema = z.union([
  z.strictObject({ wall: id }),
  z.strictObject({ from: id, to: id }).check(z.refine((s) => s.from !== s.to)),
]);
export type SketchMeasures = z.infer<typeof sketchMeasuresSchema>;

export const sketchDimensionSchema = z.strictObject({
  text: written,
  inches,
  measures: sketchMeasuresSchema,
});
export type SketchDimension = z.infer<typeof sketchDimensionSchema>;

export type SketchLayout = {
  corners: SketchCorner[];
  walls: SketchWall[];
  openings: SketchOpening[];
  dimensions: SketchDimension[];
};

const unique = (ids: string[]): boolean => new Set(ids).size === ids.length;

/** Every name points into its list, ids are not repeated, and there is at least one wall. */
export function sketchNamesHold(v: SketchLayout): boolean {
  const corners = new Set(v.corners.map((c) => c.id));
  const walls = new Set(v.walls.map((w) => w.id));
  if (!unique(v.corners.map((c) => c.id)) || !unique(v.walls.map((w) => w.id))) return false;
  if (v.walls.length === 0) return false;
  if (v.walls.some((w) => !corners.has(w.from) || !corners.has(w.to))) return false;
  if (v.openings.some((o) => !walls.has(o.wall))) return false;
  return v.dimensions.every((d) =>
    'wall' in d.measures
      ? walls.has(d.measures.wall)
      : corners.has(d.measures.from) && corners.has(d.measures.to),
  );
}

export const sketchReadOutputSchema = z.union([
  z
    .strictObject({
      status: z.literal('read'),
      corners: z.array(sketchCornerSchema).check(z.maxLength(SKETCH_MAX_CORNERS)),
      walls: z.array(sketchWallSchema).check(z.maxLength(SKETCH_MAX_WALLS)),
      openings: z.array(sketchOpeningSchema).check(z.maxLength(SKETCH_MAX_OPENINGS)),
      dimensions: z.array(sketchDimensionSchema).check(z.maxLength(SKETCH_MAX_DIMENSIONS)),
    })
    .check(z.refine(sketchNamesHold)),
  z.strictObject({ status: z.literal('unreadable') }),
]);
export type SketchReadOutput = z.infer<typeof sketchReadOutputSchema>;
