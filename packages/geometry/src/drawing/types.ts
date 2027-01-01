// EZD-238 Build step 6 (vault/plans/EZD-238.md section 3; 09h; Q-0507; Q-0574): the drawing list types and the
// view and dimension inputs. Model inches, y up; angles in degrees, counter-clockwise from +x.
// EZD-205a Build step 12 (vault/plans/EZD-205a.md section 3): the room label text member and `roomLabelPt`.
// EZD-204b Build step 4 (vault/plans/EZD-204b.md section 3): the `flagged` layer; the default door swing
// constant removed (Q-0642).
import * as z from 'zod/mini';
import { pointSchema, type Point } from '../schema';

// EZD-804 (vault/build/assumptions/EZD-804.md Settled "Pen widths"): the `center` role (0.18 mm, long-short dashes).
export type LineWeightRole = 'cut' | 'beyond' | 'hidden' | 'center' | 'dimension';
// EZD-912 (Q-0786): `reference` is the gray copy of the architect's linework a detail keeps; it prints light gray.
export type DrawingLayer = 'existing' | 'demo' | 'new' | 'rooms' | 'dimensions' | 'flagged' | 'reference';
export type Segment = { from: Point; to: Point };

// EZD-3074: `pen: 'gray'` marks an item a sheet prints in the gray pen (SHEET_GRAY_INK), a visible layer that is not
// dark (sheet-layers.ts). Absent, the item prints in the layer's own ink.
// EZD-3039: `dash: true` marks a line the working plan draws dashed in any layer (a wall cabinet's outline over the
// base cabinets); absent, only the demo layer is dashed there.
type ItemBase = { layer: DrawingLayer; objectId: string; pen?: 'gray'; dash?: true };
export type DrawingItem =
  | (ItemBase & { kind: 'line'; role: LineWeightRole; from: Point; to: Point })
  | (ItemBase & {
      kind: 'arc';
      role: LineWeightRole;
      center: Point;
      radius: number;
      startAngle: number;
      endAngle: number;
    })
  | (ItemBase & { kind: 'fill'; points: Point[] })
  | (ItemBase & { kind: 'hatch'; role: LineWeightRole; boundary: Point[]; segments: Segment[] })
  | (ItemBase & {
      kind: 'text';
      text: string;
      font: 'dm-mono-400';
      sizePt: number;
      widthPt: number;
      at: Point;
      rotationDeg: number;
      align: 'center';
    })
  | (ItemBase & {
      kind: 'text';
      text: string;
      font: 'instrument-sans-600';
      sizePt: number;
      letterSpacingPt: number;
      widthPt: number;
      at: Point;
      rotationDeg: number;
      align: 'center';
    });

export type OmittedObject = {
  id: string;
  reason: 'zero_length' | 'not_on_wall' | 'host_not_found';
};
// EZD-3085: a wall-hosted device the drawing moved off its true place (stacked-drawing.ts), model inches.
export type StackedSymbol = { readonly id: string; readonly at: Point; readonly trueAt: Point };
// EZD-3085: `stackedSymbols`, present only when the drawing moved at least one symbol (DrawingListOptions.stackSymbols).
export type DrawingList = {
  level: string;
  items: DrawingItem[];
  omitted: OmittedObject[];
  stackedSymbols?: readonly StackedSymbol[];
};

export const drawingViewSchema = z.strictObject({
  level: z.uuid(),
  dimensionTextPt: z.number().check(z.positive()),
  roomHatch: z.nullable(
    z.strictObject({ angleDeg: z.number(), spacingIn: z.number().check(z.positive()) }),
  ),
  roomLabelPt: z.number().check(z.positive()),
});
export type DrawingView = z.infer<typeof drawingViewSchema>;

export const dimensionInputSchema = z.strictObject({
  id: z.string().check(z.minLength(1)),
  level: z.uuid(),
  from: pointSchema,
  to: pointSchema,
  offset: z.number(),
  text: z.string().check(z.minLength(1)),
});
export type DimensionInput = z.infer<typeof dimensionInputSchema>;

// EZD-1119 (13b R7; vault/build/assumptions/EZD-1119.md Settled "The drawing list has no image item"): an image placed
// on a sheet, outside the drawing list so no drawing-list consumer has to know images. `path` is the stored file (the
// render's 1600 px copy); `box` is where it goes in paper inches from the sheet's top-left corner (y down). The image is
// fitted inside the box keeping its proportions and centred in it.
export type SheetImage = {
  id: string;
  path: string;
  box: { x: number; y: number; width: number; height: number };
};
