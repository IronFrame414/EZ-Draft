// EZD-634 slot · Code rules: NEC Art. 240-410 (1 of 4): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-634 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = { ticket: 'EZD-634', fields: [], reads: {} };
