// EZD-626 slot · Code rules: Fuel gas (1 of 1): the code fields its rules read and the reads of its Automatic rules
// (what a rule ticket used to add to CODE_FIELDS and AUTOMATIC_RULE_READS in ../needs-fields.ts). Made empty by
// EZD-2061; EZD-626 fills it. Inputs and targets come from ./helpers.ts; ./index.ts already collects this file.
// EZD-626: its Needs data fields are already declared (EZD-620). New: the protection above a gas cooking top, which
// lets G-090 take 24 in. instead of 30 (assumptions EZD-616 Settled "M-100 and G-090 cooking clearance": "G-090's 24
// in. option applies only when its protection or hood is typed"). The Automatic rules that read a typed value: G-075
// the dryer type and its duct termination (EZD-616 Settled "Values the rules take from other rules' needs fields"),
// and G-090 the cooking surface height (EZD-625's field) and the protection. G-044, G-049, G-054 and G-055 read only
// the plan (the gas utility point serving the appliance).
import { pick, t } from './helpers';
import type { FieldSlot } from './slot';

export const FIELDS: FieldSlot = {
  ticket: 'EZD-626',
  fields: [
    {
      key: 'cooking_top_protection',
      place: [t('fixture', 'range', 'cooktop')],
      input: pick('none', 'millboard', 'metal_hood', 'listed_appliance_above'),
    },
  ],
  reads: {
    'G-075': ['dryer_type', 'exhaust_termination'],
    'G-090': ['cooking_surface_height', 'cooking_top_protection'],
  },
};
