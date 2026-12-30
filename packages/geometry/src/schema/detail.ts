// EZD-801 (S10 Data shown; 03c detail; 03b rule 3; 13b R3; vault/build/assumptions/EZD-801.md Settled "Where details
// live", "the whole `detail` data shape up front", "Detail number"): a project detail is a model object of type
// `detail`, frozen, reverted and diffed with the model. It belongs to the whole project, so, like a sheet set, it
// names no level. Geometry is in real inches (full size); the scale applies on paper only.
// The whole shape is defined here so the later detail tickets (EZD-802 on) add behaviour only, not schema steps:
// - number: the project-wide detail number, given at creation and never reused ("D-3", callout "3 / A5.0");
// - title (required), scale (a DETAIL_SCALES value or `nts`, S10 Decision 2), sheet (default A5.0) and start (S10
//   Decision 10: blank, cut from model, parts, underlay, copy of a saved detail);
// - shapes (line, polyline open or closed, rectangle, circle, arc, raw stroke; each with a line role and a layer),
//   hatches, parts, keynotes, leaders, texts, dimensions, breaks, steps and layers;
// - librarySourceId (the company library row it was copied from), placement (the sheet and position once placed),
//   extrusions (a closed profile shape and a length) and underlay (a source file, its page and a calibration).
// A new type, so the schema version stays.
import * as z from 'zod/mini';
import { pointSchema } from './common';
import { PAPER_SIZES } from './text';
import { newSheetNumber } from './sheet-set';

/** S10 Decision 2: 3/4", 1", 1 1/2", 3", 6" = 1'-0" and full size; NTS is the other scale value. */
export const DETAIL_SCALES = ['3/4', '1', '1-1/2', '3', '6', 'full'] as const;
export type DetailScale = (typeof DETAIL_SCALES)[number] | 'nts';
export const DETAIL_SCALE_VALUES = [...DETAIL_SCALES, 'nts'] as const;

/** Paper inches per foot of each detail scale; NTS draws as 1 1/2" (EZD-802 Settled scale default). */
export const DETAIL_SCALE_IN_PER_FT: Readonly<Record<DetailScale, number>> = {
  '3/4': 0.75,
  '1': 1,
  '1-1/2': 1.5,
  '3': 3,
  '6': 6,
  full: 12,
  nts: 1.5,
};

/** S10 Decision 10: the five ways a new detail starts. */
export const DETAIL_STARTS = ['blank', 'cut', 'parts', 'underlay', 'copy'] as const;
export type DetailStart = (typeof DETAIL_STARTS)[number];

/** S10 Line role row: Cut, Beyond, Hidden, Center. */
export const LINE_ROLES = ['cut', 'beyond', 'hidden', 'center'] as const;
export type LineRole = (typeof LINE_ROLES)[number];

/** S10 Hatch swatch: the board's four, the plan doc standard set's six, and a custom hatch from the company library. */
export const DETAIL_HATCHES = [
  'wood',
  'steel',
  'gypsum',
  'cmu',
  'plywood',
  'mdf',
  'concrete',
  'insulation',
  'tile',
  'epoxy_grout',
  'custom',
] as const;
export type DetailHatch = (typeof DETAIL_HATCHES)[number];

/** S10 Inspector Sheet select: "Default A5.0"; A-4 Details since EZD-3075a. */
export const DEFAULT_DETAIL_SHEET = 'A-4';

export const DETAIL_TITLE_MAX = 120;
export const DETAIL_TEXT_MAX = 500;
const NAME_MAX = 120;
const SHEET_MAX = 16;
// Bounds that keep one stored object small.
export const DETAIL_SHAPES_MAX = 5000;
export const DETAIL_ITEMS_MAX = 500;
/** A detail's layers at most (the schema's cap; the Layers tab stops offering Add layer there). */
export const DETAIL_LAYERS_MAX = 50;
const POINTS_MAX = 5000;

// Any text without control characters (a line break is allowed in multi-line text only).
// eslint-disable-next-line no-control-regex
const NO_CONTROL = /^[^\u0000-\u001f\u007f]*$/;
// eslint-disable-next-line no-control-regex
const NO_CONTROL_LINES = /^[^\u0000-\u0009\u000b-\u001f\u007f]*$/;
const text = (max: number, lines = false) =>
  z.string().check(
    z.refine((s) => [...s].length <= max),
    z.refine((s) => (lines ? NO_CONTROL_LINES : NO_CONTROL).test(s)),
  );
const hasInk = (s: string) => /[^\s]/.test(s);

/** S10 Title input "Required.": 1 to DETAIL_TITLE_MAX characters, at least one not a space. */
export const detailTitleSchema = text(DETAIL_TITLE_MAX).check(z.refine(hasInk));

