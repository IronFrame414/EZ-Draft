// EZD-618 slot · Code rules: Existing Building (1 of 1): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-618: EB-034 (an enclosed porch or sunroom: no such room type yet), EB-039 and EB-042 (guards) and EB-041 (a stair
// handrail): objects the model cannot draw yet (EZD-616 Settled rows; Q-0789, phase 57). EZD-646: EB-041 runs on the
// Existing stair, so it leaves this list. EZD-648: EB-039 and EB-042 run on guards, lofts and stairs, so they leave it.
// EZD-670 (Q-0791): EB-034 appears on Porch or lanai and Sunroom rooms, so the list is empty.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-618',
  ruleIds: [],
};
