// EZD-1612 (S19 "Waste factor input per material ... editable per project"; S19 Decision 2; S15d Waste factors;
// Q-0697 03; vault/build/assumptions/EZD-1612.md "Project overrides", "Set in Defaults"): the data of the takeoff
// inspector's "Waste by material" section. The six waste rows show the company value and the project's value (its
// copy, else the company's); the three pattern rows show the company value only (pattern adjustment is not copied
// per project). A project change is saved through EZD-130's project settings PATCH with the lock epoch; "Reset to
// company defaults" writes the company values as the project's copy (EZD-130 refuses clearing a set copy). No React,
// no zod.
import { defaultRow } from '../../lib/defaults/registry';
import { formValueOf, parseFormValue } from '../../lib/defaults/values';
import {
  PATTERN_KEYS,
  WASTE_KEYS,
  type ProjectSettings,
  type ProjectSettingsPatch,
} from '../../lib/projects/project-settings';
import type { MessageKey } from '../../server/messages/catalog';

export type WasteRow = {
  key: string;
  label: MessageKey;
  // The company's value, null when Not set.
  company: number | null;
  // The value the project's takeoff uses: its copy, else the company's; null when Not set.
  project: number | null;
};

export type PatternRow = { key: string; label: MessageKey; company: number | null };

const labelOf = (key: string): MessageKey => defaultRow(key)!.label;

// The company value of a key from the read's `company` (null when Not set or not in the read).
const companyOf = (s: ProjectSettings, key: string): number | null => s.company?.[key] ?? null;

export function wasteRows(s: ProjectSettings): WasteRow[] {
  return WASTE_KEYS.map((key) => ({
    key,
    label: labelOf(key),
    company: companyOf(s, key),
    project: s.defaults[key] ?? null,
  }));
}

export function patternRows(s: ProjectSettings): PatternRow[] {
  return PATTERN_KEYS.map((key) => ({ key, label: labelOf(key), company: companyOf(s, key) }));
}

// The project input's text for a value ('' when Not set).
export function wasteText(key: string, v: number | null): string {
  return formValueOf(defaultRow(key)!, v) as string;
}

export type WastePatchResult =
  | { ok: true; body: ProjectSettingsPatch | null }
  | { ok: false; key: string; message: MessageKey };

// The PATCH body for one project row typed as `text`: null when nothing changed. A value that does not parse is
// refused with the Defaults message; a cleared value that was set is refused as EZD-130's dialog refuses it.
export function wastePatch(
  s: ProjectSettings,
  key: string,
  text: string,
  lockEpoch: number,
): WastePatchResult {
  const row = defaultRow(key);
  if (!row || !WASTE_KEYS.includes(key)) return { ok: true, body: null };
  const parsed = parseFormValue(row, text);
  if (!parsed.ok) return { ok: false, key, message: parsed.messageKey };
  const before = s.defaults[key] ?? null;
  if (parsed.value === null) {
    return before === null
      ? { ok: true, body: null }
      : { ok: false, key, message: 'office.project_settings.default_required' };
  }
  if (parsed.value === before) return { ok: true, body: null };
  return { ok: true, body: { defaults: { [key]: parsed.value as number }, lockEpoch } };
}

// "Reset to company defaults": every waste row whose project value differs from a set company value takes the
// company value. A row the company has not set keeps the project's value (it cannot be cleared). Null when there is
// nothing to change.
export function resetPatch(s: ProjectSettings, lockEpoch: number): ProjectSettingsPatch | null {
  const defaults: Record<string, number> = {};
  for (const r of wasteRows(s)) {
    if (r.company !== null && r.company !== r.project) defaults[r.key] = r.company;
  }
  return Object.keys(defaults).length > 0 ? { defaults, lockEpoch } : null;
}