const id = z.uuid();
const positive = z.number().check(z.gt(0), z.refine(Number.isFinite));
const finite = z.number().check(z.refine(Number.isFinite));
const points = (min: number) =>
  z.array(pointSchema).check(z.minLength(min), z.maxLength(POINTS_MAX));
const role = z.enum(LINE_ROLES);

export const detailLayerSchema = z.strictObject({
  id,
  name: text(NAME_MAX).check(z.refine(hasInk)),
  visible: z.boolean(),
  locked: z.boolean(),
  // EZD-912 (Q-0786): the locked layer holding the gray copy of the architect's linework around a section or callout
  // started on the reference; its shapes print light gray at the lightest pen, under the rest. An optional field, so
  // the schema version stays.
  reference: z.optional(z.boolean()),
});
export type DetailLayer = z.infer<typeof detailLayerSchema>;

const drawn = { id, role, layer: id };
export const detailShapeSchema = z.discriminatedUnion('kind', [
  z.strictObject({ ...drawn, kind: z.literal('line'), a: pointSchema, b: pointSchema }),
  z.strictObject({ ...drawn, kind: z.literal('polyline'), points: points(2), closed: z.boolean() }),
  z.strictObject({ ...drawn, kind: z.literal('rectangle'), a: pointSchema, b: pointSchema }),
  z.strictObject({ ...drawn, kind: z.literal('circle'), center: pointSchema, radius: positive }),
  z.strictObject({
    ...drawn,
    kind: z.literal('arc'),
    center: pointSchema,
    radius: positive,
    // Radians, counter-clockwise from start to end.
    start: finite,
    end: finite,
  }),
  // A raw freehand stroke kept as drawn (S10 Tool: Freehand pen "Hold, or toggle, to keep the raw stroke").
  z.strictObject({ ...drawn, kind: z.literal('stroke'), points: points(2) }),
]);
export type DetailShape = z.infer<typeof detailShapeSchema>;

export const detailHatchSchema = z.strictObject({
  id,
  pattern: z.enum(DETAIL_HATCHES),
  // The company library hatch of a `custom` pattern; null otherwise.
  libraryHatchId: z.nullable(id),
  // The closed shape the hatch fills. EZD-804 (Settled "Closed region for Hatch and Extrude"): for a loop of lines and
  // arcs, the first of them; `edges` then lists the loop's shapes in order around it.
  shapeId: id,
  edges: z.optional(z.array(id).check(z.minLength(2), z.maxLength(DETAIL_SHAPES_MAX))),
  layer: id,
});
export type DetailHatchFill = z.infer<typeof detailHatchSchema>;

/** S10 Part row: name, size note and quantity; "ex." quantity means existing. */
export const detailPartSchema = z.strictObject({
  id,
  name: text(NAME_MAX).check(z.refine(hasInk)),
  size: text(NAME_MAX),
  qty: z.int().check(z.gte(1), z.lte(100000)),
  existing: z.boolean(),
  libraryPartId: z.nullable(id),
  shapeIds: z.array(id).check(z.maxLength(DETAIL_SHAPES_MAX)),
});
export type DetailPart = z.infer<typeof detailPartSchema>;

/** S10 Keynotes: sequential numbers; a bubble on the canvas once placed (null while only a row). */
export const detailKeynoteSchema = z.strictObject({
  id,
  number: z.int().check(z.gte(1), z.lte(100000)),
  text: text(DETAIL_TEXT_MAX),
  bubble: z.nullable(pointSchema),
});
export type DetailKeynote = z.infer<typeof detailKeynoteSchema>;

/** S10 Tool: Leader: attached to an object (it follows when moved) or free; text typed, from a part or a keynote. */
export const detailLeaderSchema = z.strictObject({
  id,
  points: points(2),
  attachedTo: z.nullable(id),
  text: text(DETAIL_TEXT_MAX),
  partId: z.nullable(id),
  keynoteId: z.nullable(id),
  layer: id,
});
export type DetailLeader = z.infer<typeof detailLeaderSchema>;

export const detailTextSchema = z.strictObject({
  id,
  position: pointSchema,
  text: text(DETAIL_TEXT_MAX, true).check(z.refine(hasInk)),
  paperSize: z.enum(PAPER_SIZES),
  layer: id,
  // EZD-912 (Q-0786): the architect's text on the Architect reference layer keeps its turn (degrees) and its size
  // (font size in real inches, in place of paperSize); `position` is then its middle. Optional, so the version stays.
  rotationDeg: z.optional(finite),
  heightIn: z.optional(positive),
});
export type DetailText = z.infer<typeof detailTextSchema>;

/**
 * S10 Tool: Dimension: linear (two points) and angular (vertex, then two points), typed override. EZD-805 (Settled
 * "Dimension kinds"): `spacing` is two like shapes' centres, read "{distance} o.c."; thickness is a `linear` one.
 */
