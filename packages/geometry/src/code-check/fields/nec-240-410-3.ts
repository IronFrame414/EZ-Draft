// EZD-636 slot · Code rules: NEC Art. 240-410 (3 of 4): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-636 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
// The receptacle values the Automatic rules read that no needs string names (vault/build/assumptions/EZD-630.md row
// "Values the Automatic rules read": "EZD-636 the receptacle fields"): Replacement (NE3-138 to 141), Tamper-resistant
// (NE3-140), Weather-resistant and In-use cover (NE3-141, 151, 152). Per-object values in `data.code`, so no version
// step. Tamper-resistant, Weather-resistant and In-use cover read as yes on a New receptacle until set to no (EZD-630
// row "Tamper-resistant and weather-resistant on a New receptacle"). NE3-146 reads NE3-144's countertop listed
// assembly; NE3-132 the receptacle's Single or duplex and Receptacle rating.
import { RECEPTACLE, YES_NO } from './helpers';
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-636',
  fields: [
    { key: 'replacement', place: [RECEPTACLE], input: YES_NO },
    { key: 'tamper_resistant', place: [RECEPTACLE], input: YES_NO },
    { key: 'weather_resistant', place: [RECEPTACLE], input: YES_NO },
    { key: 'in_use_cover', place: [RECEPTACLE], input: YES_NO },
  ],
  reads: {
    'NE3-132': ['receptacle_config', 'receptacle_amps'],
    'NE3-138': ['replacement'],
    'NE3-139': ['replacement'],
    'NE3-140': ['replacement', 'tamper_resistant'],
    'NE3-141': ['replacement', 'weather_resistant', 'location_class'],
    'NE3-146': ['surface_type', 'listed_popup', 'listed_work_surface'],
    'NE3-151': ['weather_resistant', 'location_class'],
    'NE3-152': ['weather_resistant', 'in_use_cover', 'location_class'],
  },
};
