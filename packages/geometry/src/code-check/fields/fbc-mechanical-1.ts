// EZD-624 slot · Code rules: Mechanical (1 of 2): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-624 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
// EZD-624: every field its rules read is already declared (EZD-620, EZD-616). The Automatic rules with no needs value
// that read a typed value: M-006 the closet door's clear width (EZD-616 Settled: no default from the door width) and
// M-056 M-045's dryer type and M-046's termination (EZD-616 Settled "Values the rules take from other rules' needs
// fields"). M-007 reads M-009's equipment location only to know it runs, so it never asks for it.
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-624',
  fields: [],
  reads: {
    'M-006': ['clear_width'],
    'M-056': ['dryer_type', 'exhaust_termination'],
  },
};
