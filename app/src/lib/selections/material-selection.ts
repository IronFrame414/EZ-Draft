// EZD-3124 (2.5D build spec "Selection types"; AC-EZD-3124-1; 20261223065802_material_selection.sql): the zod
// schemas of a material selection, the same rules as the table's material_selection_data_check. Every key of a kind
// is required (text keys may be null) and no other key is taken, so a cost or price never rides along. The image
// path's company folder is the server's and the database's check (it needs the row's company).
import { z } from 'zod';
import {
  COLOR_SHEENS,
  HEX_COLOR,
  IMAGE_PATH_MAX,
  PRODUCT_NAME_MAX,
  SELECTION_LINK_MAX,
  SELECTION_NAME_MAX,
  SELECTION_TEXT_MAX,
  TILE_LAYOUT_PATTERNS,
  VEIN_DIRECTIONS,
  type SelectionInput,
} from './kinds';

const trimmed = (max: number) =>
  z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().min(1).max(max));

// Optional text: blank reads as none.
const optionalText = (max: number) =>
  z
    .string()
    .transform((s) => s.trim())
    .pipe(z.string().max(max))
    .transform((s) => (s === '' ? null : s))
    .nullable();

const hex = z.string().regex(HEX_COLOR);
const inches = z.number().finite().gt(0);
const imagePath = z
  .string()
  .min(1)
  .max(IMAGE_PATH_MAX)
  .refine((p) => !p.includes('..') && !p.startsWith('/'))
  .nullable();
const link = z
  .string()
  .transform((s) => s.trim())
  .pipe(
    z
      .string()
      .max(SELECTION_LINK_MAX)
      .regex(/^(https?:\/\/\S+)?$/),
  )
  .transform((s) => (s === '' ? null : s))
  .nullable();

export const selectionNameSchema = trimmed(SELECTION_NAME_MAX);

export const colorDataSchema = z
  .object({
    brand: optionalText(SELECTION_TEXT_MAX),
    code: optionalText(SELECTION_TEXT_MAX),
    hex,
    sheen: z.enum(COLOR_SHEENS).nullable(),
  })
  .strict();

export const productImageDataSchema = z
  .object({
    imagePath,
    width: inches,
    height: inches,
    productName: optionalText(PRODUCT_NAME_MAX),
    link,
  })
  .strict();

export const tilePlankDataSchema = z
  .object({
    imagePath,
    width: inches,
    length: inches,
    pattern: z.enum(TILE_LAYOUT_PATTERNS),
    groutWidth: z.number().finite().min(0),
    groutColor: hex,
    // EZD-3130: the supplier link, optional so rows saved before it still read.
    link: link.optional(),
  })
  .strict();

export const stoneSlabDataSchema = z
  .object({
    imagePath,
    width: inches,
    height: inches,
    vein: z.enum(VEIN_DIRECTIONS),
    // EZD-3130: the supplier link, optional so rows saved before it still read.
    link: link.optional(),
  })
  .strict();

export const selectionInputSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('color'), name: selectionNameSchema, data: colorDataSchema }).strict(),
  z
    .object({
      kind: z.literal('product_image'),
      name: selectionNameSchema,
      data: productImageDataSchema,
    })
    .strict(),
  z
    .object({ kind: z.literal('tile_plank'), name: selectionNameSchema, data: tilePlankDataSchema })
    .strict(),
  z
    .object({ kind: z.literal('stone_slab'), name: selectionNameSchema, data: stoneSlabDataSchema })
    .strict(),
]);

export function parseSelectionInput(raw: unknown): SelectionInput | null {
  const r = selectionInputSchema.safeParse(raw);
  return r.success ? (r.data as SelectionInput) : null;
}
