// EZD-622 slot · Code rules: Florida construction chapters (2 of 2): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-622 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
// Every field the rules read is already declared (EZD-620). RC-062 and RC-064 read the Backer type of the walls bounding
// a tub or shower (Settled row 2); RC-071 reads the Equipment location of a new water heater or air handler.
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-622',
  fields: [],
  reads: {
    'RC-062': ['backer_type'],
    'RC-064': ['backer_type'],
    'RC-071': ['equipment_location'],
  },
};
