// EZD-611b (vault/build/assumptions/EZD-611b.md Settled rows 5 and 6): the catalog rules that are registered but never
// run, because the model cannot draw their object yet (phase 57, Q-0789) or their Reminder's trigger is not in the
// model. The Check list names them in its closing "not checked" lines. Kept apart from the rules, so the results panel
// loads only this list. Later rule tickets add theirs here.

// Florida Residential Ch. 3, R3-001 to R3-045.
export const FBC_R_CH3_NOT_CHECKED: readonly string[] = [
  'R3-004',
  'R3-005',
  'R3-006',
  'R3-024',
  'R3-025',
  'R3-027',
  'R3-030',
  'R3-034',
  'R3-036',
  'R3-041',
  'R3-042',
  'R3-045',
];

// EZD-611c (vault/build/assumptions/EZD-611b.md Settled rows 5 and 6): Florida Residential Ch. 3, R3-046 to R3-078.
// Stairs (R3-046, R3-071, R3-072), guards (R3-069), skylights (R3-074), carports (R3-076) and garage doors (R3-078)
// cannot be drawn yet (phase 57, Q-0789); site-built windows (R3-073) and a garage floor (R3-075) are not in the model.
export const FBC_R_CH3_2_NOT_CHECKED: readonly string[] = [
  'R3-046',
  'R3-069',
  'R3-071',
  'R3-072',
  'R3-073',
  'R3-074',
  'R3-075',
  'R3-076',
  'R3-078',
];

// EZD-621 (vault/build/assumptions/EZD-621.md): Florida Residential construction chapters, RC-001 to RC-054. Floor framing
// and trusses (RC-003, RC-005, RC-006), glass block (RC-030 to RC-034), garage doors (RC-040), one-of-a-kind or
// substituted-component exterior doors and other assemblies (RC-039, RC-041, RC-048), mulled units (RC-046) and interior
// masonry veneer (RC-051) cannot be drawn or are not in the model.
export const FBC_R_CONSTRUCTION_1_NOT_CHECKED: readonly string[] = [
  'RC-003',
  'RC-005',
  'RC-006',
  'RC-030',
  'RC-031',
  'RC-032',
  'RC-033',
  'RC-034',
  'RC-039',
  'RC-040',
  'RC-041',
  'RC-046',
  'RC-048',
  'RC-051',
];

// Rules with a section in the 9th Edition only (catalog section_now empty): not registered for the 8th.
const NINTH_EDITION_ONLY: ReadonlySet<string> = new Set(['R3-036']);

/** The never-run rule ids registered for an edition, in catalog order. */
export function notCheckedRuleIds(edition: string): string[] {
  return [...FBC_R_CH3_NOT_CHECKED, ...FBC_R_CH3_2_NOT_CHECKED, ...FBC_R_CONSTRUCTION_1_NOT_CHECKED].filter((id) => edition === 'fbc9_nec2023' || !NINTH_EDITION_ONLY.has(id));
}
