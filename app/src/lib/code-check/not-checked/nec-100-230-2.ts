// EZD-631 slot · Code rules: NEC Art. 100-230 (2 of 4): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-631 (vault/build/assumptions/EZD-630.md Settled "Rules on things the model cannot draw"): NE2-048 and NE2-058
// (crawl spaces), NE2-049 (basements), NE2-053 (boathouses). The geometry rules' NOT_CHECKED_IDS holds the same list;
// the slot test compares them.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-631',
  ruleIds: ['NE2-048', 'NE2-049', 'NE2-053', 'NE2-058'],
};
