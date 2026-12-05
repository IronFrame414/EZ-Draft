// EZD-628 slot · Code rules: Plumbing (2 of 3): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-628 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
// EZD-628: its Needs data fields are already declared (EZD-620), so it adds none. The Automatic rules that read a typed
// value: P-077 a water point's hot or cold supply (Settled "P-062 and P-077", row 640's field) and P-080 M-106's fuel and
// direct-vent (Settled "P-080 and M-106"). P-062 reads only the plan; P-066 is not checked.
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-628',
  fields: [],
  reads: {
    'P-077': ['water_supply'],
    'P-080': ['fuel', 'direct_vent'],
  },
};
