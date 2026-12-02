// EZD-628 slot · Code rules: Plumbing (2 of 3): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-628 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = { ticket: 'EZD-628', fields: [], reads: {} };
