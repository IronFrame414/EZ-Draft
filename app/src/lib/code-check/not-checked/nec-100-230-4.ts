// EZD-633 slot · Code rules: NEC Art. 100-230 (4 of 4): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-633 (vault/build/assumptions/EZD-630.md Settled "Triggers", "Rules on things the model cannot draw" and "Ids that
// phase 57 switches on"): NE2-117 (buildings other than one- and two-family), NE2-124 (waits on the stair, EZD-646),
// NE2-136 to 141 (detached and accessory buildings). The geometry rules' NOT_CHECKED_IDS holds the same list; the slot
// test compares them. EZD-646 (Q-0789): NE2-124 runs on the stair, so it leaves this list.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-633',
  ruleIds: ['NE2-117', 'NE2-136', 'NE2-137', 'NE2-138', 'NE2-139', 'NE2-140', 'NE2-141'],
};
