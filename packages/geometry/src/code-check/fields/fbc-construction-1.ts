// EZD-621 slot · Code rules: Florida construction chapters (1 of 2): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-621 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
// Every field the rules read is already declared (EZD-620). RC-027 and RC-047 read the host wall's Masonry wall value
// (no wall layer is masonry; assumptions EZD-621).
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-621',
  fields: [],
  reads: { 'RC-027': ['masonry_wall'], 'RC-047': ['masonry_wall'] },
};
