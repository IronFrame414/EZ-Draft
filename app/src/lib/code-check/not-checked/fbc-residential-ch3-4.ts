// EZD-617 slot · Code rules: Florida Residential Ch. 3 (4 of 4): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-617 (vault/build/assumptions/EZD-617.md and EZD-616.md Settled rows "Rules on things the model cannot draw" and
// "Reminder triggers"): guards (R3-113, R3-114), opening control devices (R3-116), lofts (R3-146), battery storage
// (R3-147, R3-148), generators (R3-149), elevators (R3-138), foam plastic (R3-128 to R3-130) and work under the slab
// (R3-135) cannot be drawn or have no trigger in the model; R3-127 and R3-137 apply to new dwellings only.
// EZD-648 (Q-0789): R3-113, R3-114 and R3-146 run on the guard and loft, so they leave this list.
// EZD-658 (Q-0789): R3-149 runs on a New standby generator, so it leaves this list.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-617',
  ruleIds: [
    'R3-116',
    'R3-127',
    'R3-128',
    'R3-129',
    'R3-130',
    'R3-135',
    'R3-137',
    'R3-138',
    'R3-147',
    'R3-148',
  ],
};
