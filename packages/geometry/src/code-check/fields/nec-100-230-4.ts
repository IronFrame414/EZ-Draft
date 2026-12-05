// EZD-633 slot · Code rules: NEC Art. 100-230 (4 of 4): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-633 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
//
// EZD-633 adds no field: every value its rules read is already declared.
// - equipment_location (declared for M-009 and NE2-023): read by NE2-126, an attic unit being a Checklist item
//   (EZD-630 Settled "Rules on things the model cannot draw").
// - NE2-127, NE2-128 (fed_from_circuit) and NE2-160 (service_conductors, service_conductor_material) keep their reads
//   in ./nec-100-230-1.ts, where EZD-630 declared them for these rules; a read given twice throws.
// The Needs data rules read their catalog needs fields through ../needs-fields.ts, so they are not repeated here.
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-633',
  fields: [],
  reads: {
    'NE2-126': ['equipment_location'],
  },
};
