// EZD-611c slot · Code rules: Florida Residential Ch. 3 (2 of 4): its not-checked rule ids, the rules it registers that never run
// because the model cannot draw their object yet or their Reminder's trigger is not in the model. The Check list names
// them in its closing "not checked" lines. ./index.ts already collects this file (EZD-2063); it imports no rules, so the
// results panel stays light.
// EZD-611c (vault/build/assumptions/EZD-611b.md Settled rows 5 and 6): Florida Residential Ch. 3, R3-046 to R3-078.
// Stairs (R3-046, R3-071, R3-072), guards (R3-069), skylights (R3-074), carports (R3-076) and garage doors (R3-078)
// cannot be drawn yet (phase 57, Q-0789); site-built windows (R3-073) and a garage floor (R3-075) are not in the model.
// Moved here unchanged from ../not-checked.ts by EZD-2063.
// EZD-646 (Q-0789): R3-046, R3-071 and R3-072 run on the stair, so they leave this list.
// EZD-648 (Q-0789): R3-069 runs on the guard, so it leaves this list.
// EZD-649 (Q-0789): R3-074 runs on the skylight, so it leaves this list.
// EZD-650 (Q-0789): R3-078 runs on the garage door, so it leaves this list.
// EZD-651 (Q-0789): R3-076 runs on the Carport room, so it leaves this list.
import type { NotCheckedSlot } from './slot';

export const NOT_CHECKED: NotCheckedSlot = {
  ticket: 'EZD-611c',
  ruleIds: [
    'R3-073',
    'R3-075',
  ],
};
