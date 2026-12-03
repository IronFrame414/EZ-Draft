// EZD-623 slot · Code rules: Energy Conservation (1 of 1): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-623 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
// EZD-623 (vault/build/assumptions/EZD-623.md Settled "Duct triggers"): EN-023 and EN-024 read the typed length of each
// New duct run (EN-024's 40 ft "uses a typed length"); every other field the rules read is already declared (EZD-620).
// RULE_NEEDS lists it for EN-023 and EN-024. The one Automatic rule with no needs value that reads a typed value is
// EN-061: EN-041's efficacy and lamp type (the other Automatic rules' values are their own needs values).
import type { FieldSlot } from './slot';
import { DUCT, num } from './helpers';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-623',
  fields: [{ key: 'duct_length', place: [DUCT], input: num('ft') }],
  reads: { 'EN-061': ['efficacy', 'lamp_type'] },
};
