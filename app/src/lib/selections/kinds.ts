// EZD-3124 (2.5D build spec "Selections and materials > Selection types"; vault/build/assumptions/EZD-3124.md): the
// four selection kinds and the fixed lists their stored values use. No imports, so a browser screen can read the
// lists without bringing zod into its first load (as lib/property-record/fields.ts). Sizes are decimal inches.
export const SELECTION_KINDS = ['color', 'product_image', 'tile_plank', 'stone_slab'] as const;
export type SelectionKind = (typeof SELECTION_KINDS)[number];

// Paint sheens, dullest first; the spec names sheen without a list.
export const COLOR_SHEENS = ['flat', 'matte', 'eggshell', 'satin', 'semi_gloss', 'gloss'] as const;
export type ColorSheen = (typeof COLOR_SHEENS)[number];

export const TILE_LAYOUT_PATTERNS = ['stack', 'offset', 'herringbone', 'diagonal'] as const;
export type TileLayoutPattern = (typeof TILE_LAYOUT_PATTERNS)[number];

export const VEIN_DIRECTIONS = ['horizontal', 'vertical'] as const;
export type VeinDirection = (typeof VEIN_DIRECTIONS)[number];

export const SELECTION_NAME_MAX = 120;
export const SELECTION_TEXT_MAX = 120;
export const PRODUCT_NAME_MAX = 200;
export const SELECTION_LINK_MAX = 2048;
export const IMAGE_PATH_MAX = 1024;

// "#" and six hex digits.
export const HEX_COLOR = /^#[0-9A-Fa-f]{6}$/;

export type ColorData = {
  brand: string | null;
  code: string | null;
  hex: string;
  sheen: ColorSheen | null;
};
export type ProductImageData = {
  imagePath: string | null;
  width: number;
  height: number;
  productName: string | null;
  link: string | null;
};
export type TilePlankData = {
  imagePath: string | null;
  width: number;
  length: number;
  pattern: TileLayoutPattern;
  groutWidth: number;
  groutColor: string;
  // EZD-3130: the supplier link it was read from; absent on rows saved before.
  link?: string | null;
};
export type StoneSlabData = {
  imagePath: string | null;
  width: number;
  height: number;
  vein: VeinDirection;
  // EZD-3130: the supplier link it was read from; absent on rows saved before.
  link?: string | null;
};

export type SelectionInput =
  | { kind: 'color'; name: string; data: ColorData }
  | { kind: 'product_image'; name: string; data: ProductImageData }
  | { kind: 'tile_plank'; name: string; data: TilePlankData }
  | { kind: 'stone_slab'; name: string; data: StoneSlabData };

// EZD-3131: projectId null is a row of the company selections catalog; sourceSelectionId is the company row a project
// row was copied from, or null.
export type MaterialSelection = SelectionInput & {
  id: string;
  projectId: string | null;
  sourceSelectionId: string | null;
  createdAt: string;
  updatedAt: string;
};
