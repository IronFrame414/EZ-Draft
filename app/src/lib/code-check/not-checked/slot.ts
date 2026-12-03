// EZD-2063: the shape of a not-checked list: the rule ids a ticket registers that never run, because the model cannot
// draw their object yet (phase 57, Q-0789) or their Reminder's trigger is not in the model (EZD-611b Settled rows 5
// and 6). Each file in this folder exports one; ./index.ts collects them and ../not-checked.ts reads them.
export type NotCheckedSlot = {
  // The ticket whose rules these are.
  ticket: string;
  // The never-run rule ids, in catalog order; [] until the ticket fills it.
  ruleIds: readonly string[];
  // Those of ruleIds with a section in the 9th Edition only (catalog section_now empty): not registered for the 8th,
  // so not listed for it.
  ninthEditionOnly?: readonly string[];
};
