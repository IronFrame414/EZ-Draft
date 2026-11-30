// EZD-620 (phase-06 EZD-620; 03e project added fields; vault/build/assumptions/EZD-620.md Settled rows 1, 3, 5):
// the project code fields in the New project wizard and Project settings, shared by the browser and the server. The
// fields, their inputs and their order come from the geometry registry (PROJECT_CODE_FIELDS). A form holds each
// value as text ('' is not set); a save sends only the changed ones, null to clear. No React, no zod, no Supabase.
import {
  PROJECT_CODE_FIELDS,
  climateZoneOf,
  codeValueFits,
  isHvhzCounty,
  type CodeField,
  type CodeFieldUnit,
} from '@ezdraft/geometry/code-check';

export type CodeFieldValue = boolean | number | string;
export type CodeFieldValues = Record<string, CodeFieldValue>;
/** Form text per field key: '' not set, 'yes' / 'no' for a yes/no, the option for a select. */
export type CodeFieldsDraft = Record<string, string>;
export type CodeFieldChanges = Record<string, CodeFieldValue | null>;

export { PROJECT_CODE_FIELDS };

/** The money fields (renovation cost, assessed structure value): shown only to members who may see them. */
export const MONEY_CODE_FIELDS: readonly string[] = ['renovation_cost', 'assessed_value'];

/** Why a form text does not fit its field (code-field-labels.ts words it). */
export type CodeProblem = 'invalid' | 'number_invalid' | 'whole_number';

/** The units shown with no word after the box. */
export const UNITLESS_UNITS: ReadonlySet<CodeFieldUnit> = new Set(['count', 'year', 'ratio']);

const FIELD_BY_KEY = new Map(PROJECT_CODE_FIELDS.map((f) => [f.key, f]));

/** Only the stored values that are project code fields and fit their input. */
export function codeFieldValuesOf(raw: unknown): CodeFieldValues {
  const out: CodeFieldValues = {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const f = FIELD_BY_KEY.get(key);
    if (f && value !== null && codeValueFits(f, value)) out[key] = value as CodeFieldValue;
  }
  return out;
}

export function formTextOf(field: CodeField, value: CodeFieldValue | undefined): string {
  if (value === undefined) return '';
  if (field.input?.kind === 'yes_no') return value === true ? 'yes' : 'no';
  return String(value);
}

export function codeDraftOf(values: CodeFieldValues, fields = PROJECT_CODE_FIELDS): CodeFieldsDraft {
  const d: CodeFieldsDraft = {};
  for (const f of fields) d[f.key] = formTextOf(f, values[f.key]);
  return d;
}

export type ParsedText = { ok: true; value: CodeFieldValue | null } | { ok: false; problem: CodeProblem };

/** One form text to its value; '' is not set (null). */
export function parseCodeText(field: CodeField, text: string): ParsedText {
  const t = text.trim();
  if (t === '') return { ok: true, value: null };
  const input = field.input;
  if (input === undefined) return { ok: false, problem: 'invalid' };
  let value: CodeFieldValue;
  if (input.kind === 'yes_no') {
    if (t !== 'yes' && t !== 'no') return { ok: false, problem: 'invalid' };
    value = t === 'yes';
  } else if (input.kind === 'number') {
    const n = Number(t.replace(/[$,]/g, ''));
    if (!Number.isFinite(n) || n < 0) return { ok: false, problem: 'number_invalid' };
    if (input.integer && !Number.isInteger(n)) return { ok: false, problem: 'whole_number' };
    value = n;
  } else {
    value = t;
  }
  return codeValueFits(field, value) ? { ok: true, value } : { ok: false, problem: 'invalid' };
}

export type CodeChangesResult =
  | { ok: true; changes: CodeFieldChanges }
  | { ok: false; fields: Record<string, CodeProblem> };

/** The changed fields of a draft against the stored values; fields not in `keys` are left alone. */
export function codeChangesOf(
  stored: CodeFieldValues,
  draft: CodeFieldsDraft,
  fields: readonly CodeField[] = PROJECT_CODE_FIELDS,
): CodeChangesResult {
  const changes: CodeFieldChanges = {};
  const errors: Record<string, CodeProblem> = {};
  for (const f of fields) {
    const text = draft[f.key];
    if (text === undefined) continue;
    const parsed = parseCodeText(f, text);
    if (!parsed.ok) {
      errors[f.key] = parsed.problem;
      continue;
    }
    const before = stored[f.key] ?? null;
    if (parsed.value !== before) changes[f.key] = parsed.value;
  }
  return Object.keys(errors).length > 0 ? { ok: false, fields: errors } : { ok: true, changes };
}

/** What the Code section shows beside the county: the climate zone and the HVHZ flag, or null when no county. */
export function countyFacts(county: string): { climateZone: 1 | 2; hvhz: boolean } | null {
  const zone = climateZoneOf(county);
  const hvhz = isHvhzCounty(county);
  return zone === null || hvhz === null ? null : { climateZone: zone, hvhz };
}

/** The wizard's code fields to create the project with: the set ones; a value that does not fit is refused. */
export function newProjectCodeFields(
  draft: CodeFieldsDraft | undefined,
): { ok: true; values: CodeFieldValues } | { ok: false; fields: Record<string, CodeProblem> } {
  const r = codeChangesOf({}, draft ?? {});
  if (!r.ok) return r;
  const values: CodeFieldValues = {};
  for (const [k, v] of Object.entries(r.changes)) if (v !== null) values[k] = v;
  return { ok: true, values };
}
