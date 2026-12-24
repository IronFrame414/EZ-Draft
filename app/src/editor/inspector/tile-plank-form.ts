// EZD-3128 (2.5D build spec "Selection types", row Tile or plank: "One tile or plank image, size, layout pattern
// (stack, offset, herringbone, diagonal), grout width and color"; AC-EZD-3128-4; vault/build/assumptions/EZD-3128.md):
// the tile or plank form's values, the browser's check before anything is sent, and the record it saves. The image is
// one tile's photo, uploaded as a product image's is (product-image-form.ts photoError, the same route). Tile width,
// tile length and grout width take the feet-and-inches forms of packages/geometry/src/length.ts; a tile size must be
// above zero, a grout width may be 0 (butted). Zod-free: the inspector's lazy chunk stays light.
// EZD-3130: an optional supplier link (values.link, absent until typed or stored), checked as the product image's link
// (link-read-fill.ts savedLinkError) and kept on the record only when not empty, so a tile saved without one is unchanged.
import { formatLength, parseLength } from '@ezdraft/geometry';
import {
  HEX_COLOR,
  SELECTION_NAME_MAX,
  TILE_LAYOUT_PATTERNS,
  type MaterialSelection,
  type SelectionInput,
  type TileLayoutPattern,
} from '../../lib/selections/kinds';
import type { MessageKey } from '../../server/messages/catalog';
import { savedLinkError } from './link-read-fill';
import { photoError, realSizeOf, type ChosenPhoto } from './product-image-form';

export type TilePlankFormValues = {
  name: string;
  width: string;
  length: string;
  pattern: TileLayoutPattern;
  groutWidth: string;
  groutColor: string;
  link?: string;
};

export type TilePlankFormField = keyof TilePlankFormValues | 'photo';
export type TilePlankFormErrors = Partial<Record<TilePlankFormField, MessageKey>>;

// A new tile's grout: 1/8 in. (as a new tile layout's joint, schema/tile-layout.ts DEFAULT_TILE_JOINT) in a light gray.
export const EMPTY_TILE_PLANK_FORM: TilePlankFormValues = {
  name: '',
  width: '',
  length: '',
  pattern: 'stack',
  groutWidth: '1/8"',
  groutColor: '#c8c8c8',
};

const KEY = 'office.inspector.selections.tile_plank.error';

/** The form filled from a saved tile or plank, for Edit tile or plank; sizes as feet and inches. */
export function tilePlankFormOf(selection: MaterialSelection): TilePlankFormValues {
  if (selection.kind !== 'tile_plank') return EMPTY_TILE_PLANK_FORM;
  const d = selection.data;
  return {
    name: selection.name,
    width: formatLength(d.width, 16),
    length: formatLength(d.length, 16),
    pattern: d.pattern,
    groutWidth: formatLength(d.groutWidth, 16),
    groutColor: d.groutColor.toLowerCase(),
    ...(d.link == null ? {} : { link: d.link }),
  };
}

/** A grout width in inches (0 allowed), or the refusal beside its field. */
export function groutWidthOf(text: string): { inches: number } | { error: MessageKey } {
  if (text.trim() === '') return { error: `${KEY}.grout_required` };
  const r = parseLength(text, 'other');
  if (!r.ok || r.inches < 0) return { error: `${KEY}.grout_format` };
  return { inches: r.inches };
}

/** The refusals beside each field; empty when the form may be saved. */
export function tilePlankFormErrors(
  values: TilePlankFormValues,
  photo: ChosenPhoto | null,
  mode: 'new' | 'edit',
): TilePlankFormErrors {
  const errors: TilePlankFormErrors = {};
  const name = values.name.trim();
  if (name === '') errors.name = `${KEY}.name_required`;
  else if (name.length > SELECTION_NAME_MAX) errors.name = `${KEY}.too_long`;
  for (const f of ['width', 'length'] as const) {
    const r = realSizeOf(values[f]);
    if ('error' in r) errors[f] = r.error;
  }
  if (!TILE_LAYOUT_PATTERNS.includes(values.pattern)) errors.pattern = `${KEY}.pattern`;
  const grout = groutWidthOf(values.groutWidth);
  if ('error' in grout) errors.groutWidth = grout.error;
  if (!HEX_COLOR.test(values.groutColor.trim())) errors.groutColor = `${KEY}.grout_color`;
  const link = savedLinkError(values.link ?? '');
  if (link !== null) errors.link = link;
  const p = photoError(photo, mode);
  if (p !== null) errors.photo = p;
  return errors;
}

/** The record the route takes (the server sets imagePath), or null when the values are refused. */
export function tilePlankInputOf(values: TilePlankFormValues): SelectionInput | null {
  const width = realSizeOf(values.width);
  const length = realSizeOf(values.length);
  const grout = groutWidthOf(values.groutWidth);
  const name = values.name.trim();
  const color = values.groutColor.trim();
  const link = (values.link ?? '').trim();
  if (savedLinkError(link) !== null) return null;
  if ('error' in width || 'error' in length || 'error' in grout) return null;
  if (name === '' || name.length > SELECTION_NAME_MAX) return null;
  if (!TILE_LAYOUT_PATTERNS.includes(values.pattern) || !HEX_COLOR.test(color)) return null;
  return {
    kind: 'tile_plank',
    name,
    data: {
      imagePath: null,
      width: width.inches,
      length: length.inches,
      pattern: values.pattern,
      groutWidth: grout.inches,
      groutColor: color.toLowerCase(),
      ...(link === '' ? {} : { link }),
    },
  };
}

/** The message for a refused save: the photo's own refusals by the server's code, else the general one. */
export function tileSaveFailureOf(r: { status: number; code?: string }): MessageKey {
  if (r.status === 403) return 'error.not_authorized';
  if (r.code === 'file_type') return 'office.inspector.selections.product_image.error.photo_type';
  if (r.code === 'file_too_large')
    return 'office.inspector.selections.product_image.error.photo_size';
  return 'office.inspector.selections.tile_plank.save_failed';
}
