// EZD-636 slot · Code rules: NEC Art. 240-410 (3 of 4): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-636 (vault/build/assumptions/EZD-636.md): NE3-109 (Wiring method has no ENT choice), NE3-122 and NE3-149
// (ganged devices are not modeled), NE3-130 (a switch leg runs to lights and fans only), NE3-134 and NE3-142
// (automatically controlled receptacles are not modeled), NE3-148 (built-in seating is not drawn). The geometry rules'
// NOT_CHECKED_IDS holds the same list; the slot test compares them.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-636',
  ruleIds: ['NE3-109', 'NE3-122', 'NE3-130', 'NE3-134', 'NE3-142', 'NE3-148', 'NE3-149'],
};
