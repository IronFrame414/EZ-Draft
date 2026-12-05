// EZD-639 slot · Code rules: NEC Art. 422-820 (2 of 2): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-639 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
//
// EZD-639 (vault/build/assumptions/EZD-630.md Settled "Values the Automatic rules read that no needs string names":
// "Tub fixture: Hydromassage (NE4-098, 099, 101)" and "EZD-639 Hydromassage"; wording row: Tub "Hydromassage
// (jetted)"):
// - hydromassage: yes or no on a tub, per object in `data.code`, so no version step. Read by NE4-098 (the tub's own
//   circuit) and NE4-099 (receptacles within 6 ft); NE4-101 and the hydromassage Reminders (NE4-097, 100, 102, 103)
//   use it as their trigger.
// NE4-135 reads the circuit's wire, breaker and run length (model attributes, not code fields), and NE4-123 the
// fan's Blade span (EZD-515), so they add no reads. NE4-121's needs value is R3-125's Alarm power field
// (needs-fields.ts RULE_NEEDS); the not-drawn Needs data rules are NOT_DRAWN there.
import { TUB, YES_NO } from './helpers';
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-639',
  fields: [{ key: 'hydromassage', place: [TUB], input: YES_NO }],
  reads: {
    'NE4-098': ['hydromassage'],
    'NE4-099': ['hydromassage'],
  },
};
