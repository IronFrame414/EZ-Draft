// EZD-635 slot · Code rules: NEC Art. 240-410 (2 of 4): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-635 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
//
// EZD-635 (vault/build/assumptions/EZD-635.md Settled rows 1 and 2, Open rows):
// - box_material: NE3-067's fill takes a nonmetallic box's marked volume; a metal box's comes from Table 314.16(A),
//   which the catalog does not give. Read by NE3-068 (the allowance part of the fill), on every box device.
// - light_fan_rated_box: NE3-082 asks every new ceiling light in a Kitchen, Living or Bedroom room whether its box is
//   fan-rated. NE4-029's fan_rated_box field is shown on ceiling fans only (needs-fields.ts, held by EZD-616), so the
//   lights get their own field with the same words.
// - NE3-099 reads the circuit's wiring method (NM cable).
import { BOX, LIGHT, YES_NO, pick } from './helpers';
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-635',
  fields: [
    { key: 'box_material', place: [BOX], input: pick('nonmetallic', 'metal') },
    { key: 'light_fan_rated_box', place: [LIGHT], input: YES_NO },
  ],
  reads: {
    'NE3-068': ['box_material'],
    'NE3-082': ['light_fan_rated_box'],
    'NE3-099': ['wiring_method'],
  },
};
