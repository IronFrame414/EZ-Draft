// EZD-632 slot · Code rules: NEC Art. 100-230 (3 of 4): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-632 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
//
// EZD-632 adds no field: every value its rules read is already declared.
// - vehicle_bays (EZD-631's room field): read by NE2-110 and NE2-111 (Settled "NE2-111, 114, 116 counts and
//   distances": "cannot-check until that is set").
// - equipment_location (declared for M-009 and NE2-023): read by NE2-116, an attic unit being a Checklist item
//   (EZD-630 Settled "Rules on things the model cannot draw").
// NE2-085 and NE2-086 (Needs data) read nameplate_amps through ../needs-fields.ts, so they are not repeated here.
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-632',
  fields: [],
  reads: {
    'NE2-110': ['vehicle_bays'],
    'NE2-111': ['vehicle_bays'],
    'NE2-116': ['equipment_location'],
  },
};
