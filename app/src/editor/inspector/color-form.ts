// EZD-3126 (2.5D build spec "Selections and materials > Selection types", row Color: "Name, brand and code, hex
// value, sheen"; AC-EZD-3126-1, -2; vault/build/assumptions/EZD-3126.md): the color selection form's values, the
// browser's check before anything is sent, and the record it saves through the EZD-3124 routes. Zod-free (kinds.ts
// only), so the inspector's lazy chunk stays light; the server checks the same record again with
// lib/selections/material-selection.ts.
import {
  COLOR_SHEENS,
  HEX_COLOR,
  SELECTION_NAME_MAX,
  SELECTION_TEXT_MAX,
  type ColorSheen,
  type MaterialSelection,
  type SelectionInput,
} from '../../lib/selections/kinds';
import type { MessageKey } from '../../server/messages/catalog';

export type ColorFormValues = {
  name: string;
  brand: string;
  code: string;
  hex: string;
  /** '' is no sheen. */
  sheen: ColorSheen | '';
};

export type ColorFormField = keyof ColorFormValues;
export type ColorFormErrors = Partial<Record<ColorFormField, MessageKey>>;

export const EMPTY_COLOR_FORM: ColorFormValues = { name: '', brand: '', code: '', hex: '', sheen: '' };

/** The form filled from a saved color, for Edit color. */
export function colorFormOf(selection: MaterialSelection): ColorFormValues {
  if (selection.kind !== 'color') return EMPTY_COLOR_FORM;
  const d = selection.data;
  return {
    name: selection.name,
    brand: d.brand ?? '',
    code: d.code ?? '',
    hex: d.hex,
    sheen: d.sheen ?? '',
  };
}

/** The refusals beside each field; empty when the form may be saved. Hex is "#" and six hex digits, as typed. */
export function colorFormErrors(values: ColorFormValues): ColorFormErrors {
  const errors: ColorFormErrors = {};
  const name = values.name.trim();
  if (name === '') errors.name = 'office.inspector.selections.color.error.name_required';
  else if (name.length > SELECTION_NAME_MAX) errors.name = 'office.inspector.selections.color.error.too_long';
  if (values.brand.trim().length > SELECTION_TEXT_MAX)
    errors.brand = 'office.inspector.selections.color.error.too_long';
  if (values.code.trim().length > SELECTION_TEXT_MAX)
    errors.code = 'office.inspector.selections.color.error.too_long';
  if (!HEX_COLOR.test(values.hex.trim())) errors.hex = 'office.inspector.selections.color.error.hex';
  if (values.sheen !== '' && !(COLOR_SHEENS as readonly string[]).includes(values.sheen))
    errors.sheen = 'office.inspector.selections.color.error.sheen';
  return errors;
}

/** The whole record the routes take (every data key present; blank text is none), or null when it is refused. */
export function colorInputOf(values: ColorFormValues): SelectionInput | null {
  if (Object.keys(colorFormErrors(values)).length > 0) return null;
  const text = (s: string) => (s.trim() === '' ? null : s.trim());
  return {
    kind: 'color',
    name: values.name.trim(),
    data: {
      brand: text(values.brand),
      code: text(values.code),
      hex: values.hex.trim(),
      sheen: values.sheen === '' ? null : values.sheen,
    },
  };
}

/** The swatch's color: the stored hex when it is "#" and six hex digits, else none. */
export function swatchHex(selection: MaterialSelection | null): string | null {
  if (selection === null || selection.kind !== 'color') return null;
  return HEX_COLOR.test(selection.data.hex) ? selection.data.hex : null;
}
