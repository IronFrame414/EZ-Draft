// EZD-634 slot · Code rules: NEC Art. 240-410 (1 of 4): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-634 (vault/build/assumptions/EZD-630.md Settled "Ids that phase 57 switches on", "Rules on things the model
// cannot draw"): NE3-012 (waits on the stair, EZD-646), NE3-018 (detached or accessory building), NE3-043 (metal-
// corrugated roof decking is not drawn). The geometry rules' NOT_CHECKED_IDS holds the same list; the slot test
// compares them. EZD-646 (Q-0789): NE3-012 runs on the stair, so it leaves this list.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-634',
  ruleIds: ['NE3-018', 'NE3-043'],
};
