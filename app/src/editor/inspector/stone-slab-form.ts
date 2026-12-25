// EZD-3129 (2.5D build spec "Selection types", row Stone or slab: "Slab image, real size, vein direction"; "Image at
// true size; the user can place where it falls"; vault/build/assumptions/EZD-3129.md): the stone or slab form's values,
// the browser's check before anything is sent, and the record it saves; and the Offset X and Offset Y text of a slot
// holding a slab. The slab photo is uploaded as a product image's is (product-image-form.ts photoError, the same
// route). Real width and real height take the feet-and-inches forms of packages/geometry/src/length.ts and must be
// above zero. An offset may be negative (a leading minus) or 0. Zod-free: the inspector's lazy chunk stays light.
// EZD-3130: an optional supplier link (values.link, absent until typed or stored), checked as the product image's link
// (link-read-fill.ts savedLinkError) and kept on the record only when not empty, so a slab saved without one is unchanged.
import { formatLength, parseLength } from '@ezdraft/geometry';
import {
  SELECTION_NAME_MAX,
  VEIN_DIRECTIONS,
  type MaterialSelection,
  type SelectionInput,
  type VeinDirection,
} from '../../lib/selections/kinds';
import type { MessageKey } from '../../server/messages/catalog';
import { savedLinkError } from './link-read-fill';
import { photoError, realSizeOf, type ChosenPhoto } from './product-image-form';

export type StoneSlabFormValues = {
  name: string;
  width: string;
  height: string;
  vein: VeinDirection;
  link?: string;
};

export type StoneSlabFormField = keyof StoneSlabFormValues | 'photo';
export type StoneSlabFormErrors = Partial<Record<StoneSlabFormField, MessageKey>>;

export const EMPTY_STONE_SLAB_FORM: StoneSlabFormValues = { name: '', width: '', height: '', vein: 'horizontal' };

const KEY = 'office.inspector.selections.stone_slab.error';

/** The form filled from a saved slab, for Edit stone or slab; sizes as feet and inches. */
export function stoneSlabFormOf(selection: MaterialSelection): StoneSlabFormValues {
  if (selection.kind !== 'stone_slab') return EMPTY_STONE_SLAB_FORM;
  const d = selection.data;
  return {
    name: selection.name,
    width: formatLength(d.width, 16),
    height: formatLength(d.height, 16),
    vein: d.vein,
    ...(d.link == null ? {} : { link: d.link }),
  };
}

/** The refusals beside each field; empty when the form may be saved. */
export function stoneSlabFormErrors(
  values: StoneSlabFormValues,
  photo: ChosenPhoto | null,
  mode: 'new' | 'edit',
): StoneSlabFormErrors {
  const errors: StoneSlabFormErrors = {};
  const name = values.name.trim();
  if (name === '') errors.name = `${KEY}.name_required`;
  else if (name.length > SELECTION_NAME_MAX) errors.name = `${KEY}.too_long`;
  for (const f of ['width', 'height'] as const) {
    const r = realSizeOf(values[f]);
    if ('error' in r) errors[f] = r.error;
  }
  if (!VEIN_DIRECTIONS.includes(values.vein)) errors.vein = `${KEY}.vein`;
  const link = savedLinkError(values.link ?? '');
  if (link !== null) errors.link = link;
  const p = photoError(photo, mode);
  if (p !== null) errors.photo = p;
  return errors;
}

/** The record the route takes (the server sets imagePath), or null when the values are refused. */
export function stoneSlabInputOf(values: StoneSlabFormValues): SelectionInput | null {
  const width = realSizeOf(values.width);
  const height = realSizeOf(values.height);
  const name = values.name.trim();
  const link = (values.link ?? '').trim();
  if (savedLinkError(link) !== null) return null;
  if ('error' in width || 'error' in height) return null;
  if (name === '' || name.length > SELECTION_NAME_MAX) return null;
  if (!VEIN_DIRECTIONS.includes(values.vein)) return null;
  return {
    kind: 'stone_slab',
    name,
    data: {
      imagePath: null,
      width: width.inches,
      height: height.inches,
      vein: values.vein,
      ...(link === '' ? {} : { link }),
    },
  };
}

/** The message for a refused save: the photo's own refusals by the server's code, else the general one. */
export function slabSaveFailureOf(r: { status: number; code?: string }): MessageKey {
  if (r.status === 403) return 'error.not_authorized';
  if (r.code === 'file_type') return 'office.inspector.selections.product_image.error.photo_type';
  if (r.code === 'file_too_large') return 'office.inspector.selections.product_image.error.photo_size';
  return 'office.inspector.selections.stone_slab.save_failed';
}

/** An offset as the Offset X and Offset Y boxes show it: feet and inches to 1/16", a leading minus when negative. */
export function offsetText(inches: number): string {
  return inches < 0 ? `-${formatLength(-inches, 16)}` : formatLength(inches, 16);
}

/** A typed offset in inches (negative and 0 allowed), or the refusal under its box. */
export function offsetOf(text: string): { inches: number } | { error: MessageKey } {
  const s = text.trim();
  if (s === '') return { error: 'office.inspector.selections.stone_slab.offset_format' };
  const negative = s.startsWith('-');
  const r = parseLength(negative ? s.slice(1) : s, 'other');
  if (!r.ok || r.inches < 0) return { error: 'office.inspector.selections.stone_slab.offset_format' };
  return { inches: negative && r.inches !== 0 ? -r.inches : r.inches };
}