export const DETAIL_DIMENSION_KINDS = ['linear', 'angular', 'spacing'] as const;
export type DetailDimensionKind = (typeof DETAIL_DIMENSION_KINDS)[number];
export const detailDimensionSchema = z.strictObject({
  id,
  kind: z.enum(DETAIL_DIMENSION_KINDS),
  points: z.array(pointSchema).check(z.minLength(2), z.maxLength(3)),
  offset: finite,
  override: z.nullable(text(NAME_MAX).check(z.refine(hasInk))),
  layer: id,
});
export type DetailDimension = z.infer<typeof detailDimensionSchema>;

export const detailBreakSchema = z.strictObject({ id, a: pointSchema, b: pointSchema, layer: id });
export type DetailBreak = z.infer<typeof detailBreakSchema>;

/** S10 Steps list: the step text, printed with the detail; a step may name the layer that shows it. */
export const detailStepSchema = z.strictObject({
  id,
  text: text(DETAIL_TEXT_MAX),
  layer: z.nullable(id),
});
export type DetailStep = z.infer<typeof detailStepSchema>;

export const detailPlacementSchema = z.strictObject({
  sheet: text(SHEET_MAX).check(z.minLength(1)),
  position: pointSchema,
});

export const detailExtrusionSchema = z.strictObject({ id, profileShapeId: id, length: positive });

export const detailUnderlaySchema = z.strictObject({
  sourceFileId: id,
  page: z.int().check(z.gte(1), z.lte(10000)),
  // Two points on the underlay and the real length between them; null until calibrated.
  calibration: z.nullable(z.strictObject({ a: pointSchema, b: pointSchema, length: positive })),
});

const items = <T extends z.ZodMiniType>(s: T, max = DETAIL_ITEMS_MAX) =>
  z.array(s).check(z.maxLength(max));

export const detailDataSchema = z.strictObject({
  number: z.int().check(z.gte(1), z.lte(2147483647)),
  title: detailTitleSchema,
  scale: z.enum(DETAIL_SCALE_VALUES),
  sheet: text(SHEET_MAX).check(z.minLength(1)),
  start: z.enum(DETAIL_STARTS),
  layers: items(detailLayerSchema, DETAIL_LAYERS_MAX),
  shapes: items(detailShapeSchema, DETAIL_SHAPES_MAX),
  hatches: items(detailHatchSchema),
  parts: items(detailPartSchema),
  keynotes: items(detailKeynoteSchema),
  leaders: items(detailLeaderSchema),
  texts: items(detailTextSchema),
  dimensions: items(detailDimensionSchema),
  breaks: items(detailBreakSchema),
  steps: items(detailStepSchema),
  librarySourceId: z.nullable(id),
  placement: z.nullable(detailPlacementSchema),
  extrusions: items(detailExtrusionSchema),
  underlay: z.nullable(detailUnderlaySchema),
});

export type DetailData = z.infer<typeof detailDataSchema>;

// EZD-3075b (audit decision 2; AC-EZD-3075b-1): a detail saved with the old numbers (sheet A5.0, placed on A5.1)
// reads on the new ones (A-4, A-4.1), so it stays on the matching sheet (schema/sheet-set.ts newSheetNumber). The
// detail as it is when it names no old number.
export function detailOnNewSheetNumbers<T extends DetailData>(d: T): T {
  const sheet = newSheetNumber(d.sheet);
  const placed = d.placement === null ? null : newSheetNumber(d.placement.sheet);
  if (sheet === d.sheet && (d.placement === null || placed === d.placement.sheet)) return d;
  return { ...d, sheet, placement: d.placement === null ? null : { ...d.placement, sheet: placed! } };
}

/** The source file kinds an underlay may name: a photo or a PDF (S10 "photo or PDF underlay"). */
export const DETAIL_UNDERLAY_KINDS = ['photo', 'image', 'pdf'] as const;

/** A new detail's data: one layer, nothing drawn (S10 States "Empty (blank start)"). */
export function newDetailData(o: {
  number: number;
  title: string;
  scale: DetailScale;
  start: DetailStart;
  layerId: string;
  layerName: string;
}): DetailData {
  return {
    number: o.number,
    title: o.title,
    scale: o.scale,
    sheet: DEFAULT_DETAIL_SHEET,
    start: o.start,
    layers: [{ id: o.layerId, name: o.layerName, visible: true, locked: false }],
    shapes: [],
    hatches: [],
    parts: [],
    keynotes: [],
    leaders: [],
    texts: [],
    dimensions: [],
    breaks: [],
    steps: [],
    librarySourceId: null,
    placement: null,
    extrusions: [],
    underlay: null,
  };
}
