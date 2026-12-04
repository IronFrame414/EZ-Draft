// EZD-631 slot · Code rules: NEC Art. 100-230 (2 of 4): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-631 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
//
// EZD-631 (vault/build/assumptions/EZD-630.md Settled "Values the Automatic rules read that no needs string names":
// "EZD-631 Vehicle bays"; vault/build/assumptions/EZD-631.md Settled "NE2-063 to 066 and 068 required circuits"):
// - vehicle_bays: a garage's vehicle bays, read by NE2-066 at the 9th Edition (the single-bay exception). A room
//   field, so the inspector shows it on rooms (a target cannot name a room type).
// - NE2-080 reads the receptacle's rating (receptacle_amps, already a field: NE2-078's needs value).
import { ROOM, num } from './helpers';
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-631',
  fields: [{ key: 'vehicle_bays', place: [ROOM], input: num('count', true) }],
  reads: {
    'NE2-066': ['vehicle_bays'],
    'NE2-080': ['receptacle_amps'],
  },
};
