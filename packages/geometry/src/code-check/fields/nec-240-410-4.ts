// EZD-637 slot · Code rules: NEC Art. 240-410 (4 of 4): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-637 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
//
// EZD-637 (vault/build/assumptions/EZD-630.md Settled "Values the Automatic rules read that no needs string names":
// "EZD-637 the luminaire fields and Blade diameter"; wording row: Light "Luminaire type" (Enclosed, Open lamp,
// Pendant, Track, Cord-connected), "Mounting" (Surface, Recessed)):
// - mounting: the light's Mounting, Surface or Recessed, read by NE3-177 (closet clearance) and NE3-188 to 190
//   (recessed lights). Per-object, in `data.code`, so no version step.
// - Luminaire type was already declared (needs-fields.ts, NE3-175's needs field); EZD-637 adds its Track and
//   Cord-connected choices there. Blade diameter is the fan's own Blade span (EZD-515), as NE4-030 reads it.
// - NE3-161 keeps its reads (bus_rating, fed_from_circuit) in ./nec-100-230-1.ts, where EZD-630 declared them for this
//   rule; a read given twice throws.
// The Needs data rules read their catalog needs fields through ../needs-fields.ts, so they are not repeated here.
import { LIGHT, pick } from './helpers';
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-637',
  fields: [{ key: 'mounting', place: [LIGHT], input: pick('surface', 'recessed') }],
  reads: {
    'NE3-156': ['tamper_resistant', 'replacement'],
    'NE3-171': ['luminaire_type'],
    'NE3-176': ['luminaire_type'],
    'NE3-177': ['mounting', 'lamp_type'],
    'NE3-190': ['mounting', 'ic_rated', 'attic_present'],
    'NE3-194': ['luminaire_type', 'location_class'],
  },
};
