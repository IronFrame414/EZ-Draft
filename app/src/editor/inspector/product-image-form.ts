// EZD-3127 (2.5D build spec "Selection types", row Product image: "Image, real width and height, product name and
// link"; "Sources": "Uploaded photos, with real size entered"; AC-EZD-3127-1, -2; vault/build/assumptions/EZD-3127.md):
// the product image form's values, the browser's check before anything is sent, and the record it saves. The real
// width and height take the common feet-and-inches forms of packages/geometry/src/length.ts (2', 2'-0", 24", 24,
// 1'6 1/2"); the photo is checked by its first bytes and size as a catalog item's texture/photo is
// (lib/catalog/catalog.ts itemFileProblem: a PNG, JPEG or WebP of at most 4,000,000 bytes). Zod-free and no image
// decoding or encoding: the inspector's lazy chunk stays light, and the server makes the compressed copy.
import { formatLength, parseLength } from '@ezdraft/geometry';
import { itemFileProblem } from '../../lib/catalog/catalog';
import {
  SELECTION_LINK_MAX,
  SELECTION_NAME_MAX,
  type MaterialSelection,
  type SelectionInput,
} from '../../lib/selections/kinds';
import type { MessageKey } from '../../server/messages/catalog';

export type ProductImageFormValues = {
  productName: string;
  width: string;
  height: string;
  link: string;
};

export type ProductImageFormField = keyof ProductImageFormValues | 'photo';
export type ProductImageFormErrors = Partial<Record<ProductImageFormField, MessageKey>>;

/** The chosen photo as the form knows it: its size and its first bytes. */
export type ChosenPhoto = { size: number; head: Uint8Array };

export const EMPTY_PRODUCT_IMAGE_FORM: ProductImageFormValues = { productName: '', width: '', height: '', link: '' };

/** The bytes the type check reads (a WebP names itself at bytes 8 to 11). */
export const PHOTO_HEAD_BYTES = 16;

const LINK = /^https?:\/\/\S+$/;
const KEY = 'office.inspector.selections.product_image.error';

/** The form filled from a saved product image, for Edit product image; sizes as feet and inches. */
export function productImageFormOf(selection: MaterialSelection): ProductImageFormValues {
  if (selection.kind !== 'product_image') return EMPTY_PRODUCT_IMAGE_FORM;
  const d = selection.data;
  return {
    productName: d.productName ?? selection.name,
    width: formatLength(d.width, 16),
    height: formatLength(d.height, 16),
    link: d.link ?? '',
  };
}

/** A real size in inches, or the refusal beside its field: empty, not a feet-and-inches value, or zero. */
export function realSizeOf(text: string): { inches: number } | { error: MessageKey } {
  if (text.trim() === '') return { error: `${KEY}.size_required` };
  const r = parseLength(text, 'positive');
  if (r.ok) return { inches: r.inches };
  return { error: r.reason === 'not_positive' ? `${KEY}.size_zero` : `${KEY}.size_format` };
}

/** Why a chosen photo cannot be kept, or null. A new product image needs one; an edit may keep the stored photo. */
export function photoError(photo: ChosenPhoto | null, mode: 'new' | 'edit'): MessageKey | null {
  if (photo === null) return mode === 'new' ? `${KEY}.photo_required` : null;
  const problem = itemFileProblem('texture', photo.size, photo.head);
  if (problem === 'type') return `${KEY}.photo_type`;
  if (problem === 'size') return `${KEY}.photo_size`;
  return null;
}

/** The refusals beside each field; empty when the form may be saved. */
export function productImageFormErrors(
  values: ProductImageFormValues,
  photo: ChosenPhoto | null,
  mode: 'new' | 'edit',
): ProductImageFormErrors {
  const errors: ProductImageFormErrors = {};
  const name = values.productName.trim();
  if (name === '') errors.productName = `${KEY}.name_required`;
  else if (name.length > SELECTION_NAME_MAX) errors.productName = `${KEY}.too_long`;
  for (const f of ['width', 'height'] as const) {
    const r = realSizeOf(values[f]);
    if ('error' in r) errors[f] = r.error;
  }
  const link = values.link.trim();
  if (link.length > SELECTION_LINK_MAX) errors.link = `${KEY}.too_long`;
  else if (link !== '' && !LINK.test(link)) errors.link = `${KEY}.link`;
  const p = photoError(photo, mode);
  if (p !== null) errors.photo = p;
  return errors;
}

/** The record the route takes (the server sets imagePath), or null when the values are refused. */
export function productImageInputOf(values: ProductImageFormValues): SelectionInput | null {
  const width = realSizeOf(values.width);
  const height = realSizeOf(values.height);
  const name = values.productName.trim();
  const link = values.link.trim();
  if ('error' in width || 'error' in height) return null;
  if (name === '' || name.length > SELECTION_NAME_MAX) return null;
  if (link.length > SELECTION_LINK_MAX || (link !== '' && !LINK.test(link))) return null;
  return {
    kind: 'product_image',
    name,
    data: {
      imagePath: null,
      width: width.inches,
      height: height.inches,
      productName: name,
      link: link === '' ? null : link,
    },
  };
}

/** The message for a refused save: the photo's own refusals by the server's code, else the general one. */
export function saveFailureOf(r: { status: number; code?: string }): MessageKey {
  if (r.status === 403) return 'error.not_authorized';
  if (r.code === 'file_type') return `${KEY}.photo_type`;
  if (r.code === 'file_too_large') return `${KEY}.photo_size`;
  return 'office.inspector.selections.product_image.save_failed';
}
