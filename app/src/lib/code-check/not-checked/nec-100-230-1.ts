// EZD-630 slot · Code rules: NEC Art. 100-230 (1 of 4): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-630 (vault/build/assumptions/EZD-630.md Settled "Triggers", "Rules on things the model cannot draw"): NE2-004
// (buildings other than one- and two-family), NE2-005 (sunrooms are not drawn; 9th Edition only), NE2-040 (the model
// holds one voltage system). The geometry rules' NOT_CHECKED_IDS holds the same list; the slot test compares them.
// EZD-670 (Q-0791): NE2-005 runs on Sunroom rooms, so it leaves this list.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-630',
  ruleIds: ['NE2-004', 'NE2-040'],
};
