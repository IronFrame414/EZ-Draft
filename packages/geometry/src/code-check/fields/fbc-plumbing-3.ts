// EZD-629 slot · Code rules: Plumbing (3 of 3): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-629 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
// EZD-629: its Needs data fields are already declared (EZD-620: RULE_NEEDS P-114 to P-174), so it adds none. Its
// Automatic rules read no typed value: P-126 counts the plan's fixtures, P-111 and P-173 are Checklist items.
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = { ticket: 'EZD-629', fields: [], reads: {} };
