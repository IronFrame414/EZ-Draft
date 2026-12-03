// EZD-611b (vault/build/assumptions/EZD-611b.md Settled rows 5 and 6): the catalog rules that are registered but never
// run, because the model cannot draw their object yet (phase 57, Q-0789) or their Reminder's trigger is not in the
// model. The Check list names them in its closing "not checked" lines. Kept apart from the rules, so the results panel
// loads only these lists.
// EZD-2063: each list lives in its own file in ./not-checked/ (one per rule set slot, collected by
// ./not-checked/index.ts). A rule ticket fills its own ./not-checked/<slot>.ts and never edits this file.
import { NOT_CHECKED as FBC_R_CH3 } from './not-checked/fbc-residential-ch3';
import { NOT_CHECKED as FBC_R_CONSTRUCTION_1 } from './not-checked/fbc-construction-1';
import { NOT_CHECKED as FBC_R_CH3_2 } from './not-checked/fbc-residential-ch3-2';
import { NOT_CHECKED_SLOTS } from './not-checked/index';

// Florida Residential Ch. 3, R3-001 to R3-045 (EZD-611b).
export const FBC_R_CH3_NOT_CHECKED: readonly string[] = FBC_R_CH3.ruleIds;
// Florida Residential Ch. 3, R3-046 to R3-078 (EZD-611c).
export const FBC_R_CH3_2_NOT_CHECKED: readonly string[] = FBC_R_CH3_2.ruleIds;
// Florida Residential construction chapters, RC-001 to RC-054 (EZD-621).
export const FBC_R_CONSTRUCTION_1_NOT_CHECKED: readonly string[] = FBC_R_CONSTRUCTION_1.ruleIds;

/** The never-run rule ids registered for an edition, in catalog order. */
export function notCheckedRuleIds(edition: string): string[] {
  return NOT_CHECKED_SLOTS.flatMap((slot) =>
    slot.ruleIds.filter((id) => edition === 'fbc9_nec2023' || !(slot.ninthEditionOnly ?? []).includes(id)),
  );
}
