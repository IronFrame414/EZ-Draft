// EZD-618 slot · Code rules: Existing Building (1 of 1): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-618 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
// EZD-618: no new field. Two Automatic rules read typed values: EB-011 the replacement flag (R3-086's field) and the
// glazing R3-067, R3-068 and R3-070 read; EB-054 the openable area R3-038 reads.
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-618',
  fields: [],
  reads: {
    'EB-011': ['replacement_in_existing_opening', 'glazed_area', 'glazing_type'],
    'EB-054': ['openable_area'],
  },
};
